// Loop 7.15 — beat-paced playback (DESIGN.md §16.6).
//
// §16.6 re-paces fight night from events to beats, and the sentence that makes
// it more than a speed change is this one:
//
//   "all events belonging to that beat reveal together so the event-derived HUD
//    never lags its own narration."
//
// That is a contract between three things that were previously independent: the
// beat array, the event cursor, and the HUD derivation. This file holds them to
// it — over real bouts, at every beat, for all three finish types — and checks
// the clock those beats are played at.
//
// What is NOT here: the per-character reveal and the three-row window, which are
// CommentaryFeed's and are verified in the browser by the driver. A DOM test of
// a rAF typewriter would be testing requestAnimationFrame.

import { describe, expect, it } from 'vitest';
import { simulateFight } from '../src/engine/fight';
import { mulberry32 } from '../src/engine/rng';
import { archetypes } from '../src/content';
import { loadNarration } from '../src/content/narration';
import { extractBeats, type Beat } from '../src/narration/beats';
import { narrateBeats } from '../src/narration/select';
import type { Fighter, FightResult, PromptInputs, TacticId, Tactics } from '../src/engine/types';
import { answerPrompts, firstFourPlayed } from './support/prompts';
import { beatIntervalFor, deriveHudState, BEAT_INTERVAL_CAP_MS, BEAT_INTERVAL_FLOOR_MS } from '../src/ui/screens/FightScreen';
import { MS_PER_CHARACTER } from '../src/ui/components/CommentaryFeed';

const pool = await loadNarration();
const TACTIC_IDS: TacticId[] = ['pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced'];

function fighterFromArchetype(id: string, archetypeId: string): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`missing archetype fixture: ${archetypeId}`);
  return {
    id, name: id, nickname: null, nationality: 'testland', face: '000000000000',
    weightClass: 'lightweight', stance: 'orthodox',
    attributes: { ...archetype.attributes },
    archetype: archetype.id, weakness: null,
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [], condition: { health: 100, injuries: [] },
  };
}

function bout(n: number): FightResult {
  const ids = archetypes.map((entry) => entry.id);
  const a = fighterFromArchetype('a', ids[n % ids.length]);
  const b = fighterFromArchetype('b', ids[(n * 7 + 3) % ids.length]);
  const rounds: Record<number, TacticId> = {};
  for (let round = 1; round <= 5; round++) rounds[round] = TACTIC_IDS[(n + round) % TACTIC_IDS.length];
  const tactics: Tactics = {
    a: { cutQuality: 'clean', rounds },
    b: { cutQuality: 'clean', rounds: { ...rounds } },
  };
  // Half the sample auto-resolves every prompt; the other half answers the first four.
  const simulate = (prompts: PromptInputs) => simulateFight(a, b, tactics, mulberry32(n), { prompts });
  return n % 2 === 0 ? simulate({}) : answerPrompts(simulate, firstFourPlayed);
}

const SAMPLE = 200;
const sample = Array.from({ length: SAMPLE }, (_, n) => {
  const result = bout(n);
  const beats = extractBeats(result);
  const lines = narrateBeats(beats, pool, {
    boutSeed: `bout-${n}`,
    a: { name: 'Marcus Vance', nickname: 'The Anvil', gym: 'Ironside MMA', record: '12-3' },
    b: { name: 'Kenji Tanaka', nickname: null, gym: 'Apex Grappling Academy', record: '9-1' },
    facts: { temperament: 'calm' },
  });
  return { result, beats, lines };
});

/** The event cursor FightScreen derives after revealing `revealedBeats` beats. */
function cursorAfter(beats: Beat[], revealedBeats: number, eventCount: number): number {
  if (revealedBeats >= beats.length) return eventCount;
  if (revealedBeats === 0) return 0;
  return beats[revealedBeats - 1].throughEvent + 1;
}

// --- the beat/event mapping --------------------------------------------------

