// offers.ts — Loop 8.5: the slate the player chooses from (DESIGN.md §16.3
// rows 9-10, §16.5).
//
// THE BREAK THIS LOOP CLOSES. `generateMatchSlate` has existed and been tested
// since Loop 3.3; `tendenciesFor` since Loop 7.5. Neither has ever been called
// by application code. The hub called `offerQuality` alone and handed the
// player exactly one opponent — the one `careerRng(seed, 'opponent', index)`
// happened to draw — so "you choose an opponent" was, mechanically, never true.
// identity.ts says so in its own header: "NOT YET CALLED BY ANYTHING."
//
// ---------------------------------------------------------------------------
// The slot, and why it is the only thing persisted
// ---------------------------------------------------------------------------
//
// §16.3 rows 9 and 10 both carry the same reload note: "offers regenerate from
// the seed." That is a constraint on what may be stored, and it is the reason
// this module exists rather than a `slate: Fighter[]` field on CareerState.
//
// A slate is a pure function of `(career.seed, bout index)`. What is NOT
// derivable is which of the six the player picked — that is a decision, and a
// decision is exactly the kind of thing §16.2 says a save has to hold, in the
// same breath as the corner calls and the played moments. So one integer rides
// on `ActiveBout` and everything else re-derives.
//
// ---------------------------------------------------------------------------
// Why the opponent stream is indexed by (bout, slot) and not by bout alone
// ---------------------------------------------------------------------------
//
// Before this loop, bout N's opponent came from `careerRng(seed, 'opponent', N)`
// — one index, one opponent. Six opponents at bout N need six streams, and they
// have to stay addressable: §16.2's whole point is that re-deriving the third
// opponent does not require having drawn the first two, which is what makes a
// mid-bout reload cheap.
//
// `SLATE_SIZE * boutIndex + slot` is that addressing. It is a flat, collision-
// free map from (bout, slot) to a stream index, so any one offer re-derives on
// its own without generating the five beside it.
//
// It is NOT backwards-compatible with the pre-8.5 draw, and that is deliberate
// rather than overlooked: slot 0 of bout N is index `6N`, where the old code
// used `N`. See `state/schema.ts` for why this does not cost anyone a career.

import { tierFor, type Fighter, type FightTier, type Injury, type WeightClass } from '../engine';
import { archetypes, namePools, balance } from '../content';
import { faceFromSeed, serializeFaceCode } from '../ui/portrait/faceCode';
import { generateOpponent, offerQuality } from './matchmaking';
import { generateGym, type Gym } from './gym';
import { careerRng } from './seed';
import type { CareerState } from '../state/store';

/**
 * Six. §16.5's verification is "six scout cards side by side are
 * distinguishable at a glance", so the number is the design's, not a knob.
 */
export const SLATE_SIZE = 6;

/**
 * The stream index for one offer.
 *
 * Exported because `FightScreen` re-derives the accepted opponent through it
 * and a second copy of this arithmetic is a drift bug: the opponent the player
 * scouted and the opponent they fight would come apart silently, and only for
 * some slots.
 */
export function opponentStreamIndex(boutIndex: number, slot: number): number {
  return SLATE_SIZE * boutIndex + slot;
}

/**
 * One opponent, drawn on their own.
 *
 * `ranking` reaches `generateOpponent` here, which it did not before: the hub's
 * single opponent was always drawn with the default (unranked) shape, so
 * `drawRecord`'s whole ladder scale — a champion with ~26 fights, a #15 with
 * around 6 — has never once been visible to a player. A slate is where that
 * starts to matter, because six records side by side is the thing that makes
 * them read as six different careers rather than six stat blocks.
 */
export function opponentAt(
  careerSeed: string,
  boutIndex: number,
  slot: number,
  weightClass: WeightClass,
  ranking: number | null,
): Fighter {
  const rng = careerRng(careerSeed, 'opponent', opponentStreamIndex(boutIndex, slot));
  return generateOpponent(
    archetypes,
    namePools,
    rng,
    { weightClass, idPrefix: 'opp', ranking },
    (faceRng) => serializeFaceCode(faceFromSeed(faceRng)),
  );
}

/**
 * Where an opponent trains (§16.5's scout card line).
 *
 * Drawn from its own derived stream, so it cannot shift a single attribute,
 * face or nickname of the opponent it belongs to. Procedural rather than an
 * anchor gym:
 * anchor gyms are the four rooms the PLAYER can come from (§16.8), and an
 * opponent sharing the player's mentor gym would read as a continuity error.
 */
export function gymForOpponent(careerSeed: string, boutIndex: number, slot: number): Gym {
  // A separate derived seed rather than a continuation of the opponent's own
  // stream. Advancing past the fighter's draws would mean regenerating the
  // whole fighter to throw them away — six times per slate, on every render of
  // two screens — and it would also make the gym's value depend on exactly how
  // many draws `generateOpponent` happens to make, so any future change there
  // would silently move every opponent's gym.
  const rng = careerRng(`${careerSeed}:gym`, 'opponent', opponentStreamIndex(boutIndex, slot));
  return generateGym(rng, balance, 'oppgym');
}

