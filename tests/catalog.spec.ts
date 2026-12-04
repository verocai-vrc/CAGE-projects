import { describe, expect, it } from 'vitest';
import { actions, gamePlans, archetypes } from '../src/content';
import type { PromptSituation } from '../src/engine/types';

const SITUATIONS: PromptSituation[] = [
  'feetOffence', 'feetDefence', 'takedownTheirs', 'takedownYours', 'groundTop',
  'groundBottom', 'subTheirs', 'subYours', 'hurtYou', 'hurtThem',
];

describe('action catalogue', () => {
  it('gives every situation 2-3 actions', () => {
    for (const s of SITUATIONS) {
      const n = actions.filter((a) => a.situation === s).length;
      expect(n, s).toBeGreaterThanOrEqual(2);
      expect(n, s).toBeLessThanOrEqual(3);
    }
  });
  it('has unique action ids', () => {
    const ids = actions.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('uses gesture none only on abandon actions', () => {
    for (const a of actions) {
      if (a.gesture === 'none') expect(a.immediate, a.id).toBe('abandon');
    }
  });
  it('has positive ticks everywhere', () => {
    for (const a of actions) {
      expect(a.onSuccess.ticks, a.id).toBeGreaterThan(0);
      expect(a.onFail.ticks, a.id).toBeGreaterThan(0);
    }
  });
  it('restricts strikeOnSuccess and standOnSuccess to their immediates', () => {
    for (const a of actions) {
      if (a.strikeOnSuccess) expect(a.immediate, a.id).toBe('defendTakedown');
      if (a.standOnSuccess) expect(a.immediate, a.id).toBe('defendSub');
    }
  });
  it('gives no hurt action an immediate', () => {
    // fight.ts discards runPrompt's result for hurt prompts (rule 4: a hurt
    // call can never end the fight), so an immediate there would be silently
    // dropped.
    const hurt = actions.filter((a) => a.situation === 'hurtYou' || a.situation === 'hurtThem');
    expect(hurt.length).toBeGreaterThan(0);
    for (const a of hurt) expect(a.immediate, a.id).toBeUndefined();
  });
});

describe('game plans', () => {
  it('names, for every situation, an action of that situation', () => {
    for (const p of gamePlans) {
      for (const s of SITUATIONS) {
        const a = actions.find((x) => x.id === p.defaults[s]);
        expect(a, `${p.id}/${s}`).toBeDefined();
        expect(a!.situation, `${p.id}/${s}`).toBe(s);
      }
    }
  });
  it('places each archetype in exactly one plan', () => {
    for (const arch of archetypes) {
      const n = gamePlans.filter((p) => p.fitsArchetypes.includes(arch.id)).length;
      expect(n, arch.id).toBe(1);
    }
  });
  it('has the four plans with non-empty tactics', () => {
    expect(gamePlans.map((p) => p.id).sort()).toEqual(['counter', 'distance', 'groundEarly', 'pressure']);
    for (const p of gamePlans) expect(p.tactics.length).toBeGreaterThan(0);
  });
});
