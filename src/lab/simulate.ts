// lab/simulate.ts — batch runner: N seeded sims across all archetype
// pairing fixtures (DESIGN.md §10). The lab reads the same balance.json +
// content fixtures the game does; balance changes are tuned by editing
// that file and re-running this, never by editing engine code.

import { simulateFight } from '../engine/fight';
import { mulberry32 } from '../engine/rng';
import type { Attributes, Fighter, FightOptions, PromptSituation, Tactics } from '../engine/types';
import { actions, archetypes } from '../content';

/** Loop 9.9: how side a answers its prompts in a lab batch. */
export type LabPolicy = 'auto' | 'perfect' | 'worst';

/** Loop 9.9: side a plays `action` (at the policy's performance) whenever `situation` comes up. */
export interface ActionOverride {
  situation: PromptSituation;
  action: string;
}

export interface SimFightRecord {
  /** Side a's archetype. With `mirror`, half a pairing's records swap the two. */
  archetypeA: string;
  archetypeB: string;
  winner: 'a' | 'b' | 'draw';
  /** Loop 9.9: the batch's conditions, so reports can group a mixed batch. */
  policy: LabPolicy;
  boost: number;
  override: ActionOverride | null;
  /** Cut events in the bout (Loop 9.8's frequency check). */
  cuts: number;
  method: string;
  endRound: number;
  eventCount: number;
}

// Loop 7.3: the three ids §16.5 makes into engine modifiers, in a fixed order
// so a weakness-enabled batch is as reproducible as a plain one.
const WEAKNESS_IDS = ['striking-defense', 'takedown-defense', 'submission-defense'] as const;

function fighterFromArchetype(id: string, archetypeId: string, weakness: string | null = null): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`lab: missing archetype fixture '${archetypeId}'`);
  return {
    id,
    name: archetype.label,
    nickname: null,
    nationality: 'lab',
    // Never rendered as a Portrait — the lab is a headless batch runner — so a
    // fixed placeholder is correct here rather than importing ui/portrait for no
    // visual gain. See fighterFromArchetype's counterpart in FightScreen.tsx.
    face: '000000000',
    weightClass: 'lab',
    stance: 'orthodox',
    attributes: { ...archetype.attributes },
    archetype: archetype.id,
    weakness,
    // Flavour the engine never reads, and the lab renders nothing — a fixed
    // placeholder, same reasoning as `face` above.
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [],
    condition: { health: 100, injuries: [] },
  };
}

const emptyTactics: Tactics = {};

/**
 * Loop 7.3 (§16.5). The default batch leaves both sides `weakness: null` — it is
 * the controlled fixture the M1 gates were tuned against, and one uncontrolled
 * variable would make the win-rate matrix unreadable.
 *
 * `withWeaknesses` re-runs the same batch with a weakness drawn per fighter per
 * fight from a stream derived off the fight seed, which is how the shipped game
 * looks once matchmaking hands opponents a real hole. The gates have to hold in
 * both modes: if the matrix only balances when nobody has a weakness, the
 * weakness is not a hole, it is a handicap on whoever happens to carry one.
 */
export interface PairingOptions {
  withWeaknesses?: boolean;
  /**
   * Loop 9.9 (spec M9-F). How side a answers every prompt: the plan's default
   * action at performance 0 ('auto', the auto-resolve baseline), +1
   * ('perfect') or -1 ('worst'). The skill gates vary only this, so they
   * measure gesture skill, never the choice of action. Side b always
   * auto-resolves — the engine gives it no input path.
   */
  policy?: LabPolicy;
  /**
   * Loop 9.9: run each pairing with each archetype as side a, n bouts per
   * orientation. Side a is the player's chair (prompts are asked from it), so
   * an unmirrored A-vs-B cell folds in any side-a edge; mirrored, it cancels.
   */
  mirror?: boolean;
  /** Loop 9.9: add this to every attribute of side b, clamped to 100 — the "+15 opponent". */
  boost?: number;
  /**
   * Loop 9.9: side a plays this action instead of its plan's default in this
   * situation, at the policy's performance. The decision-swing report's knob;
   * no gate uses it.
   */
  override?: ActionOverride;
}

const POLICY_PERFORMANCE: Readonly<Record<LabPolicy, number>> = Object.freeze({ auto: 0, perfect: 1, worst: -1 });

function promptPolicy(policy: LabPolicy, override: ActionOverride | undefined): FightOptions['policy'] {
  if (policy === 'auto' && !override) return undefined;
  const performance = POLICY_PERFORMANCE[policy];
  return (situation, defaultAction) => ({
    action: override && override.situation === situation ? override.action : defaultAction,
    performance,
  });
}

function boosted(attributes: Attributes, boost: number): Attributes {
  if (boost === 0) return attributes;
  const out = { ...attributes };
  for (const key of Object.keys(out) as (keyof Attributes)[]) out[key] = Math.min(100, out[key] + boost);
  return out;
}

