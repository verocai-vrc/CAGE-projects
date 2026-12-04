// Loop 9.8 — cuts and the corner's new inputs.
//
// A landed strike heavy enough (damage >= cutMinDamage) draws for a cut; a cut
// fighter defends worse; between rounds the corner may work the cut, lowering
// it by one at the price of that round's instructions. Plus one carried fix:
// the weaknesses §16.5 names apply inside prompt exchanges too.

import { describe, expect, it } from 'vitest';
import { simulateFight } from '../src/engine/fight';
import { planById, resolveExchange } from '../src/engine/prompts';
import { mulberry32 } from '../src/engine/rng';
import { computePillars } from '../src/engine/round';
import type {
  Fighter,
  FightEvent,
  FightOptions,
  FightResult,
  PromptInputs,
  PromptSituation,
  TacticId,
  Tactics,
  WeaknessId,
} from '../src/engine/types';
import { archetypes, balance } from '../src/content';
import { extractBeats } from '../src/narration/beats';
import { REACHABLE_EVENT_VARIANTS, eventVariant } from '../src/narration/manifest';

type CutEvent = Extract<FightEvent, { t: 'cut' }>;
type CutWorkEvent = Extract<FightEvent, { t: 'cutWork' }>;

function fighter(id: string, archetypeId: string, power?: number, weakness: WeaknessId | null = null): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`missing archetype fixture: ${archetypeId}`);
  return {
    id, name: id, nickname: null, nationality: 'testland', face: '000000000',
    weightClass: 'lightweight', stance: 'orthodox',
    attributes: { ...archetype.attributes, ...(power === undefined ? {} : { power }) },
    archetype: archetype.id, weakness,
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [], condition: { health: 100, injuries: [] },
  };
}

const HEADHUNT: Record<number, TacticId> = { 1: 'headhunt', 2: 'headhunt', 3: 'headhunt', 4: 'headhunt', 5: 'headhunt' };

/** Two heavy hitters headhunting every round: landed strikes regularly reach cutMinDamage. */
function heavy(seed: number, options: FightOptions = {}, tactics?: Tactics): FightResult {
  return simulateFight(
    fighter('a', 'striker', 95),
    fighter('b', 'striker', 95),
    tactics ?? { a: { cutQuality: 'clean', rounds: { ...HEADHUNT } }, b: { cutQuality: 'clean', rounds: { ...HEADHUNT } } },
    mulberry32(seed),
    { tier: 'title', ...options },
  );
}

const SEEDS = 400;
const sample = Array.from({ length: SEEDS }, (_, seed) => heavy(seed));
const cutEvents = (result: FightResult) => result.events.filter((event): event is CutEvent => event.t === 'cut');
const workEvents = (result: FightResult) =>
  result.events.filter((event): event is CutWorkEvent => event.t === 'cutWork');

/** Side `who`'s cut level just before event `index`, replayed from the log. */
function levelBefore(result: FightResult, who: string, index: number): number {
  let level = 0;
  for (const event of result.events.slice(0, index)) {
    if ((event.t === 'cut' || event.t === 'cutWork') && event.who === who) level = event.level;
  }
  return level;
}

/** The first event index of `round` (or the log's length). */
function roundStart(result: FightResult, round: number): number {
  const index = result.events.findIndex((event) => event.round >= round);
  return index === -1 ? result.events.length : index;
}

/** A seed whose bout reaches round 2 with side a cut at least `level`. */
function seedWithCutAtRound2(level: number): number {
  for (let seed = 0; seed < 5000; seed++) {
    const result = heavy(seed, { cutWork: { 2: false } });
    const start = roundStart(result, 2);
    if (result.endRound >= 2 && start < result.events.length && levelBefore(result, 'a', start) >= level) return seed;
  }
  throw new Error(`no seed reaches round 2 with a cut at level ${level}`);
}

