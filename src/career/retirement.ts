// retirement.ts — Loop 8.7 (DESIGN.md §8.5): the end of a run, as a fact the
// career can be asked for rather than a boolean it happens to carry.
//
// §8.5 promises a career card. Loop 3.5 built one, Loop 5.2 gave it share text
// and Loop 6.11 gave it the debut/retirement face pair — so by 8.7 everything
// on the CARD existed. What did not exist was the flow into it: the run ended,
// `retired` flipped to true, and the aftermath said "That was the last one."
// with no statement of what "it" was. A career that ends without saying why is
// a card about a fighter the player cannot account for.
//
// Two things live here.
//
// 1. THE REASON, DERIVED. `career.retired` is one bit and the two conditions
//    that set it are still readable off the finished career — the record does
//    not change after the last bout and neither does `condition.health`. So the
//    reason is recomputed on demand rather than stored, for exactly the reason
//    the post-8.6 review gave when it deleted `gymTaken`: "session state that
//    duplicates career state is a bug with a delay on it", and a persisted
//    reason is the same bug with a save format attached. Nothing is added to
//    the envelope and `SAVE_VERSION` does not move.
//
// 2. THE BEAT. One sentence, chosen by the reason, read at the moment the run
//    ends (`#/aftermath`) and again on the artifact (`#/card`). One source, so
//    the thing the player was told and the thing the card says cannot disagree.
//
// PURE. No store read, no clock, no RNG — the same career always retires the
// same way, which is what lets the daily challenge produce the same card for
// everyone who plays it out.

import type { CareerState } from '../state/store';

/**
 * Why a career ended.
 *
 *   'fights' — the licence ran out: `maxCareerFights` bouts are on the record.
 *   'wear'   — `condition.health` fell to `retirementHealthFloor`.
 *
 * §8.5 has always described both ("enough fights to have had a full run, or
 * accumulated wear has broken them down"), and until this loop only the first
 * could ever happen — see `boutHealthCost` in progression.ts for the half that
 * was missing.
 */
export type RetirementReason = 'fights' | 'wear';

/** The two constants that decide it. `ProgressionBalance` extends this. */
export interface RetirementBalance {
  maxCareerFights: number;
  retirementHealthFloor: number;
}

/**
 * The reason this career is over, or null while it is still running.
 *
 * WEAR IS CHECKED FIRST, and the order is the answer to "what if both are
 * true on the same night". A fighter under the health floor is done whatever
 * the licence says; the fight cap is the ceiling for a fighter who is still
 * standing. Checking the cap first would file every broken fighter who made it
 * to twenty-five under "ran the full course", which is the one reading of that
 * career nobody in it would recognise.
 *
 * The trailing `career.retired` clause is not a third reason. It keeps this
 * function total for a career that is already retired under a balance file
 * whose numbers have since moved — the run is over, and a card with no sentence
 * on it would be worse than one that calls it a full run.
 */
export function retirementReason(
  career: CareerState,
  balance: RetirementBalance,
): RetirementReason | null {
  const player = career.player;
  if (player === null) return null;
  if (player.condition.health <= balance.retirementHealthFloor) return 'wear';
  const { wins, losses, draws } = player.record;
  if (wins + losses + draws >= balance.maxCareerFights) return 'fights';
  return career.retired ? 'fights' : null;
}

/**
 * The line the career ends on.
 *
 * Written flat, in the game's own voice, and NOT congratulatory: §15.1 puts the
 * File in the register of paperwork, and a licence expiring is paperwork. The
 * fight count is interpolated rather than spelled out so the sentence stays
 * true if `maxCareerFights` moves, and so a wear retirement at fourteen fights
 * reads as the short career it was.
 */
export function retirementBeat(reason: RetirementReason, fights: number): string {
  return reason === 'wear'
    ? `The medicals came back the way the room already knew they would, ${fights} fights in. Nobody renews a licence out of sentiment.`
    : `${fights} fights, and the licence runs out with the last of them. Nobody in this business gets an extra one on request.`;
}