// Derived off the fight seed rather than the caller's rng so enabling
// weaknesses cannot shift the fight's own random stream — the same discipline
// the engine follows for prompt answers.
function weaknessForSeed(seed: number, side: 0 | 1, enabled: boolean): string | null {
  if (!enabled) return null;
  const rng = mulberry32(seed * 2 + side + 1);
  if (rng.next() >= 0.55) return null;
  return WEAKNESS_IDS[Math.floor(rng.next() * WEAKNESS_IDS.length)];
}

export function runArchetypePairing(
  archetypeAId: string,
  archetypeBId: string,
  n: number,
  seedOffset = 0,
  options: PairingOptions = {},
): SimFightRecord[] {
  const withWeaknesses = options.withWeaknesses ?? false;
  const policy = options.policy ?? 'auto';
  const boost = options.boost ?? 0;
  const override = options.override ?? null;
  const fightOptions: FightOptions = {};
  const answer = promptPolicy(policy, options.override);
  if (answer) fightOptions.policy = answer;

  const orientations: [string, string][] = [[archetypeAId, archetypeBId]];
  if (options.mirror) orientations.push([archetypeBId, archetypeAId]);

  const records: SimFightRecord[] = [];
  orientations.forEach(([sideA, sideB], orientation) => {
    for (let i = 0; i < n; i++) {
      // The mirrored half gets its own seed range: replaying the same seeds
      // with the sides swapped would correlate the two halves.
      const seed = seedOffset + orientation * n + i;
      const a = fighterFromArchetype('lab-a', sideA, weaknessForSeed(seed, 0, withWeaknesses));
      const b = fighterFromArchetype('lab-b', sideB, weaknessForSeed(seed, 1, withWeaknesses));
      b.attributes = boosted(b.attributes, boost);
      // Loop 9.7: no plans, so a main-event bout in which each side fights its
      // archetype's default game plan; with policy 'auto' every prompt
      // auto-resolves — the M1 gates' "auto-resolve" condition (spec M9-F).
      const result = simulateFight(a, b, emptyTactics, mulberry32(seed), fightOptions);
      let winner: 'a' | 'b' | 'draw' = 'draw';
      if (result.winnerId === a.id) winner = 'a';
      else if (result.winnerId === b.id) winner = 'b';
      records.push({
        archetypeA: sideA,
        archetypeB: sideB,
        winner,
        policy,
        boost,
        override,
        cuts: result.events.filter((event) => event.t === 'cut').length,
        method: result.method,
        endRound: result.endRound,
        eventCount: result.events.length,
      });
    }
  });
  return records;
}

// Every archetype pairing, N seeds each, non-overlapping seed ranges per
// pairing so no two pairings replay the same sequence. Without `mirror` it
// walks ordered pairs (A vs B and B vs A separately, since who gets the
// tick-order edge is not symmetric) — the batch the M1 gates were tuned on.
// With `mirror` it walks unordered pairs and lets runArchetypePairing run both
// orientations: the same coverage, arranged so each cell is one mirrored pair.
export function runAllPairings(n = 10_000, options: PairingOptions = {}): SimFightRecord[] {
  const ids = archetypes.map((entry) => entry.id);
  const all: SimFightRecord[] = [];
  let seedOffset = 0;

  ids.forEach((idA, i) => {
    ids.forEach((idB, j) => {
      if (i === j || (options.mirror && j < i)) return;
      all.push(...runArchetypePairing(idA, idB, n, seedOffset, options));
      seedOffset += options.mirror ? 2 * n : n;
    });
  });
  return all;
}

/** Loop 9.9: each archetype against itself — the "equal fighters" cells of the skill gates. */
export function runEqualPairings(n: number, options: PairingOptions = {}): SimFightRecord[] {
  return archetypes.flatMap((entry, i) => runArchetypePairing(entry.id, entry.id, n, i * n, options));
}

/**
 * Loop 9.9: the skill-swing batch — equal fighters at auto, perfect and worst
 * play, and perfect and auto play against a +15 opponent. Feed it to
 * report.skillSwing; tests/lab.spec.ts gates the same cells.
 */
export function runSkillSweep(n: number): SimFightRecord[] {
  return [
    ...runEqualPairings(n, { policy: 'auto' }),
    ...runEqualPairings(n, { policy: 'perfect' }),
    ...runEqualPairings(n, { policy: 'worst' }),
    ...runEqualPairings(n, { policy: 'auto', boost: 15 }),
    ...runEqualPairings(n, { policy: 'perfect', boost: 15 }),
  ];
}

/**
 * Loop 9.9: the decision-swing batch — for every catalogue action, equal
 * fighters in which side a always plays that action in its situation (at
 * performance 0, everything else auto). Feed it to report.decisionSwing.
 */
export function runDecisionSweep(n: number): SimFightRecord[] {
  return actions.flatMap((action) =>
    runEqualPairings(n, { override: { situation: action.situation, action: action.id } }),
  );
}
