import { describe, expect, it } from 'vitest';
import { resolveCampWeek, type CampBalance } from '../src/career/camp';
import type { Fighter } from '../src/engine/types';

const testBalance: CampBalance = {
  weeklyEnergyBudget: 10,
  trainingGainPerEnergy: 0.4,
  restRegenPerEnergy: 1.5,
  defaultTrainingPartnerQuality: 0.75,
  specialtyMultiplier: 1.35,
  offSpecialtyMultiplier: 0.85,
  gymDuesBase: 90,
};

function makeFighter(overrides: Partial<Fighter> = {}): Fighter {
  return {
    id: 'f1',
    name: 'Test Fighter',
    nickname: null,
    nationality: 'fixture',
    face: '000000000',
    weightClass: 'lightweight',
    stance: 'orthodox',
    attributes: {
      power: 50,
      technique: 50,
      speed: 50,
      wrestling: 50,
      groundControl: 50,
      chin: 50,
      cardio: 50,
      fightIQ: 50,
    },
    archetype: 'allrounder',
    weakness: null,
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [],
    condition: { health: 70, injuries: [] },
    ...overrides,
  };
}

describe('resolveCampWeek', () => {
  it('training allocation raises attributes, gated by training-partner quality', () => {
    const fighter = makeFighter();
    const full = resolveCampWeek(
      fighter,
      { training: 10, weightManagement: 0, rest: 0 },
      testBalance,
      { trainingPartnerQuality: 1 },
    );
    const half = resolveCampWeek(
      fighter,
      { training: 10, weightManagement: 0, rest: 0 },
      testBalance,
      { trainingPartnerQuality: 0.5 },
    );

    expect(full.fighter.attributes.power).toBeGreaterThan(fighter.attributes.power);
    expect(half.fighter.attributes.power).toBeGreaterThan(fighter.attributes.power);
    expect(half.fighter.attributes.power).toBeLessThan(full.fighter.attributes.power);
  });

  it('a zero training-partner quality produces no attribute gains', () => {
    const fighter = makeFighter();
    const result = resolveCampWeek(
      fighter,
      { training: 10, weightManagement: 0, rest: 0 },
      testBalance,
      { trainingPartnerQuality: 0 },
    );
    expect(result.fighter.attributes).toEqual(fighter.attributes);
  });

  it('rest allocation regenerates condition.health, capped at 100', () => {
    const fighter = makeFighter({ condition: { health: 70, injuries: [] } });
    const result = resolveCampWeek(fighter, { training: 0, weightManagement: 0, rest: 10 }, testBalance);
    expect(result.fighter.condition.health).toBeGreaterThan(70);
    expect(result.fighter.condition.health).toBeLessThanOrEqual(100);

    const alreadyFull = makeFighter({ condition: { health: 100, injuries: [] } });
    const capped = resolveCampWeek(alreadyFull, { training: 0, weightManagement: 0, rest: 10 }, testBalance);
    expect(capped.fighter.condition.health).toBe(100);
  });

  it('never spends more energy than the weekly budget, even if over-allocated', () => {
    const fighter = makeFighter();
    const result = resolveCampWeek(
      fighter,
      { training: 20, weightManagement: 20, rest: 20 },
      testBalance,
    );
    const totalSpent = result.energySpent.training + result.energySpent.weightManagement + result.energySpent.rest;
    expect(totalSpent).toBeLessThanOrEqual(testBalance.weeklyEnergyBudget + 1e-9);
    expect(result.energyRemaining).toBeGreaterThanOrEqual(0);
  });

  it('energy remaining is never negative, including for under-allocated weeks', () => {
    const fighter = makeFighter();
    const under = resolveCampWeek(fighter, { training: 2, weightManagement: 1, rest: 1 }, testBalance);
    expect(under.energyRemaining).toBe(6);
    expect(under.energyRemaining).toBeGreaterThanOrEqual(0);

    const zero = resolveCampWeek(fighter, { training: 0, weightManagement: 0, rest: 0 }, testBalance);
    expect(zero.energyRemaining).toBe(testBalance.weeklyEnergyBudget);
  });

  it('rejects negative allocations rather than letting them inflate energy remaining', () => {
    const fighter = makeFighter();
    const result = resolveCampWeek(
      fighter,
      { training: -5, weightManagement: 0, rest: 0 },
      testBalance,
    );
    expect(result.energySpent.training).toBe(0);
    expect(result.energyRemaining).toBe(testBalance.weeklyEnergyBudget);
  });

  it('always resolves to a new, schema-valid fighter state (attributes in range, same id/identity fields)', () => {
    const fighter = makeFighter();
    const result = resolveCampWeek(
      fighter,
      { training: 10, weightManagement: 10, rest: 10 },
      testBalance,
    );
    expect(result.fighter.id).toBe(fighter.id);
    expect(result.fighter.name).toBe(fighter.name);
    for (const value of Object.values(result.fighter.attributes)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
    expect(result.fighter.condition.health).toBeGreaterThanOrEqual(0);
    expect(result.fighter.condition.health).toBeLessThanOrEqual(100);
    // original fighter object is untouched (pure function, no mutation)
    expect(fighter.attributes.power).toBe(50);
  });

  it('a zero focusMultiplier produces no rest regen (Loop 4.1: neglected partner bar)', () => {
    const fighter = makeFighter({ condition: { health: 70, injuries: [] } });
    const result = resolveCampWeek(
      fighter,
      { training: 0, weightManagement: 0, rest: 10 },
      testBalance,
      { trainingPartnerQuality: 1, focusMultiplier: 0 },
    );
    expect(result.fighter.condition.health).toBe(70);
  });

  it('the life allocation pillar competes for the same weekly budget as the others', () => {
    const fighter = makeFighter();
    const result = resolveCampWeek(
      fighter,
      { training: 20, weightManagement: 0, rest: 0, life: 20 },
      testBalance,
    );
    const totalSpent =
      result.energySpent.training + result.energySpent.weightManagement + result.energySpent.rest + result.energySpent.life;
    expect(totalSpent).toBeLessThanOrEqual(testBalance.weeklyEnergyBudget + 1e-9);
    expect(result.energySpent.life).toBeGreaterThan(0);
  });

  it('omitting life defaults it to 0 (backward compatible with pre-Loop-4.1 call sites)', () => {
    const fighter = makeFighter();
    const result = resolveCampWeek(fighter, { training: 5, weightManagement: 0, rest: 0 }, testBalance);
    expect(result.energySpent.life).toBe(0);
  });
});

// --- Loop 8.6: injuries heal ------------------------------------------------
//
// The break this closes is a field that was written once and read by nothing:
// `Injury.weeksRemaining` has existed since M4 and was decremented NOWHERE in
// the codebase. Loop 8.5 was the first code to read it, gated the offer slate
// on it, and found the gate was a dead end — the empty state told the player to
// rest in camp, and camp did nothing to an injury.
//
// So the assertion that matters is not "the number goes down" (a test of one
// subtraction) but that a career which does what the game tells it to actually
// gets back to fighting. That is the property the old build could not satisfy
// at any number of camp weeks.
describe('injuries heal a week at a time (Loop 8.6)', () => {
  const injured = (weeks: number[]): Fighter =>
    makeFighter({
      condition: {
        health: 60,
        injuries: weeks.map((weeksRemaining, i) => ({
          id: `inj-${i}`,
          bodyPart: 'hand',
          severity: 40,
          weeksRemaining,
        })),
      },
    });

  it('takes one week off every carried injury', () => {
    const out = resolveCampWeek(injured([6, 3]), { training: 10, weightManagement: 0, rest: 0, life: 0 }, testBalance);
    expect(out.fighter.condition.injuries.map((i) => i.weeksRemaining)).toEqual([5, 2]);
  });

  it('drops an injury that has run out rather than keeping it at zero', () => {
    // `condition.injuries` is read as "what is currently wrong" by the offer
    // slate and by ui/portrait/wear.ts. A healed injury left in the list at zero
    // would keep a fighter unbookable and keep the nose-break layer on the face.
    const out = resolveCampWeek(injured([1, 4]), { training: 10, weightManagement: 0, rest: 0, life: 0 }, testBalance);
    expect(out.fighter.condition.injuries).toHaveLength(1);
    expect(out.fighter.condition.injuries[0].weeksRemaining).toBe(3);
  });

  it('heals on time whatever the energy is spent on', () => {
    // Flat, not scaled by rest. Rest buys HEALTH back; time is what closes a
    // broken hand. If the two were the same resource a player could train
    // through an injury by refusing to spend energy on it.
    const allTraining = resolveCampWeek(injured([4]), { training: 10, weightManagement: 0, rest: 0, life: 0 }, testBalance);
    const allRest = resolveCampWeek(injured([4]), { training: 0, weightManagement: 0, rest: 10, life: 0 }, testBalance);
    expect(allTraining.fighter.condition.injuries[0].weeksRemaining).toBe(3);
    expect(allRest.fighter.condition.injuries[0].weeksRemaining).toBe(3);
    // And rest still does the thing rest does.
    expect(allRest.fighter.condition.health).toBeGreaterThan(allTraining.fighter.condition.health);
  });

  it('gets a fighter back to bookable in a finite number of weeks', () => {
    // THE PROPERTY, and the one that was false before this loop at ANY number
    // of weeks: the empty state on `#/offers` says "rest in camp", and this is
    // the assertion that the advice terminates.
    let fighter = injured([8]);
    let weeks = 0;
    while (fighter.condition.injuries.length > 0 && weeks < 50) {
      fighter = resolveCampWeek(fighter, { training: 5, weightManagement: 0, rest: 5, life: 0 }, testBalance).fighter;
      weeks++;
    }
    expect(fighter.condition.injuries).toHaveLength(0);
    expect(weeks).toBe(8);
  });

  it('leaves a healthy fighter’s injury list alone', () => {
    const out = resolveCampWeek(makeFighter(), { training: 10, weightManagement: 0, rest: 0, life: 0 }, testBalance);
    expect(out.fighter.condition.injuries).toEqual([]);
  });
});
