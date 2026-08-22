// Loop 7.14 — §16.7's corner: what it says, what it pushes, and how honest it is.
//
// The coverage matrix (tests/coverage.spec.ts) proves the pool is deep enough
// and that every cell of the temperament x tactic grid is fillable. This file
// proves the three claims §16.7 actually makes about the corner:
//
//   1. Two coaches at IDENTICAL fight state give different advice and say it
//      differently. If they did not, temperament would be a label.
//   2. Whether the advice is right is a function of `acuity` and `fightIQ`, and
//      the rate moves with both.
//   3. The consequence chip is honest when the advice is sound and misleading
//      when it is not — on the recommended card, and nowhere else.
//
// Plus the one property that is not in §16.7 but is in §16.2 and §16.6: the
// prompt has to be identical every time it is built, because FightScreen
// re-simulates the entire bout on every corner call and every played moment,
// rebuilding the prompt each time.

import { describe, expect, it } from 'vitest';
import { loadNarration } from '../src/content/narration';
import {
  ADVICE_ACCURACY_CEILING,
  ADVICE_ACCURACY_FLOOR,
  CORNER_TACTICS,
  HONEST_CHIPS,
  MISLEADING_CHIPS,
  adviceAccuracy,
  coachInstruction,
  cornerAdvice,
  idealTactic,
  type CornerSituation,
} from '../src/narration/corner';
import type { CoachTemperament } from '../src/career/coach';
import type { TacticId } from '../src/engine/types';

const pool = await loadNarration();

const TEMPERAMENTS: CoachTemperament[] = ['calm', 'furious', 'analytical', 'gambler'];

function situation(overrides: Partial<CornerSituation> = {}): CornerSituation {
  return {
    round: 2,
    leader: 'even',
    ahead: false,
    behind: false,
    decisive: false,
    tired: false,
    hurt: false,
    opponentHurt: false,
    ...overrides,
  };
}

// --- 1. the two corners are two people --------------------------------------

describe('temperament is load-bearing (§16.7)', () => {
  it('a gambler and a calm coach differ in recommendation at identical state', () => {
    // Identical everything except temperament, at a state whose ideal is
    // `protectLead` (ahead, nothing else notable). Both corners are given the
    // same low acuity and the same low-IQ fighter, so both read the round wrong
    // — and what they reach for instead is the habit, not the noise.
    const ahead = situation({ leader: 'a', ahead: true });
    expect(idealTactic(ahead)).toBe('protectLead');

    const common = { pool, acuity: 25, fightIQ: 30, situation: ahead, boutSeed: 'seed-differ' };
    const calm = cornerAdvice({ ...common, temperament: 'calm' });
    const gambler = cornerAdvice({ ...common, temperament: 'gambler' });

    // The stream is a function of the seed and the round, so both drew the same
    // roll: any difference below is temperament and nothing else.
    expect(calm.sound).toBe(gambler.sound);
    expect(calm.sound).toBe(false);
    expect(gambler.recommended).toBe('headhunt');
    expect(calm.recommended).not.toBe('headhunt');
    expect(calm.recommended).not.toBe(gambler.recommended);
  });

  it('a gambler and a calm coach differ in wording on every tactic', () => {
    const state = situation({ leader: 'a', ahead: true });
    for (const tactic of CORNER_TACTICS) {
      const calm = coachInstruction(pool, 'calm', tactic, state, 0.5);
      const gambler = coachInstruction(pool, 'gambler', tactic, state, 0.5);
      expect(calm, `calm has no line for ${tactic}`).not.toBeNull();
      expect(gambler, `gambler has no line for ${tactic}`).not.toBeNull();
      expect(calm, `calm and gambler share a line on ${tactic}`).not.toBe(gambler);
    }
  });

  it('a situational line beats the base line when the situation holds', () => {
    // §16.7's flagship example: the furious corner when the other man is hurt.
    // Priority EXCLUDES (§16.6), so the base line cannot win this beat.
    const neutral = coachInstruction(pool, 'furious', 'pressPace', situation(), 0.5);
    const opponentHurt = coachInstruction(
      pool, 'furious', 'pressPace', situation({ opponentHurt: true }), 0.5,
    );
    expect(neutral).not.toBe(opponentHurt);
    expect(opponentHurt).toContain('He is done!');
  });

  it('every temperament has a line for every tactic in a neutral round', () => {
    for (const temperament of TEMPERAMENTS) {
      for (const tactic of CORNER_TACTICS) {
        expect(
          coachInstruction(pool, temperament, tactic, situation(), 0.5),
          `${temperament} x ${tactic}`,
        ).not.toBeNull();
      }
    }
  });
});