/** One row of the slate: who, for how much, and where they sit. */
export interface Offer {
  slot: number;
  opponent: Fighter;
  gym: Gym;
  purse: number;
  hypeReward: number;
  /** The opponent's ladder position — 1 is the champion, null is unranked. */
  ranking: number | null;
  /** Rounds and in-fight prompts for this bout (Loop 9.5). */
  tier: FightTier;
}

/**
 * The ladder positions a slate is drawn from, given where the player sits.
 *
 * A slate is a choice, so it has to have a shape: some of these are a step up
 * and some are not. Around the player's own rank, never above the champion,
 * and an unranked player is offered unranked opponents plus a look at the
 * bottom of the ladder — which is what makes rank 15 the visible next rung
 * rather than an abstraction.
 */
export function slateRankings(playerRanking: number | null): (number | null)[] {
  const depth = balance.unrankedEntryRanking;
  if (playerRanking === null) {
    // Three unranked, then the bottom three rungs: the ladder becomes legible
    // exactly when the player can first reach it.
    return [null, null, null, depth, depth - 1, depth - 2];
  }
  // A window of SLATE_SIZE consecutive rungs around the player, clamped to the
  // ladder and then SLID rather than squashed, so the champion still gets six
  // different opponents instead of four copies of rank 1. Distinctness is the
  // point of a slate: two rows at the same rung with the same purse are one
  // choice wearing two faces.
  const start = Math.max(1, Math.min(depth - SLATE_SIZE + 1, playerRanking - 2));
  return Array.from({ length: SLATE_SIZE }, (_, i) => start + i);
}

export interface SlateInput {
  careerSeed: string;
  boutIndex: number;
  weightClass: WeightClass;
  playerRanking: number | null;
  hype: number;
  sponsorMultiplier: number;
}

/**
 * The slate, regenerated from the seed (§16.3 rows 9-10).
 *
 * Total and pure: same career state in, same six offers out, on every reload
 * and on every device. Nothing here is stored — `ActiveBout.slot` is the only
 * residue a chosen offer leaves behind.
 *
 * The purse scales with the OPPONENT's ranking rather than being flat across
 * the slate, which is the decision the screen exists to pose: the man ranked
 * three above you pays better and is likelier to end your night. A flat slate
 * would be six identical bets with different faces on them.
 */
export function slateFor(input: SlateInput): Offer[] {
  return slateRankings(input.playerRanking).map((ranking, slot) => {
    const opponent = opponentAt(
      input.careerSeed, input.boutIndex, slot, input.weightClass, ranking,
    );
    const { purse, hypeReward } = offerQuality(
      // Offer quality reads the ladder position of the FIGHT, which is the
      // better of the two corners: fighting up pays more.
      ranking === null ? input.playerRanking : ranking,
      input.hype,
      balance,
      input.sponsorMultiplier,
    );
    return {
      slot,
      opponent,
      gym: gymForOpponent(input.careerSeed, input.boutIndex, slot),
      purse,
      hypeReward,
      ranking,
      tier: tierFor(ranking, input.hype),
    };
  });
}

// ---------------------------------------------------------------------------
// Can this career be booked at all?
// ---------------------------------------------------------------------------
//
// THE BUG THIS CLOSES. §16.3 row 9's two empty states — the fight cap and an
// unhealed injury — lived in `OffersScreen`'s render and nowhere else. But
// `ScoutScreen` derives the SAME slate independently, and its "Take this fight"
// button calls `newActiveBout` directly, so `#/scout/3` booked a fight the
// slate had just refused. A player reaches it without typing anything: scout an
// opponent, fight, come back injured, press Back twice.
//
// Measured rather than argued: a career with a 25-fight record showed no
// "Take the fight" on `#/offers` and booked a **26th fight** from `#/scout/3`,
// past `maxCareerFights` — the cap `checkRetirement` depends on to end a run.
//
// The fix is not a second copy of the check in `ScoutScreen`. Two screens
// asking the same question two ways is how this happened; a third would be the
// same mistake with better odds. This is the one answer, and `resolveRoute`
// consumes it so the illegal screen never mounts at all — §16.3's "the route is
// derived, never trusted", which is the rule that already makes a bad `:i`
// impossible rather than merely handled.

/** Why no bout can be accepted, or null when one can. */
export type BookingBlock =
  | { reason: 'fight-cap'; fights: number }
  | { reason: 'injury'; injury: Injury };

/**
 * The single decision behind both of §16.3 row 9's empty states.
 *
 * Pure and total. `null` means the slate is open; anything else is the reason
 * it is not, in enough detail for a screen to say how long and what fixes it.
 *
 * The cap is checked FIRST because it is permanent and an injury is not: a
 * fighter who is both at the cap and hurt should be told the run is over, not
 * sent to camp to heal for a fight that will never be offered.
 */
export function bookingBlock(career: Pick<CareerState, 'player'>): BookingBlock | null {
  const player = career.player;
  if (player === null) return null;

  const fights = player.record.wins + player.record.losses + player.record.draws;
  if (fights >= balance.maxCareerFights) return { reason: 'fight-cap', fights };

  // The worst carried injury, by how long it has left. A fighter with a hand
  // and a rib is waiting on the rib, and naming the shorter one would
  // understate the wait.
  const injury = player.condition.injuries.reduce<Injury | null>(
    (worst, next) => (worst === null || next.weeksRemaining > worst.weeksRemaining ? next : worst),
    null,
  );
  return injury ? { reason: 'injury', injury } : null;
}
