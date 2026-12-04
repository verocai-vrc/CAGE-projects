import { describe, expect, it } from 'vitest';
import { actions, archetypes } from '../src/content';
import {
  runAllPairings,
  runArchetypePairing,
  runDecisionSweep,
  runEqualPairings,
  type SimFightRecord,
} from '../src/lab/simulate';
import {
  buildFinishRateDistribution,
  buildWinRateMatrix,
  decisionSwing,
  sideAWinRate,
  skillSwing,
} from '../src/lab/report';

// M1 exit gate (DESIGN.md §12): the balance lab's acceptance gates from §10,
// run against the fixture archetypes, plus Loop 9.9's skill gates (spec M9-F:
// "stats lead and skill tilts"). N is per cell — per orientation of a pairing —
// and smaller than the lab UI's interactive 10,000 default so this stays fast
// in CI while remaining statistically meaningful. Every batch uses fixed seeds.
const N = 4000;
// ~70k bouts in this file; the first test of each batch runs past vitest's 5s default.
const SLOW = 60_000;

const ids = archetypes.map((entry) => entry.id);

/** The archetype's win rate over records where it sits on either side. */
function winRateOf(records: SimFightRecord[], archetype: string): number {
  const wins = records.filter(
    (r) => (r.archetypeA === archetype && r.winner === 'a') || (r.archetypeB === archetype && r.winner === 'b'),
  ).length;
  return wins / records.length;
}

describe('balance lab acceptance gates (M1 exit criteria), auto prompts, mirrored', () => {
  // Auto prompts: side a's plan default at performance 0 — the spec's auto-resolve baseline.
  let field: SimFightRecord[] = [];
  const fieldRecords = () => (field.length > 0 ? field : (field = runAllPairings(N, { mirror: true, policy: 'auto' })));

  it('no archetype fixture wins more than ~60% against the field average', () => {
    const matrix = buildWinRateMatrix(fieldRecords());
    for (const row of matrix) {
      expect(row.fieldAverageWinRate, row.archetype).toBeLessThanOrEqual(0.6);
    }
  }, SLOW);

  it('matchup-over-rating: the lower-overall grappling specialist (wrestler) beats the higher-overall striker at a measurable, non-trivial rate', () => {
    // striker: higher raw overall rating, dominant striking pillar, weak
    // grappling. wrestler: lower raw overall rating, dominant grappling
    // pillar, weak striking. This is the exact "high-grappling/lower-overall
    // vs high-striking/higher-overall" matchup DESIGN.md §10 calls for.
    const records = runArchetypePairing('wrestler', 'striker', N, 0, { mirror: true, policy: 'auto' });
    const wrestlerWinRate = winRateOf(records, 'wrestler');

    // Non-trivial: meaningfully better than a coin flip going the specialist's
    // way would need to be, and nowhere near negligible.
    expect(wrestlerWinRate).toBeGreaterThan(0.35);
    expect(wrestlerWinRate).toBeLessThan(0.65);
  }, SLOW);

  it('finish-rate distribution lands in the documented believable band (see lab/report.ts)', () => {
    const finishes = buildFinishRateDistribution(fieldRecords());

    // Target band documented in lab/report.ts's header comment.
    expect(finishes.finishRate).toBeGreaterThan(0.55);
    expect(finishes.finishRate).toBeLessThan(0.85);

    // Neither finish route should be decorative.
    expect(finishes.koRate + finishes.tkoRate).toBeGreaterThan(0.05);
    expect(finishes.subRate).toBeGreaterThan(0.05);
  }, SLOW);

  it('auto prompts are neutral: mirror win rate for side a is within 47–53%', () => {
    // Every pairing in both orientations, so the archetypes cancel and what is
    // left is the player's chair itself.
    const rate = sideAWinRate(fieldRecords());
    expect(rate).toBeGreaterThanOrEqual(0.47);
    expect(rate).toBeLessThanOrEqual(0.53);
  }, SLOW);
});