// --- 2. how often the corner is right ---------------------------------------

describe('advice accuracy tracks acuity and fightIQ (§16.7)', () => {
  it('is monotonic in both inputs and stays inside its clamps', () => {
    expect(adviceAccuracy(95, 90)).toBeGreaterThan(adviceAccuracy(25, 90));
    expect(adviceAccuracy(95, 90)).toBeGreaterThan(adviceAccuracy(95, 30));
    expect(adviceAccuracy(0, 0)).toBeGreaterThanOrEqual(ADVICE_ACCURACY_FLOOR);
    expect(adviceAccuracy(100, 100)).toBeLessThanOrEqual(ADVICE_ACCURACY_CEILING);
  });

  /** Measured soundness rate over many seeds at one (acuity, fightIQ) pair. */
  function soundRate(acuity: number, fightIQ: number, temperament: CoachTemperament): number {
    const trials = 600;
    let sound = 0;
    for (let n = 0; n < trials; n++) {
      const state = situation({
        round: (n % 2) + 2,
        leader: n % 3 === 0 ? 'a' : n % 3 === 1 ? 'b' : 'even',
        ahead: n % 3 === 0,
        behind: n % 3 === 1,
        decisive: n % 5 === 0,
        opponentHurt: n % 7 === 0,
      });
      const advice = cornerAdvice({
        pool, temperament, acuity, fightIQ, situation: state, boutSeed: `rate-${n}`,
      });
      if (advice.sound) sound++;
    }
    return sound / trials;
  }

  it('a poor corner and a low-IQ fighter are wrong far more often than a good pair', () => {
    // §16.7: "the recommendation matches the situation ... with a probability
    // derived from the coach's acuity and the fighter's fightIQ." Measured, not
    // asserted from the formula — the formula is one line and the thing worth
    // testing is that the wiring reaches it.
    const worst = soundRate(25, 30, 'calm');
    const best = soundRate(95, 90, 'calm');
    expect(worst, `worst pair was sound ${(worst * 100).toFixed(1)}% of the time`)
      .toBeGreaterThan(0.25);
    expect(worst).toBeLessThan(0.5);
    expect(best, `best pair was sound ${(best * 100).toFixed(1)}% of the time`)
      .toBeGreaterThan(0.75);
    expect(best - worst).toBeGreaterThan(0.3);
  });

  it('the rate does not depend on temperament', () => {
    // Temperament decides WHICH tactic a wrong corner reaches for, never how
    // often it is wrong. A furious coach is not a worse coach.
    const rates = TEMPERAMENTS.map((temperament) => soundRate(60, 60, temperament));
    expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(0.05);
  });

  it('every tactic is the right answer to some situation', () => {
    // A tactic the corner can never endorse is a button the game quietly
    // disowns. All five have to be reachable through idealTactic.
    const reachable = new Set<TacticId>();
    for (const opponentHurt of [true, false]) {
      for (const hurt of [true, false]) {
        for (const tired of [true, false]) {
          for (const decisive of [true, false]) {
            for (const lean of ['a', 'b', 'even'] as const) {
              reachable.add(idealTactic(situation({
                leader: lean, ahead: lean === 'a', behind: lean === 'b',
                decisive, tired, hurt, opponentHurt,
              })));
            }
          }
        }
      }
    }
    expect([...reachable].sort()).toEqual([...CORNER_TACTICS].sort());
  });
});

// --- 3. the chips ------------------------------------------------------------