describe('beats index the event log they were folded from', () => {
  it('throughEvent never goes backwards, and the last beat closes the log', () => {
    for (const [n, { result, beats }] of sample.entries()) {
      let previous = -2;
      for (const beat of beats) {
        expect(beat.throughEvent, `bout ${n}, beat ${beat.index} (${beat.kind})`)
          .toBeGreaterThanOrEqual(previous);
        expect(beat.throughEvent).toBeLessThan(result.events.length);
        previous = beat.throughEvent;
      }
      // The bout's last beat has to reach the last event, or the tail of the
      // log would only appear because `done` flushes it.
      expect(beats[beats.length - 1].throughEvent, `bout ${n} leaves events unreached`)
        .toBe(result.events.length - 1);
    }
  });

  it('the walkout precedes every event', () => {
    for (const { beats } of sample) {
      expect(beats[0].kind).toBe('open');
      expect(beats[0].throughEvent).toBe(-1);
    }
  });

  it('every prompt is a setup beat then an outcome beat, so none can be revealed unprompted', () => {
    // FightScreen will pause on a `promptSetup` beat, not on a prompt event —
    // which is only safe because both prompt kinds are mandatory and the budget
    // can never drop one. If that ever stopped being true, a prompt would flash
    // past unanswered. The setup closes before the prompt event, so revealing
    // it never shows the decision; the outcome closes on it.
    for (const [n, { result, beats }] of sample.entries()) {
      const promptEvents = result.events
        .map((event, index) => ({ event, index }))
        .filter(({ event }) => event.t === 'prompt')
        .map(({ index }) => index);
      const outcomes = beats.filter((beat) => beat.kind === 'promptOutcome').map((beat) => beat.throughEvent);
      expect(outcomes, `bout ${n}`).toEqual(promptEvents);
      for (const [k, beat] of beats.entries()) {
        if (beat.kind !== 'promptSetup') continue;
        expect(beat.throughEvent, `bout ${n}`).toBeLessThan(beats[k + 1].throughEvent);
        expect(beats[k + 1].kind).toBe('promptOutcome');
      }
    }
  });
});

// --- the HUD never disagrees with the line ----------------------------------

describe('the HUD agrees with the line on screen, at every beat', () => {
  /** One bout of each finish type, found in the sample. */
  const byMethod = (predicate: (result: FightResult) => boolean) => {
    const found = sample.find(({ result }) => predicate(result));
    if (!found) throw new Error('no bout of that kind in the sample');
    return found;
  };

  const cases: [string, typeof sample[number]][] = [
    ['KO', byMethod((r) => r.method === 'KO')],
    ['submission', byMethod((r) => r.method === 'SUB')],
    ['decision', byMethod((r) => ['UD', 'SD', 'MD', 'DRAW'].includes(r.method))],
  ];

  for (const [label, { result, beats }] of cases) {
    it(`${label}: the state a beat describes is already revealed when its line shows`, () => {
      for (let revealed = 1; revealed <= beats.length; revealed++) {
        const beat = beats[revealed - 1];
        const cursor = cursorAfter(beats, revealed, result.events.length);
        const hud = deriveHudState(result.events, cursor, result.summary.fighterAId, result.summary.fighterBId);

        if (beat.kind === 'rocked') {
          // The line says a man is hurt. The knockdown must already be in the
          // HUD, or the bar says he is fine while the feed says he is not.
          const hurt = beat.facts.side === 'a' ? hud.rockedA : hud.rockedB;
          expect(hurt, `${label}: rocked beat ${beat.index} with no knockdown revealed`).toBe(true);
        }

        if (beat.kind === 'roundEnd') {
          // The horn's own event carries the stamina reading, so revealing the
          // beat must have revealed the event, not stopped one short of it.
          expect(result.events[beat.throughEvent].t).toBe('roundEnd');
          expect(hud.roundsScored).toBe(beat.round);
        }

        if (beat.kind === 'finish') {
          expect(result.events[beat.throughEvent].t).toBe('finish');
          expect(cursor).toBe(result.events.length);
        }
      }
    });
  }

  it('the cursor only ever moves forward as beats are revealed', () => {
    for (const { result, beats } of sample) {
      let previous = 0;
      for (let revealed = 0; revealed <= beats.length; revealed++) {
        const cursor = cursorAfter(beats, revealed, result.events.length);
        expect(cursor).toBeGreaterThanOrEqual(previous);
        previous = cursor;
      }
      expect(previous).toBe(result.events.length);
    }
  });
});

// --- the clock ---------------------------------------------------------------

