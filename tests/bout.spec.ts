// Loop 7.16 — the career fights the fight (DESIGN.md §16.2).
//
// Four claims, and the last two are the ones that were impossible before this
// loop:
//
//   1. Every persisted `FightSummary` carries the seed it was produced from.
//      It was the empty string on every summary ever written.
//   2. The same career seed replays a whole career — the same opponents, the
//      same bouts, the same narration, twice.
//   3. A reload mid-bout re-simulates from the seed and resumes at the last
//      completed round, with the narration of the revealed prefix unchanged.
//   4. A corner call diverges the bout from that round on and leaves everything
//      before it alone — the property the resume in (3) rests on.

import { describe, expect, it } from 'vitest';
import { archetypes, balance, namePools } from '../src/content';
import { loadNarration } from '../src/content/narration';
import { boutSeedFor, newActiveBout, runBout } from '../src/career/bout';
import { generateOpponent, offerQuality } from '../src/career/matchmaking';
import { applyAftermath, checkRetirement, startCareer } from '../src/career/progression';
import { careerRng, originRng } from '../src/career/seed';
import { rollRandomOrigin } from '../src/career/origin';
import { sponsorPurseMultiplier } from '../src/career/life';
import { classifyCut, initialCutProgress } from '../src/career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { amateurMoments } from '../src/content';
import { extractBeats } from '../src/narration/beats';
import { narrateBeats } from '../src/narration/select';
import type { CareerState } from '../src/state/store';
import type { Fighter, PromptInputs, TacticId } from '../src/engine/types';
import { anotherAction } from './support/prompts';

const pool = await loadNarration();

function newCareer(seed: string): CareerState {
  const origin = rollRandomOrigin(amateurMoments, originRng(seed));
  const face = serializeFaceCode(faceFromSeed(originRng(seed)));
  return startCareer(origin, seed, 'player-1', 'Your Fighter', { face });
}

function opponentFor(career: CareerState, index: number): Fighter {
  return generateOpponent(
    archetypes,
    namePools,
    careerRng(career.seed, 'opponent', index),
    { weightClass: career.player!.weightClass, idPrefix: 'opp' },
    (rng) => serializeFaceCode(faceFromSeed(rng)),
  );
}

/** One bout of a career, as FightScreen runs it. */
function fight(
  career: CareerState,
  index: number,
  tactics: Record<number, TacticId> = {},
  prompts: PromptInputs = {},
) {
  const player = career.player!;
  const opponent = opponentFor(career, index);
  const { result, seed } = runBout({
    careerSeed: career.seed,
    index,
    player,
    opponent,
    cutQuality: classifyCut(career.weightCutProgress, balance),
    tier: 'main',
    plans: {},
    cutWork: {},
    tactics,
    prompts,
  });
  const beats = extractBeats(result);
  const lines = narrateBeats(beats, pool, {
    boutSeed: seed,
    a: { name: player.name, nickname: player.nickname, gym: 'Ironside MMA', record: '0-0' },
    b: { name: opponent.name, nickname: opponent.nickname, gym: null, record: '0-0' },
    facts: career.coach ? { temperament: career.coach.temperament } : undefined,
  });
  return { result, seed, opponent, beats, lines };
}

/** Play a whole career the way the hub and fight night do between them. */
function playCareer(seed: string, fights = 8) {
  let career = newCareer(seed);
  const log: { opponent: string; method: string; seed: string; narration: string[] }[] = [];

  for (let index = 0; index < fights; index++) {
    if (career.retired) break;
    const { result, seed: boutSeed, opponent, lines } = fight(career, index);
    const offer = offerQuality(
      career.ranking, career.hype, balance, sponsorPurseMultiplier(career.lifeBars),
    );
    const after = applyAftermath(
      career, career.player!, result, offer, balance, careerRng(career.seed, 'injury', index),
    );
    career = {
      ...after,
      retired: checkRetirement(after, balance),
      weightCutProgress: initialCutProgress,
      activeBout: null,
    };
    log.push({
      opponent: opponent.name,
      method: result.method,
      seed: boutSeed,
      narration: lines.map((line) => line.text),
    });
  }
  return { career, log };
}

// --- 1. the seed is stamped ---------------------------------------------------

describe('a bout knows the seed it came from (§16.2)', () => {
  it('stamps the seed into the result and the summary', () => {
    const career = newCareer('SEEDONE');
    const { result, seed } = fight(career, 0);
    expect(seed).toBe(boutSeedFor('SEEDONE', 0));
    expect(result.seed).toBe(seed);
    expect(result.summary.seed).toBe(seed);
  });

  it('no persisted summary carries an empty seed', () => {
    // The Verify item. Before this loop EVERY summary did: simulateFight cannot
    // know the seed that produced the RNG it was handed, so it wrote ''.
    const { career } = playCareer('SEEDTWO', 12);
    expect(career.fightHistory.length).toBeGreaterThan(0);
    for (const summary of career.fightHistory) {
      expect(summary.seed, 'a summary was persisted with no seed').not.toBe('');
      expect(summary.seed).toMatch(/^SEEDTWO:bout:\d+$/);
    }
  });

  it('every bout of a career gets its own seed', () => {
    const { log } = playCareer('SEEDTHREE', 10);
    expect(new Set(log.map((entry) => entry.seed)).size).toBe(log.length);
  });
});