describe('cuts (Loop 9.8)', () => {
  it('the heavy sample actually contains cuts, at about cutChance per qualifying strike', () => {
    // Every landed strike of a power-95 headhunter clears cutMinDamage, so
    // each one draws for a cut. Draws at the cap (level 3) cannot cut, which
    // only pulls the ratio down a little.
    let cuts = 0;
    let qualifying = 0;
    for (const result of sample) {
      cuts += cutEvents(result).length;
      qualifying += result.events.filter((event) => event.t === 'strike' && event.damage >= balance.cutMinDamage).length;
    }
    expect(cuts).toBeGreaterThan(100);
    expect(cuts / qualifying).toBeGreaterThan(balance.cutChance * 0.6);
    expect(cuts / qualifying).toBeLessThan(balance.cutChance * 1.4);
  });

  it('a cut follows a landed strike of damage >= cutMinDamage by the other fighter', () => {
    for (const result of sample) {
      result.events.forEach((event, i) => {
        if (event.t !== 'cut') return;
        const strike = result.events[i - 1];
        expect(strike.t).toBe('strike');
        if (strike.t !== 'strike') return;
        expect(strike.landed).toBe(true);
        expect(strike.damage).toBeGreaterThanOrEqual(balance.cutMinDamage);
        expect(strike.by).not.toBe(event.who);
        expect(event.round).toBe(strike.round);
      });
    }
  });

  it('light hitters, whose strikes never reach cutMinDamage, are never cut', () => {
    // Power 30 lands 0.84 a strike, 1.09 at the biggest power window (swarm,
    // 1.3) — under cutMinDamage. The bound is checked, not assumed.
    let strikes = 0;
    for (let seed = 0; seed < 200; seed++) {
      const result = simulateFight(fighter('a', 'wrestler', 30), fighter('b', 'allrounder', 30), {}, mulberry32(seed));
      const damages = result.events.flatMap((event) => (event.t === 'strike' ? [event.damage] : []));
      strikes += damages.length;
      expect(Math.max(0, ...damages)).toBeLessThan(balance.cutMinDamage);
      expect(cutEvents(result)).toEqual([]);
    }
    expect(strikes).toBeGreaterThan(1000);
  });

  it('the threshold is live for stock fighters: a stock striker lands strikes on both sides of cutMinDamage', () => {
    // Stock power 48 x baseStrikeDamage clears the threshold; a wrestler's 38
    // does not without a power window. If a retune moves cutMinDamage out of
    // the stock range, cuts go back to never happening (the Loop 9.8 finding).
    const damages = Array.from({ length: 50 }, (_, seed) =>
      simulateFight(fighter('a', 'striker'), fighter('b', 'wrestler'), {}, mulberry32(seed)),
    ).flatMap((result) => result.events.flatMap((event) => (event.t === 'strike' ? [event.damage] : [])));
    expect(damages.some((damage) => damage >= balance.cutMinDamage)).toBe(true);
    expect(damages.some((damage) => damage < balance.cutMinDamage)).toBe(true);
  });

  it('a stock 3-round main event between stock archetypes averages 0.3-1.0 cuts in total', () => {
    // Loop 9.9 (controller ruling): every ordered pairing of the stock
    // archetypes, no corner calls, a fixed seeded sample.
    const ids = archetypes.map((entry) => entry.id);
    let bouts = 0;
    let cuts = 0;
    for (const idA of ids) {
      for (const idB of ids) {
        for (let seed = 0; seed < 300; seed++) {
          const result = simulateFight(fighter('a', idA), fighter('b', idB), {}, mulberry32(70_000 + seed), { tier: 'main' });
          cuts += cutEvents(result).length;
          bouts++;
        }
      }
    }
    const perBout = cuts / bouts;
    expect(perBout).toBeGreaterThanOrEqual(0.3);
    expect(perBout).toBeLessThanOrEqual(1.0);
  });

  it('each cut raises the level by exactly one and it never exceeds 3', () => {
    for (const result of sample) {
      result.events.forEach((event, i) => {
        if (event.t !== 'cut') return;
        expect(event.level).toBe(levelBefore(result, event.who, i) + 1);
        expect(event.level).toBeLessThanOrEqual(3);
      });
    }
    // The cap is actually exercised somewhere.
    expect(sample.some((result) => cutEvents(result).some((event) => event.level === 3))).toBe(true);
  });

  it('the prompt event carries side a\'s cut level', () => {
    let cutPrompts = 0;
    for (const result of sample) {
      result.events.forEach((event, i) => {
        if (event.t !== 'prompt') return;
        expect(event.self.cut).toBe(levelBefore(result, 'a', i));
        if (event.self.cut > 0) cutPrompts++;
      });
    }
    expect(cutPrompts).toBeGreaterThan(0);
  });
});