describe("§16.6's beat interval", () => {
  it('is 700ms + 26ms per character, capped at 2600ms', () => {
    expect(beatIntervalFor('')).toBe(BEAT_INTERVAL_FLOOR_MS);
    expect(beatIntervalFor('abcdefghij')).toBe(BEAT_INTERVAL_FLOOR_MS + 10 * MS_PER_CHARACTER);
    expect(beatIntervalFor('x'.repeat(1000))).toBe(BEAT_INTERVAL_CAP_MS);
    // The cap bites at the length where 700 + 26n first reaches 2600.
    const capLength = Math.ceil((BEAT_INTERVAL_CAP_MS - BEAT_INTERVAL_FLOOR_MS) / MS_PER_CHARACTER);
    expect(beatIntervalFor('x'.repeat(capLength))).toBe(BEAT_INTERVAL_CAP_MS);
    expect(beatIntervalFor('x'.repeat(capLength - 1))).toBeLessThan(BEAT_INTERVAL_CAP_MS);
  });

  /** Wall-clock seconds a bout takes to play, walkout excluded. */
  const seconds = (lines: { text: string }[]) =>
    lines.reduce((total, line) => total + beatIntervalFor(line.text), 0) / 1000;

  it('a three-round decision plays in 45-70 seconds', () => {
    // The Verify item for this loop. Measured over every three-round decision in
    // the sample rather than one, because a single bout would be measuring its
    // own beat count.
    const distances = sample.filter(
      ({ result }) => result.endRound === 3 && !result.events.some((event) => event.t === 'finish'),
    );
    expect(distances.length, 'no three-round decision in the sample').toBeGreaterThan(10);

    const durations = distances.map(({ lines }) => seconds(lines));
    const mean = durations.reduce((sum, value) => sum + value, 0) / durations.length;
    const min = Math.min(...durations);
    const max = Math.max(...durations);
    console.log(
      `  three-round decisions: n=${durations.length}, mean ${mean.toFixed(1)}s, range ${min.toFixed(1)}-${max.toFixed(1)}s`,
    );
    expect(mean, `mean was ${mean.toFixed(1)}s`).toBeGreaterThanOrEqual(45);
    expect(mean, `mean was ${mean.toFixed(1)}s`).toBeLessThanOrEqual(70);
  });

  it('a round-one finish is not truncated', () => {
    // §16.6's other half: "a round-1 KO does not feel truncated."
    //
    // Measured rather than guessed at, and the measurement moved the bar. The
    // shortest round-one finish in the sample is four beats — walkout, the
    // exchange that did it, the knockdown, the call — which at ~9 seconds plus
    // the walkout is not a truncated fight, it is a fight that ended in twenty
    // seconds. Narrating it longer would be narrating something that did not
    // happen. So the floor here is the SHAPE rather than a duration: a finish
    // must be introduced, caused, and called.
    const early = sample.filter(
      ({ result }) => result.endRound === 1 && result.events.some((event) => event.t === 'finish'),
    );
    expect(early.length, 'no round-one finish in the sample').toBeGreaterThan(0);

    for (const [n, { beats, lines }] of early.entries()) {
      const kinds = beats.map((beat) => beat.kind);
      expect(kinds[0], `round-one finish ${n} does not open`).toBe('open');
      expect(kinds[kinds.length - 1], `round-one finish ${n} does not close`).toBe('finish');
      // Something between the two, so the finish has a cause on screen.
      expect(kinds.length, `round-one finish ${n} is ${kinds.length} beats`).toBeGreaterThanOrEqual(4);
      expect(seconds(lines), `round-one finish ${n}`).toBeGreaterThan(8);
    }

    const durations = early.map(({ lines }) => seconds(lines));
    const shortest = early.reduce((a, b) => (a.beats.length <= b.beats.length ? a : b));
    console.log(
      `  round-one finishes: n=${durations.length}, ` +
        `mean ${(durations.reduce((s, v) => s + v, 0) / durations.length).toFixed(1)}s, ` +
        `shortest ${Math.min(...durations).toFixed(1)}s / ${shortest.beats.length} beats ` +
        `[${shortest.beats.map((beat) => beat.kind).join(' > ')}]`,
    );
  });

  it('no line is so long the clock can never finish revealing it', () => {
    // §16.6 allows pre-emption — "the in-flight line snaps to complete and the
    // feed takes the finish" — and CommentaryFeed handles it by construction:
    // only the current row animates, and a line still revealing when the next
    // beat lands becomes history, which always renders whole.
    //
    // What is NOT acceptable is a line that is pre-empted EVERY time, because
    // then nobody ever reads the end of it. The clock allows 700 + 26n ms and
    // the reveal takes 26n, so a line is safe until the 2600ms cap bites: past
    // 100 characters, 26n exceeds the cap and the tail is unreadable by
    // construction rather than by collision.
    //
    // Measured against the shipped pool: the longest line is 94 characters, so
    // no line is currently cut off at all. This is the guard on that, and it is
    // the reason §16.6's word ranges (6-14 pbp, 10-20 colour) are the right
    // shape — they keep prose inside a clock the design fixed independently.
    const readableCeiling = Math.floor(BEAT_INTERVAL_CAP_MS / MS_PER_CHARACTER);
    const longest = pool.reduce((a, b) => (a.text.length >= b.text.length ? a : b));
    console.log(`  longest line: ${longest.text.length} chars ('${longest.id}'), ceiling ${readableCeiling}`);
    for (const line of pool) {
      expect(
        line.text.length,
        `line '${line.id}' is ${line.text.length} chars — past ${readableCeiling} its tail can never be revealed`,
      ).toBeLessThanOrEqual(readableCeiling);
    }
  });

  it('never asks the player to read faster than the clock allows', () => {
    // The reveal runs at MS_PER_CHARACTER; the interval is that plus 700ms,
    // until the cap. So a line is fully readable before it is replaced unless
    // the cap bites — which is §16.6's stated pre-emption, not a defect. What
    // must never happen is a beat arriving before ANY of its line is readable.
    for (const { lines } of sample) {
      for (const line of lines) {
        expect(beatIntervalFor(line.text)).toBeGreaterThanOrEqual(BEAT_INTERVAL_FLOOR_MS);
      }
    }
  });
});
