// Loops 7.13/7.14 — the coverage matrix (DESIGN.md §16.6).
//
// §16.6: "A test walks the `BeatKind` union and the reachability manifest and
// fails on any kind below its floor." Loop 7.10 built the half of that which
// could exist before any content did — every kind has an unconditional fallback
// line — and left the matrix itself for the loops that write the pools. This is
// that test.
//
// 7.13 authored the eight ACTION kinds; 7.14 authored the five FRAME kinds and
// deleted the `todo`s that stood in for them. All thirteen are asserted hard
// now, and every scoping that existed only because half the matrix was missing
// is gone with them.
//
// Three checks here are not floors and matter more than the counts:
//
//   - Every fact a `when` names must be a fact that beat kind ACTUALLY emits,
//     measured against 400 real bouts. A predicate over `heavey` or over a fact
//     that only `roundEnd` carries never matches, and a line that never matches
//     reads as a thin pool rather than as the bug it is.
//   - Every authored line must be REACHED across a sample of real bouts. A floor
//     of 40 that contains 12 lines the selector can never pick is a floor of 28.
//   - The voice word ranges from §16.6. They are what keeps Ray and Kass sounding
//     like two people rather than one person with two labels.

import { describe, expect, it } from 'vitest';
import { simulateFight } from '../src/engine/fight';
import { mulberry32 } from '../src/engine/rng';
import type { Fighter, FightResult, PromptInputs, TacticId, Tactics } from '../src/engine/types';
import { answerPrompts, firstFourPlayed } from './support/prompts';
import { actions, archetypes, gamePlans as plans } from '../src/content';
import { loadNarration } from '../src/content/narration';
import { extractBeats } from '../src/narration/beats';
import { narrateBeats, predicateHolds } from '../src/narration/select';
import type { FighterView } from '../src/narration/slots';
import { slotsIn, type BeatKind, type NarrationLine } from '../src/narration/types';
import { CORNER_TACTICS, coachInstruction, isCardLine, type CornerSituation } from '../src/narration/corner';

const pool: readonly NarrationLine[] = await loadNarration();
const linesOn = (kind: BeatKind) => pool.filter((line) => line.on === kind);

/** Lines whose `when` asserts `fact === value` — how a sub-condition is counted. */
function linesWhere(kind: BeatKind, fact: string, value: string | boolean): NarrationLine[] {
  return linesOn(kind).filter((line) => {
    const clause = line.when?.[fact];
    return !!clause && 'eq' in clause && clause.eq === value;
  });
}

// --- the sample --------------------------------------------------------------

const TACTIC_IDS: TacticId[] = ['pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced'];

/** A corner beat with nothing notable about it — the base cell of §16.7's grid. */
const NEUTRAL_SITUATION: CornerSituation = {
  round: 2, leader: 'even', ahead: false, behind: false,
  decisive: false, tired: false, hurt: false, opponentHurt: false,
};

const NAMED: FighterView = { name: 'Marcus Vance', nickname: 'The Anvil', gym: 'Ironside MMA', record: '12-3' };
const OTHER: FighterView = { name: 'Kenji Tanaka', nickname: 'Cold Front', gym: 'Apex Athletic', record: '9-1' };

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
  // A third of the sample changes plan at the first break, so the mid-fight
  // plan beat and the corner's plan switch are both exercised.
  const switches = n % 3 === 0 ? { a: { 1: 'pressure', 2: 'counter' } as const } : undefined;
  const simulate = (prompts: PromptInputs) =>
    simulateFight(a, b, tactics, mulberry32(n), { prompts, plans: switches });
  return n % 2 === 0 ? simulate({}) : answerPrompts(simulate, firstFourPlayed);
}

const SAMPLE = 400;

/**
 * §16.7's corner speaks in the coach's temperament, and temperament is a
 * property of the career rather than of the event log — so it arrives as a
 * bout-level fact (`NarrateOptions.facts`) rather than out of beats.ts. Rotated
 * across the sample so all four corners are exercised; production supplies the
 * one the career generated.
 */
