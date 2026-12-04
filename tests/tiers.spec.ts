import { describe, expect, it } from 'vitest';
import { simulateFight, mulberry32 } from '../src/engine';
import { roundsFor, promptBudget, tierFor, type FightTier } from '../src/engine/tier';
import type { Fighter } from '../src/engine/types';
import { archetypes } from '../src/content';
import { slateFor } from '../src/career/offers';

function fighterFromArchetype(id: string, archetypeId: string): Fighter {
  const arch = archetypes.find((a) => a.id === archetypeId)!;
  return {
    id, name: id, nickname: '', weightClass: 'lightweight',
    attributes: { ...arch.attributes }, archetype: arch.id, weaknesses: [], traits: [],
    record: { wins: 0, losses: 0, draws: 0 }, face: '', injuries: [],
  } as unknown as Fighter;
}

describe('tier model', () => {
  it('rounds and prompt budgets come from balance', () => {
    expect(roundsFor('prelim')).toBe(3);
    expect(roundsFor('main')).toBe(3);
    expect(roundsFor('title')).toBe(5);
    expect(promptBudget('main', 3)).toBe(3);
    expect(promptBudget('prelim', 4)).toBe(0);
  });

  it('tierFor promotes top-ranked opponents and hyped players, never to title', () => {
    expect(tierFor(6, 0)).toBe('main');
    expect(tierFor(7, 59)).toBe('prelim');
    expect(tierFor(null, 60)).toBe('main');
    expect(tierFor(null, 59)).toBe('prelim');
    expect(tierFor(1, 100)).toBe('main');
  });
});

describe('the engine fights the tier it is given', () => {
  const a = fighterFromArchetype('a', 'striker');
  const b = fighterFromArchetype('b', 'wrestler');

  function decisionFightFor(tier: FightTier) {
    for (let seed = 0; seed < 300; seed++) {
      const r = simulateFight(a, b, {}, mulberry32(seed), { tier });
      if (r.method !== 'KO' && r.method !== 'TKO' && r.method !== 'SUB') return r;
    }
    throw new Error('no decision found');
  }

  it('a title-tier decision goes five rounds, scored five times', () => {
    const r = decisionFightFor('title');
    expect(r.endRound).toBe(5);
    expect(r.scorecards[0].roundScores).toHaveLength(5);
  });

  it('defaults to main (three rounds)', () => {
    const r = decisionFightFor('main');
    expect(r.endRound).toBe(3);
    const explicit = simulateFight(a, b, {}, mulberry32(4), { tier: 'main' });
    expect(simulateFight(a, b, {}, mulberry32(4))).toEqual(explicit);
  });
});

describe('offers carry their tier', () => {
  it('every slate offer has the tier tierFor gives it', () => {
    for (const [ranking, hype] of [[null, 0], [8, 70], [3, 10]] as const) {
      const input = {
        careerSeed: 'ABC23456789', boutIndex: 0, weightClass: 'lightweight' as const,
        playerRanking: ranking, hype, sponsorMultiplier: 1,
      };
      for (const o of slateFor(input)) expect(o.tier).toBe(tierFor(o.ranking, hype));
    }
  });
});
