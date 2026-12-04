// lab/report.ts — win-rate matrix, finish-rate distribution, average round
// length, and stamina-fade curves from a batch of SimFightRecords (§10).
//
// Documented believable-band targets for the archetype fixtures, tuned via
// balance.json (kFinish, baseStrikeDamage, significantStrikeChance,
// submissionAttemptChance), never engine code — DESIGN.md §10:
//   - No archetype's win rate against the field average exceeds ~60%.
//   - Finish rate (KO + TKO + SUB) target band: 55-85% of fights; the
//     remainder go to a judges' decision or draw.
//   - Neither KO/TKO nor SUB should be ~0% or ~100% of all finishes — both
//     finish routes need to be live outcomes, not decorative.
//
// Loop 7.2 re-tune (DESIGN.md §16.1), measured at N=3000 per ordered pairing:
//
//                        before            after
//   baseStrikeDamage     0.3               2.8
//   significantStrikeChance 0.016          0.010
//   finish rate          70.8%             68.4%
//   KO / TKO / SUB       52.4 / 0.0 / 18.4  37.7 / 12.3 / 18.4
//   decision / draw      27.8 / 1.4        30.1 / 1.4
//   avg end round        2.34              2.33
//   field avg (str/wr/all) 50.6/46.0/51.3  50.4/46.1/51.4
//   wrestler vs striker  55.0%             55.0%
//
// Loop 7.3 (§16.5) added `weaknessPenalty: 10`, subtracted from the defender's
// pillar at one contested roll per weakness id. Measured over 3000 seeded bouts,
// allrounder vs identical allrounder with the opponent shooting takedowns:
//
//   weakness             td success   sub success   strikes taken   win rate
//   null                    49.8%        88.5%          39.7          29.6%
//   takedown-defense        61.8%        87.6%          39.1          26.2%
//   submission-defense      49.8%        95.1%          39.6          29.5%
//   striking-defense        49.5%        85.5%          46.7          23.9%
//
// Each id moves its own roll and leaves the others inside cascade noise. The
// M1 gates hold with weaknesses live on both sides (tests/weakness.spec.ts).
//
// FINDING, handed forward: the three ids are worth wildly different amounts,
// because their rolls fire at wildly different rates — resolveStrike ~80 times
// a bout, a takedown ~11 (and only under shootTakedowns; ~2 otherwise), a
// submission 0.07. `submission-defense` therefore moves its own roll by 6.6
// points and the bout by 0.1 — a hole nobody can reach. That is partly the
// matchup-over-rating pillar working as intended, but `submissionAttemptChance`
// (0.013) is low enough that the submission roll is close to unobservable in a
// normal bout. Raising it is a balance change with its own gate re-run, out of
// Loop 7.3's scope; it belongs in the next balance re-pass.
//
// `kFinish` was measured across 4/6/9/14 at the new damage and moved the
// distribution by under a point on every line — once damage is real, a
// significant strike arrives with the power-vs-effectiveChin delta already far
// from zero, so the slope of the logistic there is not the binding constraint.
// It stays at 6 rather than being changed for the sake of the sweep.