describe('skill gates: stats lead and skill tilts (spec M9-F)', () => {
  // Equal fighters: each archetype against itself. Side a plays every prompt's
  // default action and only the performance varies, so these isolate gesture
  // skill from the choice of action (decisionSwing measures that, ungated).
  it('perfect play between equal fighters wins at most 75%', () => {
    for (const row of skillSwing(runEqualPairings(N, { policy: 'perfect' }))) {
      expect(row.perfect, row.archetypeA).not.toBeNull();
      expect(row.perfect ?? 1, row.archetypeA).toBeLessThanOrEqual(0.75);
    }
  }, SLOW);

  it('worst play between equal fighters still wins at least 25%', () => {
    for (const row of skillSwing(runEqualPairings(N, { policy: 'worst' }))) {
      expect(row.worst, row.archetypeA).not.toBeNull();
      expect(row.worst ?? 0, row.archetypeA).toBeGreaterThanOrEqual(0.25);
    }
  }, SLOW);

  it('perfect play against a +15 opponent wins at most 40%', () => {
    const rows = skillSwing(runEqualPairings(N, { policy: 'perfect', boost: 15 }));
    expect(rows.map((row) => row.archetypeA).sort()).toEqual([...ids].sort());
    for (const row of rows) {
      expect(row.boost).toBe(15);
      expect(row.perfect ?? 1, row.archetypeA).toBeLessThanOrEqual(0.4);
    }
  }, SLOW);
});

describe('lab policies and reports (Loop 9.9)', () => {
  const record = (over: Partial<SimFightRecord>): SimFightRecord => ({
    archetypeA: 'striker',
    archetypeB: 'striker',
    winner: 'a',
    policy: 'auto',
    boost: 0,
    override: null,
    cuts: 0,
    method: 'UD',
    endRound: 3,
    eventCount: 0,
    ...over,
  });

  it('mirror runs each orientation n times, on separate seeds', () => {
    const records = runArchetypePairing('wrestler', 'striker', 20, 0, { mirror: true });
    expect(records.filter((r) => r.archetypeA === 'wrestler')).toHaveLength(20);
    expect(records.filter((r) => r.archetypeA === 'striker')).toHaveLength(20);
    // A mirrored all-pairings batch covers the same cells as the ordered one.
    expect(runAllPairings(5, { mirror: true })).toHaveLength(runAllPairings(5).length);
  });

  it('records carry the policy and boost, and the policies actually move the bout', () => {
    const auto = runArchetypePairing('allrounder', 'allrounder', 300, 0, { policy: 'auto' });
    const perfect = runArchetypePairing('allrounder', 'allrounder', 300, 0, { policy: 'perfect', boost: 5 });
    const worst = runArchetypePairing('allrounder', 'allrounder', 300, 0, { policy: 'worst' });
    expect(perfect.every((r) => r.policy === 'perfect' && r.boost === 5)).toBe(true);
    expect(sideAWinRate(runArchetypePairing('allrounder', 'allrounder', 300, 0, { policy: 'perfect' }))).toBeGreaterThan(
      sideAWinRate(worst),
    );
    expect(auto.map((r) => r.winner)).not.toEqual(worst.map((r) => r.winner));
  });

  it('a boost makes side b stronger: side a wins less', () => {
    const plain = runArchetypePairing('striker', 'striker', 300, 0);
    const boosted = runArchetypePairing('striker', 'striker', 300, 0, { boost: 15 });
    expect(sideAWinRate(boosted)).toBeLessThan(sideAWinRate(plain) - 0.2);
  });

  it('skillSwing groups by cell and reports perfect minus worst', () => {
    const rows = skillSwing([
      record({ policy: 'perfect', winner: 'a' }),
      record({ policy: 'perfect', winner: 'b' }),
      record({ policy: 'worst', winner: 'b' }),
      record({ policy: 'auto', winner: 'a' }),
      record({ policy: 'perfect', boost: 15, winner: 'b' }),
      // Decision records are not skill measurements.
      record({ policy: 'auto', override: { situation: 'feetOffence', action: 'shoot' } }),
    ]);
    expect(rows).toEqual([
      { archetypeA: 'striker', archetypeB: 'striker', boost: 0, auto: 1, perfect: 0.5, worst: 0, swing: 0.5 },
      { archetypeA: 'striker', archetypeB: 'striker', boost: 15, auto: null, perfect: 0, worst: null, swing: null },
    ]);
  });

  it('decisionSwing reports each action of a situation and the spread', () => {
    const rows = decisionSwing([
      record({ override: { situation: 'feetOffence', action: 'shoot' }, winner: 'a' }),
      record({ override: { situation: 'feetOffence', action: 'pressure' }, winner: 'b' }),
      record({ override: { situation: 'feetOffence', action: 'pressure' }, winner: 'a' }),
      record({ winner: 'a' }),
    ]);
    expect(rows).toEqual([{ situation: 'feetOffence', winRateByAction: { shoot: 1, pressure: 0.5 }, swing: 0.5 }]);
  });

  it('the decision sweep covers every catalogue action', () => {
    const rows = decisionSwing(runDecisionSweep(2));
    const covered = rows.flatMap((row) => Object.keys(row.winRateByAction).map((action) => `${row.situation}/${action}`));
    expect(covered.sort()).toEqual(actions.map((action) => `${action.situation}/${action.id}`).sort());
  });
});
