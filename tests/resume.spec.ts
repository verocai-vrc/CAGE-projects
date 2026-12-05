// Loop 9.12 — resuming a saved bout never loses or repeats a decision.

import { describe, expect, it } from 'vitest';
import { archetypes, balance, namePools, amateurMoments } from '../src/content';
import { runBout, type ActiveBout } from '../src/career/bout';
import { generateOpponent } from '../src/career/matchmaking';
import { startCareer } from '../src/career/progression';
import { careerRng, originRng } from '../src/career/seed';
import { rollRandomOrigin } from '../src/career/origin';
import { classifyCut } from '../src/career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { resumeBeat } from '../src/fight/resume';
import { extractBeats } from '../src/narration/beats';
import type { FightEvent } from '../src/engine/types';

function boutOf(seed: string) {
  const origin = rollRandomOrigin(amateurMoments, originRng(seed));
  const face = serializeFaceCode(faceFromSeed(originRng(seed)));
  const career = startCareer(origin, seed, 'player-1', 'Your Fighter', { face });
  const opponent = generateOpponent(
    archetypes, namePools, careerRng(seed, 'opponent', 0),
    { weightClass: career.player!.weightClass, idPrefix: 'opp' },
    (rng) => serializeFaceCode(faceFromSeed(rng)),
  );
  const { result } = runBout({
    careerSeed: seed, index: 0, player: career.player!, opponent,
    cutQuality: classifyCut(career.weightCutProgress, balance),
    tier: 'title', plans: {}, tactics: {}, cutWork: {}, prompts: {},
  });
  return { events: result.events, beats: extractBeats(result) };
}

function findBout() {
  for (let i = 0; i < 40; i++) {
    const found = boutOf(`RESUME${i}`);
    const prompts = found.events.filter((e) => e.t === 'prompt');
    if (prompts.length >= 3) return found;
  }
  throw new Error('no seed with three prompts');
}

const { events, beats } = findBout();
const promptEvents = events.filter((e): e is Extract<FightEvent, { t: 'prompt' }> => e.t === 'prompt');
const outcomeOf = (k: number) =>
  beats.find((b) => b.kind === 'promptOutcome' && b.throughEvent === events.indexOf(promptEvents[k]))!;
const setupOf = (k: number) =>
  beats.find((b) => b.kind === 'promptSetup' && b.facts.index === promptEvents[k].index)!;

type Saved = Pick<ActiveBout, 'prompts' | 'autoPrompts' | 'roundsRevealed'>;
const answer = { action: 'x', performance: 0.5 };

describe('resumeBeat', () => {
  it('a fresh bout resumes at the first beat', () => {
    const saved: Saved = { prompts: {}, autoPrompts: [], roundsRevealed: 0 };
    expect(resumeBeat(beats, saved, events)).toBe(0);
  });

  it("resumes right after the last handled prompt's outcome", () => {
    // Prompt 0 answered, prompt 1 left on auto; the round watched is earlier.
    const saved: Saved = { prompts: { 0: answer }, autoPrompts: [1], roundsRevealed: 0 };
    const at = resumeBeat(beats, saved, events);
    expect(at).toBe(outcomeOf(1).index + 1);
    // The decision just made is not replayed: its setup is behind the cursor.
    expect(at).toBeGreaterThan(setupOf(1).index);
  });

  it('takes the later of the revealed round and the handled prompt', () => {
    const lastRound = Math.max(...beats.map((b) => b.round));
    const early: Saved = { prompts: { 0: answer }, autoPrompts: [], roundsRevealed: lastRound - 1 };
    const firstAfter = beats.findIndex((b) => b.round > lastRound - 1);
    // Prompts after the revealed round stay capped; the round position is the later one
    // whenever no unhandled prompt sits before it.
    const atUncapped = resumeBeat(beats, { ...early, autoPrompts: promptEvents.map((e) => e.index) }, events);
    expect(atUncapped).toBeGreaterThanOrEqual(firstAfter);
  });

  it('never skips an unhandled prompt', () => {
    // Claims the whole bout is revealed, but prompt 0 was never handled.
    const saved: Saved = { prompts: {}, autoPrompts: [], roundsRevealed: 99 };
    expect(resumeBeat(beats, saved, events)).toBeLessThanOrEqual(setupOf(0).index);

    // Prompt 0 handled, prompt 1 not: stop at prompt 1's setup at the latest.
    const half: Saved = { prompts: { 0: answer }, autoPrompts: [], roundsRevealed: 99 };
    const at = resumeBeat(beats, half, events);
    expect(at).toBeLessThanOrEqual(setupOf(1).index);
    expect(at).toBeGreaterThanOrEqual(outcomeOf(0).index + 1);
  });
});
