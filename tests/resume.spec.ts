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

  const firstAfterRound = (r: number) => {
    const at = beats.findIndex((b) => b.round > r);
    return at === -1 ? beats.length : at;
  };

  it('takes the later of the two positions: the revealed round wins', () => {
    // Every prompt in prompt 0's round handled, and that round watched to its end.
    const round = promptEvents[0].round;
    const auto = promptEvents.filter((e) => e.round <= round).map((e) => e.index);
    const last = auto.length - 1;
    const saved: Saved = { prompts: {}, autoPrompts: auto, roundsRevealed: round };
    // The round position is strictly later than the prompt position.
    expect(firstAfterRound(round)).toBeGreaterThan(outcomeOf(last).index + 1);
    expect(resumeBeat(beats, saved, events)).toBe(firstAfterRound(round));
  });

  it('takes the later of the two positions: the handled prompt wins', () => {
    // Prompts 0..1 handled; only the rounds before prompt 1's round watched.
    const round = promptEvents[1].round;
    const saved: Saved = { prompts: { [promptEvents[0].index]: answer }, autoPrompts: [promptEvents[1].index], roundsRevealed: round - 1 };
    expect(outcomeOf(1).index + 1).toBeGreaterThan(firstAfterRound(round - 1));
    expect(resumeBeat(beats, saved, events)).toBe(outcomeOf(1).index + 1);
  });

  it('never skips an unhandled prompt: the cap is its setup beat', () => {
    // Claims the whole bout is revealed, but prompt 0 was never handled.
    const none: Saved = { prompts: {}, autoPrompts: [], roundsRevealed: 99 };
    expect(resumeBeat(beats, none, events)).toBe(setupOf(0).index);

    // Prompt 0 handled, prompt 1 not: stop exactly at prompt 1's setup.
    const half: Saved = { prompts: { [promptEvents[0].index]: answer }, autoPrompts: [], roundsRevealed: 99 };
    expect(resumeBeat(beats, half, events)).toBe(setupOf(1).index);
  });

  it('handled 0 and 2 but not 1 stops at 1\'s setup', () => {
    const saved: Saved = {
      prompts: { [promptEvents[0].index]: answer },
      autoPrompts: [promptEvents[2].index],
      roundsRevealed: 0,
    };
    // Prompt 2's outcome is later, but prompt 1 is still owed a decision.
    expect(outcomeOf(2).index + 1).toBeGreaterThan(setupOf(1).index);
    expect(resumeBeat(beats, saved, events)).toBe(setupOf(1).index);
    // Same with every round claimed as watched.
    expect(resumeBeat(beats, { ...saved, roundsRevealed: 99 }, events)).toBe(setupOf(1).index);
  });
});
