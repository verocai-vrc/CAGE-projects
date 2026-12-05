// Loop 9.13 — plan options from the scouting report (DESIGN.md §16.5).
//
// The reason a plan is recommended comes from `tendenciesFor`, so at low fight
// IQ it can be a false tendency. That is the honesty rule, not a bug.

import { describe, expect, it } from 'vitest';
import { defaultPlanFor, mulberry32 } from '../src/engine';
import type { Attributes, Fighter } from '../src/engine/types';
import { descriptorsFor } from '../src/career/identity';
import { planOptions } from '../src/career/plans';

const BASE: Attributes = {
  power: 50, technique: 50, speed: 50, wrestling: 50,
  groundControl: 50, chin: 50, cardio: 50, fightIQ: 50,
};

function fighter(archetype: Fighter['archetype'], attributes: Attributes, fightIQ = 50): Fighter {
  return {
    id: 'f',
    name: 'Test Fighter',
    nickname: null,
    nationality: 'usa',
    face: '000000000',
    weightClass: 'lightweight',
    stance: 'orthodox',
    attributes: { ...attributes, fightIQ },
    archetype,
    weakness: null,
    record: { wins: 5, losses: 2, draws: 0, noContests: 0 },
    traits: [],
    condition: { health: 100, injuries: [] },
  };
}

// An opponent satisfying several descriptors so the shown tendencies vary by seed.
const OPPONENT_ATTRS: Attributes = {
  ...BASE, power: 80, technique: 70, speed: 65, wrestling: 72,
  groundControl: 78, cardio: 74, chin: 80,
};
const ARCHETYPES: Fighter['archetype'][] = ['striker', 'wrestler', 'allrounder'];

describe('planOptions', () => {
  it('lists all four plans in plans.json order', () => {
    const opts = planOptions(fighter('striker', BASE), fighter('wrestler', OPPONENT_ATTRS), mulberry32(1));
    expect(opts.map((o) => o.plan.id)).toEqual(['groundEarly', 'distance', 'pressure', 'counter']);
  });

  it('always recommends the own default with a null reason, and never more than two', () => {
    for (const arch of ARCHETYPES) {
      for (let seed = 0; seed < 60; seed++) {
        for (const iq of [30, 55, 80]) {
          const player = fighter(arch, BASE, iq);
          const opts = planOptions(player, fighter('wrestler', OPPONENT_ATTRS), mulberry32(seed));
          const own = opts.find((o) => o.plan.id === defaultPlanFor(arch))!;
          expect(own.recommended).toBe(true);
          expect(own.reason).toBeNull();
          const rec = opts.filter((o) => o.recommended);
          expect(rec.length).toBeLessThanOrEqual(2);
          for (const o of opts) expect(o.recommended || o.reason === null).toBe(true);
        }
      }
    }
  });

  it('at fight IQ 70+ the reason is always a true tendency', () => {
    let withReason = 0;
    for (const arch of ARCHETYPES) {
      for (let seed = 0; seed < 80; seed++) {
        const opp = fighter('wrestler', OPPONENT_ATTRS);
        const opts = planOptions(fighter(arch, BASE, 75), opp, mulberry32(seed));
        const reason = opts.find((o) => o.reason !== null)?.reason;
        if (!reason) continue;
        withReason++;
        expect(descriptorsFor(opp.attributes).map((d) => d.id)).toContain(reason);
      }
    }
    expect(withReason).toBeGreaterThan(0);
  });

  it('under 45 IQ some seed steers the player with a false reason', () => {
    const opp = fighter('wrestler', OPPONENT_ATTRS);
    const trueIds = descriptorsFor(opp.attributes).map((d) => d.id);
    let found: number | null = null;
    for (let seed = 0; seed < 500 && found === null; seed++) {
      const reason = planOptions(fighter('allrounder', BASE, 30), opp, mulberry32(seed))
        .find((o) => o.reason !== null)?.reason;
      if (reason && !trueIds.includes(reason)) found = seed;
    }
    expect(found).not.toBeNull();
  });

  it('is deterministic for a given rng seed', () => {
    const player = fighter('striker', BASE, 30);
    const opp = fighter('wrestler', OPPONENT_ATTRS);
    expect(planOptions(player, opp, mulberry32(9))).toEqual(planOptions(player, opp, mulberry32(9)));
  });
});