// --- 2. a whole career replays -----------------------------------------------

describe('one seed replays a whole career', () => {
  it('reproduces the same opponents, bouts and narration, twice', () => {
    // The Verify item, and the reason §16.2 exists: three `Date.now()` call
    // sites used to make this impossible, which reduced the M5 daily run to a
    // shared origin with private fights.
    const first = playCareer('REPLAYME', 10);
    const second = playCareer('REPLAYME', 10);
    expect(second.log).toEqual(first.log);
    expect(second.career.player?.record).toEqual(first.career.player?.record);
    expect(second.career.fightHistory).toEqual(first.career.fightHistory);
  });

  it('a different seed produces a different career', () => {
    const a = playCareer('SEEDALPHA', 6);
    const b = playCareer('SEEDBETA', 6);
    expect(b.log.map((e) => e.opponent)).not.toEqual(a.log.map((e) => e.opponent));
  });

  it('an unstarted bout is a few dozen bytes, not a fighter', () => {
    // §16.2 budgets the active bout at ~200 bytes and §2 bans persisting a
    // result. What makes that affordable is that the opponent is re-derived
    // rather than stored — this is the assertion that keeps it that way.
    const bout = newActiveBout(3, 0, 'main');
    const bytes = JSON.stringify(bout).length;
    expect(bytes).toBeLessThan(200);
    expect(JSON.stringify(bout)).not.toContain('attributes');
  });
});

// --- 3. resume ---------------------------------------------------------------

describe('a reload mid-bout resumes where it left off (§16.2)', () => {
  it('re-simulates from the seed and narrates the revealed prefix identically', () => {
    const career = newCareer('RESUMEME');
    // Two rounds watched, one corner call made — the state a save would hold.
    const tactics: Record<number, TacticId> = { 2: 'pressPace', 3: 'protectLead' };
    const before = fight(career, 0, tactics);

    // A reload rebuilds all of it from `(seed, index, tactics, overrides)`.
    const after = fight(career, 0, { ...tactics });
    expect(after.seed).toBe(before.seed);
    expect(after.result.events).toEqual(before.result.events);
    expect(after.lines).toEqual(before.lines);
  });

  it('resumes at the last completed round, not at the last event', () => {
    // §16.2: "Resume granularity is the round, not the tick, because corner
    // calls are round-keyed." The resume point is every beat belonging to a
    // round at or before `roundsRevealed` — which is what FightScreen computes.
    const career = newCareer('RESUMETWO');
    const { beats, result } = fight(career, 0, { 2: 'pressPace' });
    const roundsRevealed = 1;
    const upTo = beats.filter((beat) => beat.round <= roundsRevealed).length;

    expect(upTo).toBeGreaterThan(0);
    expect(beats[upTo - 1].round).toBe(roundsRevealed);
    // The resumed cursor lands exactly on the horn, so the HUD shows a completed
    // round rather than a stretch of one.
    expect(result.events[beats[upTo - 1].throughEvent].t).toBe('roundEnd');
    if (upTo < beats.length) expect(beats[upTo].round).toBe(roundsRevealed + 1);
  });

  it('answered prompts replay exactly, and only from their own prompt on', () => {
    // A reload re-simulates with the saved answers; the bout it rebuilds must be
    // the one the player was watching, and an answer must leave everything
    // before its prompt alone.
    const career = newCareer('RESUMEPROMPT');
    const plain = fight(career, 0);
    const first = plain.result.events.findIndex((event) => event.t === 'prompt');
    const prompt = plain.result.events[first];
    if (prompt.t !== 'prompt') throw new Error('no prompt in the bout');
    const answers: PromptInputs = { [prompt.index]: { action: anotherAction(prompt.situation, prompt.action), performance: 1 } };

    const answered = fight(career, 0, {}, answers);
    expect(fight(career, 0, {}, answers).result).toEqual(answered.result);
    expect(answered.result.events.slice(0, first)).toEqual(plain.result.events.slice(0, first));
    expect(answered.result.events[first]).toMatchObject({ t: 'prompt', index: prompt.index, played: true });
  });
});

// --- 4. the divergence property the resume rests on --------------------------

describe('a corner call diverges the bout and leaves its prefix alone', () => {
  it('narrates the rounds before the call identically', () => {
    const career = newCareer('CORNERCALL');
    const plain = fight(career, 0, {});
    const called = fight(career, 0, { 2: 'headhunt' });

    const prefixOf = (run: typeof plain) =>
      run.lines.filter((line) => run.beats[line.beatIndex].round < 2).map((line) => line.text);

    expect(prefixOf(called)).toEqual(prefixOf(plain));
    // And it is a real divergence, not a no-op: the event logs part company.
    expect(called.result.events).not.toEqual(plain.result.events);
  });
});
