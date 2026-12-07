// Loop 9.14 — what fight night is waiting on: the pre-fight plan, the next
// prompt, and what "Pular para o fim" records.

import { describe, expect, it } from 'vitest';
import { archetypes, balance, namePools, amateurMoments } from '../src/content';
import { newActiveBout, runBout, type ActiveBout } from '../src/career/bout';
import { generateOpponent } from '../src/career/matchmaking';
import { startCareer } from '../src/career/progression';
import { careerRng, originRng } from '../src/career/seed';
import { rollRandomOrigin } from '../src/career/origin';
import { classifyCut } from '../src/career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { pendingPlan, pendingPrompt, skipToEnd } from '../src/fight/pending';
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
    const found = boutOf(`PENDING${i}`);
    if (found.events.filter((e) => e.t === 'prompt').length >= 3) return found;
  }
  throw new Error('no seed with three prompts');
}

const { events, beats } = findBout();
const promptEvents = events.filter((e): e is Extract<FightEvent, { t: 'prompt' }> => e.t === 'prompt');
const setupOf = (k: number) =>
  beats.find((b) => b.kind === 'promptSetup' && b.facts.index === promptEvents[k].index)!;
const answer = { action: 'pressure', performance: 0.5 };
const fresh = (): ActiveBout => newActiveBout(0, 0, 'title');

describe('pendingPlan', () => {
  it('pendingPlan is true until plans[1] is set', () => {
    expect(pendingPlan(fresh())).toBe(true);
    // A later round's plan is a corner change, not the pre-fight choice.
    expect(pendingPlan({ ...fresh(), plans: { 2: 'pressure' } })).toBe(true);
    expect(pendingPlan({ ...fresh(), plans: { 1: 'counter' } })).toBe(false);
  });
});

describe('pendingPrompt', () => {
  it('pendingPrompt returns k only when its setup beat is next and k is unhandled', () => {
    const k = promptEvents[1].index;
    const at = setupOf(1).index;
    const bout = { ...fresh(), prompts: { [promptEvents[0].index]: answer } };

    expect(pendingPrompt(beats, at, events, bout)).toBe(k);
    // Not yet next, and already past.
    expect(pendingPrompt(beats, at - 1, events, bout)).toBeNull();
    expect(pendingPrompt(beats, at + 1, events, bout)).toBeNull();
    // Handled either way: answered, or left on Automático.
    expect(pendingPrompt(beats, at, events, { ...bout, prompts: { ...bout.prompts, [k]: answer } })).toBeNull();
    expect(pendingPrompt(beats, at, events, { ...bout, autoPrompts: [k] })).toBeNull();
    // The very first beat of a fresh bout is the walkout line, never a prompt.
    expect(pendingPrompt(beats, 0, events, fresh())).toBeNull();
    // Past the end.
    expect(pendingPrompt(beats, beats.length, events, fresh())).toBeNull();
  });
});

describe('skipToEnd', () => {
  it('skipToEnd adds each unhandled prompt exactly once and records no input twice', () => {
    const [p0, p1] = promptEvents.map((e) => e.index);
    const bout: ActiveBout = { ...fresh(), prompts: { [p0]: answer }, autoPrompts: [p1] };
    const skipped = skipToEnd(bout, events, 'distance');

    // The answered prompt keeps its answer and is not also put on auto.
    expect(skipped.prompts).toEqual({ [p0]: answer });
    expect(skipped.autoPrompts).not.toContain(p0);
    // Every other prompt is handled exactly once.
    const others = promptEvents.map((e) => e.index).filter((i) => i !== p0);
    expect([...skipped.autoPrompts].sort((a, b) => a - b)).toEqual(others);
    expect(new Set(skipped.autoPrompts).size).toBe(skipped.autoPrompts.length);
    // The pre-fight plan is filled with the default.
    expect(skipped.plans[1]).toBe('distance');

    // Skipping again records nothing new.
    expect(skipToEnd(skipped, events, 'pressure')).toEqual(skipped);
    // Nothing else is touched, and the input is not mutated.
    expect(skipped.tactics).toEqual(bout.tactics);
    expect(skipped.cutWork).toEqual(bout.cutWork);
    expect(bout.autoPrompts).toEqual([p1]);
  });

  it('skipToEnd leaves a reload at the end of the bout, with no corner to re-ask', () => {
    const skipped = skipToEnd(fresh(), events, 'distance');
    expect(resumeBeat(beats, skipped, events)).toBe(beats.length);
  });

  it('skipToEnd keeps a plan the player already chose', () => {
    const chosen = skipToEnd({ ...fresh(), plans: { 1: 'counter', 3: 'pressure' } }, events, 'distance');
    expect(chosen.plans).toEqual({ 1: 'counter', 3: 'pressure' });
  });
});
