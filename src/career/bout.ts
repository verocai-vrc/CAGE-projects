// bout.ts — Loop 7.16: the career fights the fight (DESIGN.md §16.2).
//
// Until this loop the career and the fight viewer were two games. The hub
// simulated a bout headlessly and printed one sentence; `#/fight` replayed a
// hardcoded fixture matchup at a fixed seed. Narration, corner calls and player
// moments all lived on a screen the career never reached.
//
// This module is the join, and it owns exactly one thing the layers either side
// of it cannot: THE BOUT SEED.
//
// §16.2: "`FightSummary.seed` is currently always the empty string.
// `simulateFight` receives an `RNG` instance and cannot know the seed that
// produced it, so it writes `seed: ''` and every persisted summary carries a
// lie. The engine is right not to know; the fix belongs one layer up."
//
// ---------------------------------------------------------------------------
// What is saved, and what is re-derived
// ---------------------------------------------------------------------------
//
// §16.2 persists "the active bout's `{ opponent, seed, tactics, momentOverrides,
// roundsRevealed }` (~200 bytes)". Three of those five are not stored here, and
// the reason is the seed: the opponent, the offer and the cut quality are all
// pure functions of career state that does not change until the aftermath is
// applied, so they re-derive exactly rather than being written down twice.
//
//   opponent    offers.ts's (index, slot) stream    — the offer the player took
//   offer       offerQuality(that opponent's rank)  — unchanged until aftermath
//   cutQuality  classifyCut(weightCutProgress)     — reset only at aftermath
//
// What is left is the player's own input — which corner calls they made, which
// moments they played — plus how far they had watched. That is what a save
// cannot reconstruct, and it is all a save needs: "determinism is doing work a
// save file normally could not."

import { simulateFight } from '../engine';
import type { RNG } from '../engine';
import type {
  CutQuality,
  Fighter,
  FightResult,
  MomentOverrides,
  TacticId,
  Tactics,
} from '../engine/types';
import { careerRng } from './seed';

/**
 * The bout in progress, as persisted (§16.2).
 *
 * Small on purpose — every field here is player input or playback position, and
 * everything derivable is derived. A full `Fighter` for the opponent would be
 * ~350 bytes of something the seed already determines.
 */
export interface ActiveBout {
  /** Position in the career, and the index of every stream this bout draws on. */
  index: number;
  /**
   * Loop 8.5 (§16.3 rows 9-10): WHICH of the six offers the player accepted.
   *
   * The one thing about a slate that a seed cannot regenerate. §16.3 says
   * "offers regenerate from the seed", which settles the other five fields of
   * an offer — opponent, gym, purse, hype — as derived rather than stored. What
   * is left is the choice itself, and a choice is exactly what §16.2 says a
   * save has to hold, alongside the corner calls and the played moments.
   *
   * `career/offers.ts` maps `(index, slot)` to the opponent's stream; nothing
   * else may do that arithmetic, or the opponent scouted and the opponent
   * fought come apart silently and only for some slots.
   */
  slot: number;
  /** Corner calls, keyed by the round they apply to (§6.7). */
  tactics: Record<number, TacticId>;
  /** Played-moment outcomes, keyed by moment index (§7). */
  momentOverrides: MomentOverrides;
  /**
   * The last round the player has watched to its end.
   *
   * §16.2: "Resume granularity is the round, not the tick, because corner calls
   * are round-keyed." Resuming mid-round would mean resuming inside a stretch
   * the player may still change with a corner call for the round after it.
   */
  roundsRevealed: number;
}

/** A bout that has been accepted but not yet watched. */
export function newActiveBout(index: number, slot = 0): ActiveBout {
  return { index, slot, tactics: {}, momentOverrides: {}, roundsRevealed: 0 };
}

/**
 * §16.2's bout seed: `${career.seed}:bout:${index}`.
 *
 * The string, not the stream — the stream derives from it (`careerRng` builds
 * exactly this key), and §16.6 derives the narration stream from it too, as
 * `${boutSeed}:narration`. Both are functions of the same string, and that
 * string is what gets stamped into the summary and persisted.
 */
export function boutSeedFor(careerSeed: string, index: number): string {
  return `${careerSeed}:bout:${index}`;
}

export interface RunBoutInput {
  careerSeed: string;
  index: number;
  player: Fighter;
  opponent: Fighter;
  cutQuality: CutQuality;
  /** The player's corner calls. The opponent's corner is not modelled (§6.7). */
  tactics: Record<number, TacticId>;
  momentOverrides: MomentOverrides;
}

export interface BoutRun {
  result: FightResult;
  /** The seed the bout was simulated from, and the one stamped into it. */
  seed: string;
}

/**
 * Simulate one bout of a career, and give it its name.
 *
 * The only place a `FightResult`'s seed is ever set. `simulateFight` is left
 * exactly as pure as it was — it receives an `RNG` and returns a result whose
 * `seed` is empty — and the stamp happens here, where the seed is known.
 *
 * Total and deterministic: the same input reproduces the same result and the
 * same seed, which is what makes a mid-bout reload resumable and what makes
 * §16.6's narration replayable across a corner call.
 */
export function runBout(input: RunBoutInput): BoutRun {
  const seed = boutSeedFor(input.careerSeed, input.index);
  const rng: RNG = careerRng(input.careerSeed, 'bout', input.index);

  const tactics: Tactics = {
    [input.player.id]: { cutQuality: input.cutQuality, rounds: { ...input.tactics } },
  };
  const result = simulateFight(input.player, input.opponent, tactics, rng, input.momentOverrides);

  // Stamped rather than mutated in the engine: §2 keeps the summary the only
  // thing persisted, and a summary whose seed is '' cannot re-simulate the bout
  // it claims to describe.
  return {
    seed,
    result: { ...result, seed, summary: { ...result.summary, seed } },
  };
}