describe('consequence chips are honest, except where §16.7 says they are not', () => {
  /** Every prompt across a spread of coaches, fighters, seeds and situations. */
  function* prompts() {
    for (const temperament of TEMPERAMENTS) {
      for (const acuity of [25, 55, 95]) {
        for (const fightIQ of [30, 60, 90]) {
          for (let n = 0; n < 30; n++) {
            yield {
              temperament,
              advice: cornerAdvice({
                pool, temperament, acuity, fightIQ,
                situation: situation({
                  round: (n % 2) + 2,
                  leader: n % 3 === 0 ? 'a' : n % 3 === 1 ? 'b' : 'even',
                  ahead: n % 3 === 0,
                  behind: n % 3 === 1,
                  hurt: n % 11 === 0,
                  opponentHurt: n % 7 === 0,
                }),
                boutSeed: `chip-${temperament}-${acuity}-${fightIQ}-${n}`,
              }),
            };
          }
        }
      }
    }
  }

  it('exactly one card is recommended, and all five tactics are always offered', () => {
    for (const { advice } of prompts()) {
      expect(advice.cards.map((card) => card.tactic)).toEqual([...CORNER_TACTICS]);
      expect(advice.cards.filter((card) => card.recommended)).toHaveLength(1);
      expect(advice.cards.find((card) => card.recommended)?.tactic).toBe(advice.recommended);
    }
  });

  it('a card that is not recommended always states the real trade', () => {
    for (const { advice } of prompts()) {
      for (const card of advice.cards) {
        if (card.recommended) continue;
        expect(card.honest).toBe(true);
        expect(card.consequence).toBe(HONEST_CHIPS[card.tactic]);
      }
    }
  });

  it('the recommended card is shaded exactly when the advice is unsound', () => {
    // §16.7: "its consequence chip is accurate when the advice is sound and
    // misleading when it is not" — with the analytical corner as the stated
    // exception, which "writes the most accurate consequence chip" and so states
    // the trade truthfully even when it has read the round wrong.
    let shaded = 0;
    let unsound = 0;
    for (const { temperament, advice } of prompts()) {
      const card = advice.cards.find((entry) => entry.recommended)!;
      if (!advice.sound) unsound++;
      const shouldShade = !advice.sound && temperament !== 'analytical';
      expect(card.honest, `${temperament}: sound=${advice.sound}`).toBe(!shouldShade);
      expect(card.consequence).toBe(
        shouldShade ? MISLEADING_CHIPS[card.tactic] : HONEST_CHIPS[card.tactic],
      );
      if (shouldShade) shaded++;
    }
    // Both branches have to be exercised or the assertion above proves nothing.
    expect(shaded).toBeGreaterThan(0);
    expect(unsound).toBeGreaterThan(shaded); // the analytical corner's unsound prompts
  });

  it('an analytical corner can be wrong and still describe the trade correctly', () => {
    let found = false;
    for (const { temperament, advice } of prompts()) {
      if (temperament !== 'analytical' || advice.sound) continue;
      found = true;
      const card = advice.cards.find((entry) => entry.recommended)!;
      expect(card.honest).toBe(true);
      expect(card.consequence).toBe(HONEST_CHIPS[card.tactic]);
    }
    expect(found, 'no unsound analytical prompt in the sample').toBe(true);
  });
});

// --- 4. the prompt is stable -------------------------------------------------

describe('the prompt replays identically (§16.2, §16.6)', () => {
  it('the same seed and round produce a byte-identical prompt', () => {
    const input = {
      pool,
      temperament: 'furious' as const,
      acuity: 62,
      fightIQ: 71,
      situation: situation({ round: 3, leader: 'b', behind: true, decisive: true }),
      boutSeed: 'replay-seed',
    };
    expect(cornerAdvice(input)).toEqual(cornerAdvice(input));
  });

  it('a different round is a different prompt, from the same seed', () => {
    // The stream is keyed on the round, so round 3's advice cannot be a copy of
    // round 2's — the corner would be repeating itself verbatim.
    const base = {
      pool, temperament: 'calm' as const, acuity: 62, fightIQ: 71, boutSeed: 'replay-seed',
    };
    const two = cornerAdvice({ ...base, situation: situation({ round: 2 }) });
    const three = cornerAdvice({ ...base, situation: situation({ round: 3 }) });
    expect(two.cards.map((card) => card.instruction))
      .not.toEqual(three.cards.map((card) => card.instruction));
  });

  it('what the corner PUSHES does not depend on what the pool CONTAINS', () => {
    // The same discipline §16.6 puts on the selector, one level up: the draw
    // order inside cornerAdvice is fixed (soundness, then one per tactic in
    // CORNER_TACTICS order), so shrinking the pool can change which words are
    // said but must never change which tactic is recommended or whether it is
    // sound. Authoring a line is otherwise a balance change.
    const stripped = pool.filter((line) => line.on !== 'corner' || (line.priority ?? 0) === 0);
    const input = {
      temperament: 'gambler' as const, acuity: 40, fightIQ: 40,
      situation: situation({ opponentHurt: true }), boutSeed: 'draw-count',
    };
    const full = cornerAdvice({ ...input, pool });
    const reduced = cornerAdvice({ ...input, pool: stripped });
    expect(reduced.recommended).toBe(full.recommended);
    expect(reduced.sound).toBe(full.sound);
    expect(reduced.cards.map((card) => card.consequence))
      .toEqual(full.cards.map((card) => card.consequence));
  });
});