describe('corner cut work (Loop 9.8)', () => {
  it('working a cut lowers it by one and emits cutWork at the start of the round', () => {
    const seed = seedWithCutAtRound2(1);
    const result = heavy(seed, { cutWork: { 2: true } });
    const start = roundStart(result, 2);
    const before = levelBefore(result, 'a', start);
    const work = workEvents(result).find((event) => event.who === 'a' && event.round === 2);
    expect(work).toBeDefined();
    expect(work?.level).toBe(before - 1);
    // Before any strike of round 2.
    const workIndex = result.events.indexOf(work as FightEvent);
    expect(result.events.slice(start, workIndex).some((event) => event.t === 'strike')).toBe(false);
  });

  it('every cutWork lowers the level by exactly one, and never fires on an uncut fighter', () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const result = heavy(seed, { cutWork: { 2: true, 3: true, 4: true, 5: true } });
      result.events.forEach((event, i) => {
        if (event.t !== 'cutWork') return;
        const before = levelBefore(result, event.who, i);
        expect(before).toBeGreaterThan(0);
        expect(event.level).toBe(before - 1);
        expect(event.round).toBeGreaterThan(1);
      });
    }
  });

  it('the automatic rule works a cut at level >= cutWorkAutoLevel, for both sides', () => {
    expect(balance.cutWorkAutoLevel).toBe(2);
    let autoWorked = 0;
    for (const result of sample) {
      for (const who of ['a', 'b']) {
        for (let round = 2; round <= result.endRound; round++) {
          const start = roundStart(result, round);
          if (start >= result.events.length) continue;
          const level = levelBefore(result, who, start);
          const worked = workEvents(result).some((event) => event.who === who && event.round === round);
          expect(worked, `${who} round ${round} at level ${level}`).toBe(level >= balance.cutWorkAutoLevel);
          if (worked) autoWorked++;
        }
      }
    }
    expect(autoWorked).toBeGreaterThan(0);
  });

  it('a recorded false keeps side a from working even a level-2 cut', () => {
    const seed = seedWithCutAtRound2(2);
    const result = heavy(seed, { cutWork: { 2: false } });
    expect(workEvents(result).some((event) => event.who === 'a' && event.round === 2)).toBe(false);
    // And with nothing recorded, the automatic rule works it.
    const auto = heavy(seed);
    expect(workEvents(auto).some((event) => event.who === 'a' && event.round === 2)).toBe(true);
  });

  it('recorded cut work forgoes that round\'s tactic call: side a keeps the previous round\'s tactic', () => {
    const seed = seedWithCutAtRound2(1);
    const withCall: Tactics = {
      a: { cutQuality: 'clean', rounds: { 1: 'headhunt', 2: 'protectLead' } },
      b: { cutQuality: 'clean', rounds: { ...HEADHUNT } },
    };
    const kept: Tactics = {
      a: { cutQuality: 'clean', rounds: { 1: 'headhunt', 2: 'headhunt' } },
      b: { cutQuality: 'clean', rounds: { ...HEADHUNT } },
    };
    const worked = heavy(seed, { cutWork: { 2: true } }, withCall);
    expect(worked.events).toEqual(heavy(seed, { cutWork: { 2: true } }, kept).events);
    // Side a's call is not announced; side b's still is.
    const calls = worked.events.filter((event) => event.t === 'cornerCall' && event.round === 2);
    expect(calls).toEqual([{ t: 'cornerCall', round: 2, tacticId: 'headhunt' }]);
    // Without the cut work, the call does take effect (beyond its own announcement).
    const noCalls = (result: FightResult) => result.events.filter((event) => event.t !== 'cornerCall');
    expect(noCalls(heavy(seed, { cutWork: { 2: false } }, withCall))).not.toEqual(
      noCalls(heavy(seed, { cutWork: { 2: false } }, kept)),
    );
  });

  it('the corner beat reports workCut', () => {
    const seed = seedWithCutAtRound2(1);
    const worked = extractBeats(heavy(seed, { cutWork: { 2: true } }));
    const corner = worked.find((beat) => beat.kind === 'corner' && beat.round === 2);
    expect(corner?.facts.workCut).toBe(true);
    const notWorked = extractBeats(heavy(seed, { cutWork: { 2: false } }));
    expect(notWorked.find((beat) => beat.kind === 'corner' && beat.round === 2)?.facts.workCut).toBe(false);
  });

  it('cut beats name the cut fighter and level', () => {
    // Optional beats compete for the round's budget, so look across the sample.
    const beats = sample.flatMap((result) => extractBeats(result).filter((beat) => beat.kind === 'cut'));
    expect(beats.length).toBeGreaterThan(0);
    for (const beat of beats) {
      expect(['a', 'b']).toContain(beat.facts.side);
      expect(beat.facts.level).toBeGreaterThanOrEqual(1);
      expect(beat.salience).toBe(40);
    }
  });
});

