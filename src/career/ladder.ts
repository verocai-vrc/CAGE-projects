// ladder.ts — Loop 8.6 (§16.3 row 13): the ~15-to-title ladder, made visible.
//
// §4: "Single weight class in v1. A ranking ladder from ~#15 to the title."
// That sentence has been true of `CareerState.ranking` since Loop 3.4 — an
// integer where 1 is the champion — and false of everything a player could see.
// The number appeared on the hub and on the aftermath screen as a bare `#7`
// with nothing above or below it, so "fighting up the ladder" was a phrase in
// the offers copy rather than a place with rungs in it.
//
// ---------------------------------------------------------------------------
// The bug this screen found, and why it belongs here rather than in the screen
// ---------------------------------------------------------------------------
//
// `nextRanking` (career/progression.ts) moves a loss DOWN by
// `rankingMoveOnLoss` with no floor: a #15 who loses becomes #17, and a #17 who
// loses becomes #19. The ladder is fifteen rungs deep. Nothing has ever
// rendered a rung, so nothing has ever had to answer "where is #17", and the
// career carried a position off the bottom of its own ladder for as long as the
// player kept losing.
//
// `LADDER_DEPTH` is that floor, and `rungsFor` is where a position is turned
// into rows. The fix to `nextRanking` — falling off the bottom returns you to
// unranked, which is what "you are no longer one of the fifteen" means — lives
// in progression.ts, because it is a rule about a career and not about a
// screen. This module is what made it visible.
//
// PURE, and content-free apart from `balance.unrankedEntryRanking`. The ladder
// is derived on every render and stored nowhere: it is a function of one
// integer, and there is nothing about it a save could hold that the ranking
// does not already say.

import type { Fighter } from '../engine';
import type { CareerState } from '../state/store';
import { balance } from '../content';
import { opponentAt } from './offers';

/**
 * How deep the ladder goes. §4's "~#15 to the title", read off the same balance
 * value the entry rung uses: an unranked fighter who wins enters at
 * `unrankedEntryRanking`, so that IS the bottom rung by construction. Deriving
 * it rather than restating it means the two cannot drift — a designer who moves
 * the entry rung moves the ladder with it.
 */
export const LADDER_DEPTH = balance.unrankedEntryRanking;

/** One rung, as a screen wants to read it. */
export interface Rung {
  /** 1 is the champion. */
  ranking: number;
  /** The fighter standing on it — the player, or a derived contender. */
  fighter: Fighter;
  /** This rung is the player's. */
  isPlayer: boolean;
}

/**
 * The fighter occupying a rung the player is not standing on.
 *
 * Derived from the career seed, exactly like a slate opponent and through the
 * same generator, so a contender at #4 has the record of a #4 (Loop 7.4's
 * `drawRecord` scales with ladder position) and the same face every time the
 * player opens the screen. The ladder is furniture in the world, not a fresh
 * roll per visit.
 *
 * It is indexed on a stream of its own — `${seed}:ladder` — rather than sharing
 * the `opponent` stream the slate draws from. Sharing it would mean the man at
 * #4 and the fourth offer of some bout were the same draw, so a slate that
 * changed size would silently repopulate the ladder. `boutIndex: 0` is a
 * constant here on purpose: a contender is not attached to a bout, and the
 * ladder must not reshuffle every time the player fights.
 */
function contenderAt(careerSeed: string, ranking: number, weightClass: Fighter['weightClass']): Fighter {
  return opponentAt(`${careerSeed}:ladder`, 0, ranking, weightClass, ranking);
}

/**
 * The whole ladder, champion first, with the player's rung marked.
 *
 * An unranked player gets the ladder with NO rung marked — which is the honest
 * picture, and is what makes §16.3 row 13's empty state ("you are not ranked
 * yet" + what ranks you) a statement about the player rather than an empty
 * screen. The ladder exists whether or not the player is on it; that is the
 * point of showing it to someone who is not.
 *
 * A player ranked past the bottom rung cannot happen once `nextRanking` has its
 * floor, but this is total anyway: a position outside 1..LADDER_DEPTH marks no
 * rung rather than throwing, because a screen must render whatever a save hands
 * it.
 */
export function rungsFor(career: CareerState): Rung[] {
  const player = career.player;
  if (player === null) return [];

  return Array.from({ length: LADDER_DEPTH }, (_, i) => {
    const ranking = i + 1;
    const isPlayer = career.ranking === ranking;
    return {
      ranking,
      isPlayer,
      fighter: isPlayer ? player : contenderAt(career.seed, ranking, player.weightClass),
    };
  });
}

/**
 * How many wins from here to the belt, at `rankingMoveOnWin` a win.
 *
 * The one number that turns a list of rungs into a goal. Null for an unranked
 * player, because the answer for them is not a count of wins — it is the one
 * win that puts them on the ladder at all, which the empty state says in words.
 */
export function winsToTitle(ranking: number | null): number | null {
  if (ranking === null) return null;
  if (ranking <= 1) return 0;
  return Math.ceil((ranking - 1) / balance.rankingMoveOnWin);
}