// Loop 9.9 retune (spec M9-F), after Loop 9.7's prompts and game plans moved
// the balance. Gates measured mirrored with auto prompts, N=4000 per
// orientation, fixed seeds (tests/lab.spec.ts); weakness rows at N=3000
// (tests/weakness.spec.ts):
//
//                                      before (9.8)        after
//   field avg striker/wrestler/allr.   32.9/73.4/41.6      51.8/50.3/45.6
//   wrestler vs striker (mirrored)     86.2%               59.4%
//   finish / KO+TKO / SUB              71.4 / 44.6 / 26.8  67.9 / 52.7 / 15.3
//   side a, mirrored (neutrality)      50.2%               51.7%
//   weakness field avg (max)           73.7%               51.3%
//   weakness wrestler vs striker       86.5%               58.4%
//   perfect, equals (str/wr/allr)      58.7/60.5/52.3      56.5/60.4/51.5
//   worst, equals                      47.0/46.1/43.2      46.0/46.9/44.6
//   perfect vs +15                     12.4/5.4/3.6        10.8/9.3/7.4
//   cuts per stock main event          0.00                0.67
//
//   k                                  13 -> 19
//   takedownAttemptChance              0.04 -> 0.03
//   takedownAttemptChanceAggressive    0.15 -> 0.065
//   submissionAttemptChance            0.013 -> 0.016
//   pressPaceStrikingBonus             20 -> 6
//   pressPaceStaminaDrainBonus         0.15 -> 0.06
//   cutMinDamage / cutChance           3 / 0.05 -> 1.2 / 0.012
//   actions.json counterKnee.base      -4 -> 4
//
// What moved it: the plans gave the wrestler shootTakedowns in round 1 at
// 0.15 a tick against a striker on pressPace's 0.15 drain, and a takedown
// against a 23-grappling striker succeeds every time, so the bout was decided
// on the mat. The two tactic rates carried most of it; k carried the rest
// (at k 13 with everything else tuned, wrestler vs striker stays at ~70%).
// Exchange-level numbers (shoot base, stayHeavy's control, promptSubBonus)
// measured at under a point each and were left alone. Skill swing (perfect
// minus worst) is 7-14 points between equals, well inside the 75/25 gates;
// decision swing between equals is 0-6 points per situation (reported on
// #/lab, not gated).

import type { SimFightRecord } from './simulate';
import { simulateStaminaCurve } from '../engine/round';
import { archetypes, balance } from '../content';

export interface WinRateMatrixRow {
  archetype: string;
  winRateVs: Record<string, number>;
  fieldAverageWinRate: number;
}

export function buildWinRateMatrix(records: SimFightRecord[]): WinRateMatrixRow[] {
  const ids = archetypes.map((entry) => entry.id);

  return ids.map((archetype) => {
    const winRateVs: Record<string, number> = {};

    for (const opponent of ids) {
      if (opponent === archetype) continue;
      const pairing = records.filter(
        (r) =>
          (r.archetypeA === archetype && r.archetypeB === opponent) ||
          (r.archetypeB === archetype && r.archetypeA === opponent),
      );
      const wins = pairing.filter(
        (r) => (r.archetypeA === archetype && r.winner === 'a') || (r.archetypeB === archetype && r.winner === 'b'),
      ).length;
      winRateVs[opponent] = pairing.length > 0 ? wins / pairing.length : 0;
    }

    const rates = Object.values(winRateVs);
    const fieldAverageWinRate = rates.length > 0 ? rates.reduce((sum, v) => sum + v, 0) / rates.length : 0;
    return { archetype, winRateVs, fieldAverageWinRate };
  });
}

export interface FinishRateDistribution {
  total: number;
  ko: number;
  tko: number;
  sub: number;
  decision: number; // UD + SD + MD
  draw: number;
  koRate: number;
  tkoRate: number;
  subRate: number;
  decisionRate: number;
  drawRate: number;
  finishRate: number; // ko + tko + sub
}

export function buildFinishRateDistribution(records: SimFightRecord[]): FinishRateDistribution {
  const total = records.length;
  const ko = records.filter((r) => r.method === 'KO').length;
  const tko = records.filter((r) => r.method === 'TKO').length;
  const sub = records.filter((r) => r.method === 'SUB').length;
  const decision = records.filter((r) => r.method === 'UD' || r.method === 'SD' || r.method === 'MD').length;
  const draw = records.filter((r) => r.method === 'DRAW').length;

  return {
    total,
    ko,
    tko,
    sub,
    decision,
    draw,
    koRate: total > 0 ? ko / total : 0,
    tkoRate: total > 0 ? tko / total : 0,
    subRate: total > 0 ? sub / total : 0,
    decisionRate: total > 0 ? decision / total : 0,
    drawRate: total > 0 ? draw / total : 0,
    finishRate: total > 0 ? (ko + tko + sub) / total : 0,
  };
}