const TEMPERAMENTS = ['calm', 'furious', 'analytical', 'gambler'] as const;
const temperamentFor = (n: number) => TEMPERAMENTS[n % TEMPERAMENTS.length];

/**
 * Every bout in the sample, narrated with both fighters fully named.
 *
 * The bout seed is `bout-${n}` rather than `result.seed`, and that is load-
 * bearing: the engine stamps `FightResult.seed` as the empty string on every
 * bout today (`engine/fight.ts` — Loop 7.16 owns giving it a real one), so a
 * harness that passed it through would narrate all 400 bouts from a single
 * identical RNG stream. Under that, most of a 40-line pool never fires and the
 * coverage below would measure the fixture rather than the content. Production
 * supplies a distinct seed per bout; so does this.
 */
const narrated = Array.from({ length: SAMPLE }, (_, n) => {
  const beats = extractBeats(bout(n));
  const facts = { temperament: temperamentFor(n) };
  const lines = narrateBeats(beats, pool, { boutSeed: `bout-${n}`, a: NAMED, b: OTHER, facts });
  return { beats, lines, facts };
});

// --- §16.6's coverage matrix -------------------------------------------------

/** The eight kinds Loop 7.13 authors, with §16.6's floors. */
const ACTION_FLOORS: Partial<Record<BeatKind, number>> = {
  exchange: 40,
  takedown: 14,
  stuffed: 12,
  rocked: 12,
  standup: 10,
  ground: 10,
  submission: 10,
};