describe('determinism with cuts (Loop 9.8)', () => {
  it('same seed and inputs give identical results', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(heavy(seed, { cutWork: { 2: true } })).toEqual(heavy(seed, { cutWork: { 2: true } }));
    }
  });

  it('a cut-work input for round r changes nothing before round r', () => {
    for (let seed = 0; seed < 100; seed++) {
      const base = heavy(seed, { cutWork: { 3: false } });
      const worked = heavy(seed, { cutWork: { 3: true } });
      const start = roundStart(base, 3);
      expect(worked.events.slice(0, start)).toEqual(base.events.slice(0, start));
    }
  });
});

describe('the reachability manifest (Loop 9.8)', () => {
  it('lists cut and cutWork, and classifies both events', () => {
    expect(REACHABLE_EVENT_VARIANTS).toContain('cut');
    expect(REACHABLE_EVENT_VARIANTS).toContain('cutWork');
    expect(eventVariant({ t: 'cut', round: 1, who: 'a', level: 1 })).toBe('cut');
    expect(eventVariant({ t: 'cutWork', round: 2, who: 'a', level: 0 })).toBe('cutWork');
  });
});

// --- Carried: weaknesses inside prompt exchanges (§16.5) ---------------------

describe('weaknesses apply inside prompt exchanges', () => {
  const plan = planById('distance');
  const pillars = computePillars(archetypes[2].attributes);
  const side = (weakness: WeaknessId | null) => ({ pillars, stamina: 100, fighter: { weakness } });

  /** Side a's successes over many seeds, with the given weaknesses on each side. */
  function successes(
    situation: PromptSituation,
    weakA: WeaknessId | null,
    weakB: WeaknessId | null,
    action?: string,
  ): number {
    const inputs: PromptInputs = action ? { 0: { action, performance: 0 } } : {};
    let wins = 0;
    for (let seed = 0; seed < 2000; seed++) {
      const exchange = resolveExchange(situation, 0, plan, plan, side(weakA), side(weakB), inputs, undefined, mulberry32(seed));
      if (exchange.success) wins++;
    }
    return wins;
  }

  const cases: { situation: PromptSituation; action?: string; id: WeaknessId; defender: 'a' | 'b' }[] = [
    { situation: 'takedownTheirs', id: 'takedown-defense', defender: 'a' },
    { situation: 'takedownYours', id: 'takedown-defense', defender: 'b' },
    { situation: 'feetOffence', action: 'pressure', id: 'striking-defense', defender: 'b' },
    // Shooting from the feet is a takedown exchange: b defends a takedown.
    { situation: 'feetOffence', action: 'shoot', id: 'takedown-defense', defender: 'b' },
    { situation: 'feetDefence', id: 'striking-defense', defender: 'a' },
  ];

  for (const { situation, action, id, defender } of cases) {
    it(`${situation}${action ? `/${action}` : ''}: ${id} on the defending side ${defender} tilts the exchange against it`, () => {
      const count = (weakA: WeaknessId | null, weakB: WeaknessId | null) => successes(situation, weakA, weakB, action);
      const none = count(null, null);
      const weak = defender === 'a' ? count(id, null) : count(null, id);
      if (defender === 'a') expect(weak).toBeLessThan(none);
      else expect(weak).toBeGreaterThan(none);
      // Isolation: the same weakness on the attacking side changes nothing, and
      // so does the other id on the defender.
      const onAttacker = defender === 'a' ? count(null, id) : count(id, null);
      expect(onAttacker).toBe(none);
      const otherId: WeaknessId = id === 'takedown-defense' ? 'striking-defense' : 'takedown-defense';
      const wrongId = defender === 'a' ? count(otherId, null) : count(null, otherId);
      expect(wrongId).toBe(none);
    });
  }

  it('in a real bout, takedown-defense lowers side a\'s success defending prompted takedowns', () => {
    const rate = (weakness: WeaknessId | null) => {
      let tries = 0;
      let wins = 0;
      for (let seed = 0; seed < 600; seed++) {
        const result = simulateFight(
          fighter('a', 'allrounder', undefined, weakness),
          fighter('b', 'wrestler'),
          {},
          mulberry32(seed),
        );
        for (const event of result.events) {
          if (event.t !== 'prompt' || event.situation !== 'takedownTheirs') continue;
          tries++;
          if (event.outcome === 'success') wins++;
        }
      }
      expect(tries).toBeGreaterThan(200);
      return wins / tries;
    };
    expect(rate('takedown-defense')).toBeLessThan(rate(null));
  });
});