export function averageEndRound(records: SimFightRecord[]): number {
  if (records.length === 0) return 0;
  return records.reduce((sum, r) => sum + r.endRound, 0) / records.length;
}

// Stamina-fade curve per archetype, reusing the isolated tick mechanic from
// Loop 1.3 rather than re-deriving it from full fight records.
export function buildStaminaFadeCurves(ticks = 60): Record<string, number[]> {
  const curves: Record<string, number[]> = {};
  for (const archetype of archetypes) {
    curves[archetype.id] = simulateStaminaCurve(archetype.attributes.cardio, balance, ticks);
  }
  return curves;
}

// --- Loop 9.9: prompt policies (spec M9-F) ------------------------------------

/** Side a's win rate over a batch (draws count as not-wins). */
export function sideAWinRate(records: SimFightRecord[]): number {
  if (records.length === 0) return 0;
  return records.filter((r) => r.winner === 'a').length / records.length;
}

/** Cut events per bout over a batch. */
export function cutsPerBout(records: SimFightRecord[]): number {
  if (records.length === 0) return 0;
  return records.reduce((sum, r) => sum + r.cuts, 0) / records.length;
}

export interface SkillSwingRow {
  /** Side a's and side b's archetypes, and side b's attribute boost. */
  archetypeA: string;
  archetypeB: string;
  boost: number;
  /** Side a's win rate under each policy; null when the batch did not run it. */
  auto: number | null;
  perfect: number | null;
  worst: number | null;
  /** perfect - worst: how far gesture skill alone moves the bout. */
  swing: number | null;
}

/**
 * How much gesture skill moves a bout: side a's win rate at auto, perfect and
 * worst play, per (side a, side b, boost) cell. Records that carry an action
 * override are decision measurements and are left out. Gated (tests/lab.spec.ts).
 */
export function skillSwing(records: SimFightRecord[]): SkillSwingRow[] {
  const cells = new Map<string, SimFightRecord[]>();
  for (const r of records) {
    if (r.override) continue;
    const key = `${r.archetypeA}|${r.archetypeB}|${r.boost}`;
    const cell = cells.get(key);
    if (cell) cell.push(r);
    else cells.set(key, [r]);
  }
  return [...cells.values()].map((cell) => {
    const rate = (policy: SimFightRecord['policy']) => {
      const subset = cell.filter((r) => r.policy === policy);
      return subset.length > 0 ? sideAWinRate(subset) : null;
    };
    const auto = rate('auto');
    const perfect = rate('perfect');
    const worst = rate('worst');
    return {
      archetypeA: cell[0].archetypeA,
      archetypeB: cell[0].archetypeB,
      boost: cell[0].boost,
      auto,
      perfect,
      worst,
      swing: perfect !== null && worst !== null ? perfect - worst : null,
    };
  });
}

export interface DecisionSwingRow {
  situation: string;
  /** Side a's win rate when it always plays this action in the situation. */
  winRateByAction: Record<string, number>;
  /** Best action's win rate minus the worst's. */
  swing: number;
}

/**
 * How much the CHOICE of action moves a bout: for each situation, side a's win
 * rate when it always plays each action there (everything else auto). Reported
 * on #/lab, deliberately not gated — decisions are meant to matter (spec M9-F, G2).
 */
export function decisionSwing(records: SimFightRecord[]): DecisionSwingRow[] {
  const bySituation = new Map<string, Map<string, SimFightRecord[]>>();
  for (const r of records) {
    if (!r.override) continue;
    const actions = bySituation.get(r.override.situation) ?? new Map<string, SimFightRecord[]>();
    bySituation.set(r.override.situation, actions);
    const list = actions.get(r.override.action);
    if (list) list.push(r);
    else actions.set(r.override.action, [r]);
  }
  return [...bySituation.entries()].map(([situation, actions]) => {
    const winRateByAction: Record<string, number> = {};
    for (const [action, list] of actions) winRateByAction[action] = sideAWinRate(list);
    const rates = Object.values(winRateByAction);
    return { situation, winRateByAction, swing: Math.max(...rates) - Math.min(...rates) };
  });
}