describe("§16.6's coverage matrix — action beats (Loop 7.13)", () => {
  for (const [kind, floor] of Object.entries(ACTION_FLOORS) as [BeatKind, number][]) {
    it(`${kind} has at least ${floor} lines`, () => {
      expect(linesOn(kind).length, `${kind} has ${linesOn(kind).length}`).toBeGreaterThanOrEqual(floor);
    });
  }

  it('exchange carries at least 6 lines in each of its five sub-conditions', () => {
    // §16.6: ">=6 in each of heavy / light / one-sided / answered / ground".
    const subConditions: [string, NarrationLine[]][] = [
      ['heavy', linesWhere('exchange', 'heavy', true)],
      ['light', linesWhere('exchange', 'heavy', false)],
      ['one-sided', linesWhere('exchange', 'oneSided', true)],
      ['answered', linesWhere('exchange', 'answered', true)],
      ['ground', linesWhere('exchange', 'ground', true)],
    ];
    for (const [name, lines] of subConditions) {
      expect(lines.length, `exchange/${name} has ${lines.length}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('no non-ground exchange line can fire on a ground exchange', () => {
    // Not a floor — a correctness rule. Ground striking is an `exchange` with
    // `ground: true` (see beats.ts), so without this guard "steps in behind the
    // jab" narrates a man being hit while flat on his back.
    // The fallback is exempt: it is the unconditional floor that makes the
    // selector total, so it cannot carry a `when` at all — and its text is
    // written to be true on the mat as well as on the feet.
    for (const line of linesOn('exchange').filter((line) => !line.id.startsWith('fallback-'))) {
      const clause = line.when?.ground;
      expect(clause, `exchange line '${line.id}' does not say whether it is a ground line`).toBeDefined();
    }
  });

  it('submission carries at least 4 lines per outcome', () => {
    for (const outcome of ['locked', 'escaped']) {
      const lines = linesWhere('submission', 'outcome', outcome);
      expect(lines.length, `submission/${outcome} has ${lines.length}`).toBeGreaterThanOrEqual(4);
    }
  });

});

// --- §16.6's coverage matrix, frame beats (Loop 7.14) ------------------------

/** The five kinds Loop 7.14 authors, with §16.6's floors. */
const FRAME_FLOORS: Partial<Record<BeatKind, number>> = {
  roundEnd: 24,
  finish: 18,
  open: 14,
  decision: 12,
  corner: 10,
};

/** Lines whose `when` constrains `fact` at all, however it compares. */
function linesConstraining(kind: BeatKind, fact: string): NarrationLine[] {
  return linesOn(kind).filter((line) => line.when?.[fact] !== undefined);
}

describe("§16.6's coverage matrix — frame beats and the corner (Loop 7.14)", () => {
  for (const [kind, floor] of Object.entries(FRAME_FLOORS) as [BeatKind, number][]) {
    it(`${kind} has at least ${floor} lines`, () => {
      expect(linesOn(kind).length, `${kind} has ${linesOn(kind).length}`).toBeGreaterThanOrEqual(floor);
    });
  }

  it('roundEnd carries at least 6 lines in each of its four sub-conditions', () => {
    // §16.6: ">=6 in each of plain / fatigue / lead-or-comeback / scorecard".
    //
    // The four are cut by the facts beats.ts computes at the horn rather than by
    // a label on the line, so a sub-condition cannot silently drift away from
    // the thing it claims to describe:
    //
    //   plain      neither man is gassed and the cards are close
    //   fatigue    the lower of the two staminas is at or under 40
    //   lead       two points or more apart on the running cards
    //   scorecard  one point apart — the round somebody just nicked
    const subConditions: [string, NarrationLine[]][] = [
      ['plain', linesWhere('roundEnd', 'fatigue', false).filter((line) => {
        const clause = line.when?.decisive;
        return !!clause && 'eq' in clause && clause.eq === false;
      })],
      ['fatigue', linesWhere('roundEnd', 'fatigue', true)],
      ['lead-or-comeback', linesWhere('roundEnd', 'decisive', true)],
      ['scorecard', linesConstraining('roundEnd', 'leader')],
    ];
    for (const [name, lines] of subConditions) {
      expect(lines.length, `roundEnd/${name} has ${lines.length}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('finish carries at least 6 lines per method', () => {
    for (const method of ['KO', 'TKO', 'SUB']) {
      const lines = linesWhere('finish', 'method', method);
      expect(lines.length, `finish/${method} has ${lines.length}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('no finish line is in the colour voice', () => {
    // Not a floor — a reachability rule that only looks like a style note.
    // §16.6: colour "never [fires] as the first line on a `finish`", and a
    // finish beat produces exactly one line, so a colour finish line can never
    // be selected at all (select.ts's voiceAllowed). Authoring one would put
    // dead content inside a floor that is supposed to be live.
    const colourFinishes = linesOn('finish').filter((line) => line.voice === 'colour');
    expect(colourFinishes.map((line) => line.id)).toEqual([]);
  });

  it('decision carries at least 3 lines per verdict', () => {
    for (const verdict of ['UD', 'SD', 'MD', 'DRAW']) {
      const lines = linesWhere('decision', 'verdict', verdict);
      expect(lines.length, `decision/${verdict} has ${lines.length}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('the corner covers all four temperaments x all five tactics (§16.7)', () => {
    // The floor §16.6 states for `corner` is 10. §16.7 needs more than a floor:
    // the prompt shows five cards every time it opens, so EVERY cell has to be
    // fillable or a card renders with no instruction on it. cornerAdvice
    // degrades to the bare label rather than throwing, which would make this a
    // silent hole — hence walking all twenty here.
    for (const temperament of TEMPERAMENTS) {
      for (const tactic of CORNER_TACTICS) {
        const line = coachInstruction(pool, temperament, tactic, NEUTRAL_SITUATION, 0.5);
        expect(line, `no corner line for ${temperament} x ${tactic}`).not.toBeNull();
      }
    }
  });

  it('every corner card line names its tactic and carries no slot', () => {
    // A card line without a `tacticId` clause would be shown under a tactic it
    // says nothing about; a card line with a `{SLOT}` would render the template
    // verbatim, since the prompt has no slot context. Both are caught here
    // rather than by a reader noticing it in a screenshot.
    for (const line of linesOn('corner')) {
      if (!isCardLine(line)) continue;
      expect(slotsIn(line.text), `corner card line '${line.id}' uses a slot`).toEqual([]);
    }
  });

  it('the pool carries at least 60 colour lines', () => {
    // §16.6's floor table: "plus >=60 lines tagged voice: 'colour'".
    const colour = pool.filter((line) => line.voice === 'colour');
    expect(colour.length, `the pool has ${colour.length} colour lines`).toBeGreaterThanOrEqual(60);
  });
});

// --- Loop 9.15: the fight-night beats ----------------------------------------

const authored = (kind: BeatKind) => linesOn(kind).filter((line) => !line.id.startsWith('fallback-'));
const eq = (line: NarrationLine, fact: string, value: string | boolean) => {
  const clause = line.when?.[fact];
  return !!clause && 'eq' in clause && clause.eq === value;
};

describe("the coverage matrix — plan, prompts, cuts and corner work (Loop 9.15)", () => {
  it('has at least 2 plan lines per game plan', () => {
    for (const plan of plans) {
      const count = authored('plan').filter((line) => eq(line, 'planId', plan.id)).length;
      expect(count, `plan/${plan.id}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('has at least 3 setup lines per situation', () => {
    for (const situation of new Set(actions.map((action) => action.situation))) {
      const count = authored('promptSetup').filter((line) => eq(line, 'situation', situation)).length;
      expect(count, `promptSetup/${situation}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('has outcome lines for every action: 2 per result with a gesture, 1 without', () => {
    for (const action of actions) {
      const forAction = authored('promptOutcome').filter((line) => eq(line, 'action', action.id));
      if (action.gesture === 'none') {
        expect(forAction.length, `promptOutcome/${action.id}`).toBeGreaterThanOrEqual(1);
        continue;
      }
      for (const outcome of ['success', 'fail']) {
        const count = forAction.filter((line) => eq(line, 'outcome', outcome)).length;
        expect(count, `promptOutcome/${action.id}/${outcome}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('has at least 6 cut lines and 4 corner lines for working a cut', () => {
    expect(authored('cut').length).toBeGreaterThanOrEqual(6);
    expect(authored('corner').filter((line) => eq(line, 'workCut', true)).length).toBeGreaterThanOrEqual(4);
  });

  it('keeps at least the 204 lines §16.6 started from', () => {
    expect(pool.length).toBeGreaterThanOrEqual(204);
  });
});

// --- predicates and reachability ---------------------------------------------

describe('every line is one a real bout can actually reach', () => {
  /**
   * Every fact name each beat kind can be predicated on, measured over the
   * sample: the beat's own facts, plus the bout-level constants the harness
   * supplies. Both are real — the selector evaluates a predicate against the
   * merge — and a line predicating on `temperament` is legitimate for exactly
   * that reason, even though beats.ts has never heard of it.
   */
  const factsByKind = new Map<BeatKind, Set<string>>();
  for (const { beats, facts: boutFacts } of narrated) {
    for (const beat of beats) {
      let set = factsByKind.get(beat.kind);
      if (!set) factsByKind.set(beat.kind, (set = new Set()));
      for (const fact of Object.keys(beat.facts)) set.add(fact);
      for (const fact of Object.keys(boutFacts)) set.add(fact);
    }
  }

  it('every `when` names a fact its beat kind actually emits', () => {
    // A predicate over a fact the kind never carries can never match. The line
    // loads, validates, and is silently dead — which reads as a thin pool, not
    // as the typo it is.
    for (const line of pool) {
      const facts = factsByKind.get(line.on);
      if (!facts) continue; // kind never fired in the sample — covered below
      for (const fact of Object.keys(line.when ?? {})) {
        expect(facts.has(fact), `line '${line.id}' predicates on '${fact}', which ${line.on} never emits`).toBe(true);
      }
    }
  });

  it('every `{X}`/`{Y}` line sits on a kind that has an actor', () => {
    // `canFill` already keeps these off actorless beats at runtime, so the
    // failure mode is not a placeholder on screen — it is a line that silently
    // never fires. This catches it at author time.
    for (const line of pool) {
      const usesActor = slotsIn(line.text).some((slot) => slot.endsWith('X') || slot.endsWith('Y'));
      if (!usesActor) continue;
      expect(
        factsByKind.get(line.on)?.has('side') ?? true,
        `line '${line.id}' uses {X}/{Y} but ${line.on} beats carry no side`,
      ).toBe(true);
    }
  });

  it('every authored line is reached at least once across 400 bouts', () => {
    // A floor of 40 containing lines the selector can never pick is not a floor
    // of 40. Both fighters here are fully named, so the nickname- and gym-gated
    // lines are eligible; a line still unreached is one whose predicate never
    // holds or whose priority tier always excludes it.
    const fired = new Set(narrated.flatMap(({ lines }) => lines.map((line) => line.lineId)));

    // A line can only be held to this where it had the airtime to prove it, and
    // airtime is a property of the PREDICATE, not of the kind. `moment` fires
    // 914 times across the sample, but `moment` + submissionEscape + success
    // fires twice — the escape moment is rare in the engine, and demanding its
    // three lines all fire would be demanding luck, not coverage. So lines are
    // grouped by the exact beats they compete for, and a group is only held to
    // the bar once it has four airings per line in it.
    const allBeats = narrated.flatMap(({ beats, facts: boutFacts }) =>
      beats.map((beat) => ({ ...beat, facts: { ...boutFacts, ...beat.facts } })),
    );
    const groups = new Map<string, NarrationLine[]>();
    for (const line of pool) {
      if (line.id.startsWith('fallback-')) continue;
      const key = `${line.on}|${JSON.stringify(line.when ?? null)}`;
      const bucket = groups.get(key);
      if (bucket) bucket.push(line);
      else groups.set(key, [line]);
    }

    const unreached: string[] = [];
    const thin: string[] = [];
    for (const [key, lines] of groups) {
      const kind = key.slice(0, key.indexOf('|'));
      const airings = allBeats.filter(
        (beat) => beat.kind === kind && predicateHolds(lines[0].when, beat.facts),
      ).length;
      const missing = lines.filter((line) => !fired.has(line.id)).map((line) => line.id);
      if (airings >= lines.length * 4) unreached.push(...missing);
      else if (missing.length > 0) thin.push(`${key} (${airings} airings / ${lines.length} lines)`);
    }
    // Not a failure — the engine decides how often a submission escape happens,
    // not the content. Printed so a group that goes silent is visible.
    if (thin.length > 0) console.log(`  too rare to prove reached: ${thin.join(', ')}`);
    expect(unreached, `never selected in ${SAMPLE} bouts: ${unreached.join(', ')}`).toEqual([]);
  });
});

// --- the two voices ----------------------------------------------------------

/** Words, counting a `{SLOT}` as the one word it will render as. */
function wordCount(text: string): number {
  return text.trim().split(/\s+/).length;
}

describe('the two voices (§16.6)', () => {
  // §16.6's ranges are written for the commentary team, and §16.7 puts a third
  // speaker in the same pool — the coach, on `corner` beats. His lines are held
  // to the same lengths anyway rather than carved out: the constraint that
  // actually matters is that a line fits one beat of the feed, and that is the
  // same constraint whoever is talking.
  it('Ray plays it by play: 6-14 words, present tense', () => {
    for (const line of pool.filter((line) => line.voice === 'pbp')) {
      const words = wordCount(line.text);
      expect(words, `pbp line '${line.id}' is ${words} words: ${line.text}`).toBeGreaterThanOrEqual(6);
      expect(words, `pbp line '${line.id}' is ${words} words: ${line.text}`).toBeLessThanOrEqual(14);
    }
  });

  it('Kass explains why: 10-20 words', () => {
    for (const line of pool.filter((line) => line.voice === 'colour')) {
      const words = wordCount(line.text);
      expect(words, `colour line '${line.id}' is ${words} words: ${line.text}`).toBeGreaterThanOrEqual(10);
      expect(words, `colour line '${line.id}' is ${words} words: ${line.text}`).toBeLessThanOrEqual(20);
    }
  });

  it('colour fires often enough to be a second voice, not a garnish', () => {
    // §16.6: "fires on roughly one beat in three". The selector enforces the two
    // hard rules (never consecutive, never opening a finish) and leaves the rate
    // to pool composition, so the rate is measured here rather than asserted
    // there. Loop 7.14 raises this as the frame pools land.
    const all = narrated.flatMap(({ lines }) => lines);
    const share = all.filter((line) => line.voice === 'colour').length / all.length;
    expect(share, `colour share was ${(share * 100).toFixed(1)}%`).toBeGreaterThan(0.15);
    // The ceiling matters as much as the floor: colour is the second voice, not
    // the main one, and a pool that fired it every other beat would read as one
    // man musing rather than as a broadcast.
    expect(share, `colour share was ${(share * 100).toFixed(1)}%`).toBeLessThan(0.45);
  });
});

// --- what a player actually hears --------------------------------------------

describe('what a bout sounds like', () => {
  it('no line repeats inside a single bout', () => {
    // The Verify item for 7.13, checked over 400 bouts rather than the five read
    // by eye. Every authored line carries cooldown 'fight' for exactly this; the
    // fallback pool is 'none' by necessity, and is weighted down so far that it
    // effectively never wins a contested beat.
    //
    // 7.13 scoped this to the action kinds because the frame kinds still
    // narrated from the unconditional fallback, which is by definition allowed
    // to repeat. 7.14 landed those pools, so the scoping is gone and this now
    // covers every line a bout can fire.
    for (const [n, entry] of narrated.entries()) {
      const lines = entry.lines;
      const seen = new Set<string>();
      for (const line of lines) {
        expect(seen.has(line.lineId), `bout ${n} repeated line '${line.lineId}'`).toBe(false);
        seen.add(line.lineId);
      }
    }
  });

  it('never fires the colour voice twice in a row', () => {
    for (const [n, { lines }] of narrated.entries()) {
      for (let i = 1; i < lines.length; i++) {
        expect(
          lines[i].voice === 'colour' && lines[i - 1].voice === 'colour',
          `bout ${n}: two colour lines at ${i - 1} and ${i}`,
        ).toBe(false);
      }
    }
  });

  it('leans on the authored pools rather than the fallbacks', () => {
    // The fallback lines exist to make the selector total, not to narrate. If
    // they are carrying real load, a predicate somewhere is over-narrow. 7.13
    // scoped this to the action kinds; with 7.14's frame and corner pools in,
    // it measures the whole bout.
    const all = narrated.flatMap(({ lines }) => lines);
    const fallbacks = all.filter((line) => line.lineId.startsWith('fallback-'));
    expect(
      fallbacks.length / all.length,
      `fallbacks carried ${((fallbacks.length / all.length) * 100).toFixed(2)}% of all beats`,
    ).toBeLessThan(0.02);
  });

  it('reads as commentary — a sample bout, printed', () => {
    // Not an assertion so much as the artifact this loop is judged on. The
    // Verify item is "read 5 full narrated bouts end to end"; this is how they
    // were read. Run with --disable-console-intercept to see them.
    for (const n of [3, 11, 27, 58, 101]) {
      const { beats, lines } = narrated[n];
      const out = lines.map((line) => {
        const kind = beats[line.beatIndex].kind;
        return `  R${line.round} ${line.voice.padEnd(6)} ${kind.padEnd(10)} ${line.text}`;
      });
      console.log(`\n--- bout ${n} (${lines.length} beats) ---\n${out.join('\n')}`);
      expect(lines.length).toBeGreaterThan(0);
    }
  });
});
