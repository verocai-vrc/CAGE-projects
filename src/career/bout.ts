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
// prompts they answered (moments until Loop 9.7) — plus how far they had
// watched. That is what a save
// cannot reconstruct, and it is all a save needs: "determinism is doing work a
// save file normally could not."

import { simulateFight } from '../engine';
import type { RNG } from '../engine';
import type {
  CutQuality,
  Fighter,
  FightResult,
  FightTier,
  GamePlanId,
  PromptInputs,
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
  /** The accepted offer's tier: sets the round count and prompt budget. */
  tier: FightTier;
  /** The player's game plan by round; 1 = pre-fight. Empty = the archetype's default. */
  plans: Record<number, GamePlanId>;
  /** Corner calls, keyed by the round they apply to (§6.7). */
  tactics: Record<number, TacticId>;
  /** Corner cut work by round (Loop 9.8). A round without an entry follows the automatic rule. */
  cutWork: Record<number, boolean>;
  /** Side a's answered prompts, keyed by prompt index (Loop 9.7). */
  prompts: PromptInputs;
  /** Prompt indexes the player let resolve with "Automatico" (plan default, performance 0). */
  autoPrompts: number[];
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
export function newActiveBout(index: number, slot: number, tier: FightTier): ActiveBout {
  return {
    index, slot, tier, plans: {}, tactics: {}, cutWork: {}, prompts: {}, autoPrompts: [],
    roundsRevealed: 0,
  };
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
  /** Sets the bout's round count and prompt budget (Loop 9.5). */
  tier: FightTier;
  /** The player's game plan by round; 1 = pre-fight. Empty = the archetype's default. */
  plans: Record<number, GamePlanId>;
  /** The player's corner calls. The opponent's corner is not modelled (§6.7). */
  tactics: Record<number, TacticId>;
  /** The player's corner cut work by round. */
  cutWork: Record<number, boolean>;
  /** The player's answered prompts. */
  prompts: PromptInputs;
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
  const result = simulateFight(input.player, input.opponent, tactics, rng, {
    tier: input.tier,
    plans: { [input.player.id]: { ...input.plans } },
    cutWork: input.cutWork,
    prompts: input.prompts,
  });

  // Stamped rather than mutated in the engine: §2 keeps the summary the only
  // thing persisted, and a summary whose seed is '' cannot re-simulate the bout
  // it claims to describe.
  return {
    seed,
    result: { ...result, seed, summary: { ...result.summary, seed } },
  };
}

// ---------------------------------------------------------------------------
// Loop 8.6: the aftermath, as a pure function
// ---------------------------------------------------------------------------
//
// This was fifteen lines inside `finishBout` in FightScreen.tsx, which made
// §16.3 row 12's verify — "every value on the aftermath screen matches the
// store after `applyAftermath` (no recomputation, no drift)" — untestable in
// the only way that would have meant anything. A test could compute the same
// values beside the handler and assert they agreed with themselves; it could
// not assert anything about the code the game actually runs.
//
// The first version of `tests/aftermath.spec.ts` did exactly that, and it
// showed: replacing `entries[entries.length - 1]` with `entries[0]` in the
// handler left the whole file green. That is the failure mode Loop 8.5 named —
// a check whose failure mode is silence is not a check — and the fix is the
// same one: move the behaviour somewhere a test can call it.

import { ledgerOf } from './ledger';
import { applyAftermath, checkRetirement, type ProgressionBalance } from './progression';
import { gymMoveOffer, type GymMoveBalance } from './gym';
import type { AftermathReport, CareerState } from '../state/store';

export interface AftermathInput {
  career: CareerState;
  /** The player as they went in — the record and injuries before this bout. */
  player: Fighter;
  opponent: Fighter;
  /** The bout, already stamped with its ledger fields (`withLedger`). */
  result: FightResult;
  /** The offer that was accepted, for the purse. */
  offer: { purse: number; hypeReward: number };
  index: number;
}

export interface AftermathOutcome {
  /** The career to write. `retired` is already folded in. */
  career: CareerState;
  /** The session-state deltas the aftermath screen renders, and nothing else. */
  report: AftermathReport;
}

/**
 * One bout's consequences: the career to store, and the report to show.
 *
 * Pure — every draw comes from `careerSeed` through `careerRng`, so the same
 * bout produces the same injuries and the same gym-move offer on any device and
 * on a re-run. The two RNGs are addressed separately (§16.2's
 * `(seed, purpose, index)`) so neither can shift the other: an injury roll that
 * happened to consume one more value would otherwise silently change which gym
 * called.
 *
 * The report is built from `after` rather than recomputed: the purse is the
 * difference the bank actually took, the hype pair is the store's two values,
 * and the ledger row is the last row of the history the store now holds. That
 * is the whole of "no recomputation, no drift", and it is here rather than in
 * the screen so a test can hold it to it.
 */
export function buildAftermath(
  input: AftermathInput,
  balance: ProgressionBalance & GymMoveBalance,
): AftermathOutcome {
  const { career, player, opponent, result, offer, index } = input;

  const after = applyAftermath(
    career, player, result, offer, balance, careerRng(career.seed, 'injury', index),
  );
  const retired = checkRetirement(after, balance);

  const outcome: 'win' | 'loss' | 'draw' =
    result.winnerId === player.id ? 'win' : result.winnerId === opponent.id ? 'loss' : 'draw';

  const entries = ledgerOf(after.fightHistory, player.id);

  return {
    career: { ...after, retired },
    report: {
      opponentName: opponent.name,
      opponentNickname: opponent.nickname,
      outcome,
      method: result.method,
      endRound: result.endRound,
      purseEarned: after.purse - career.purse,
      hypeBefore: career.hype,
      hypeAfter: after.hype,
      rankingBefore: career.ranking,
      rankingAfter: after.ranking,
      injuries: (after.player?.condition.injuries ?? []).slice(player.condition.injuries.length),
      healthBefore: player.condition.health,
      healthAfter: after.player?.condition.health ?? player.condition.health,
      retired,
      ledgerEntry: entries[entries.length - 1],
      // §16.3 row 12's "any gym-move offer", on its own stream and indexed by
      // bout — so it is the same offer if the player reloads the screen, and a
      // different one after the next fight.
      gymOffer: gymMoveOffer(careerRng(career.seed, 'gym', index), balance),
    },
  };
}
