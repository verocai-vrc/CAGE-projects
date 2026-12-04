// engine/tier.ts — fight tiers (Loop 9.5). A tier sets how many rounds a bout
// has and, later, how many in-fight prompts each round gets. Pure: reads only
// balance.json.

import { balance } from '../content';
import type { FightTier } from './types';

export type { FightTier } from './types';

/** Rounds in a bout of this tier. */
export function roundsFor(tier: FightTier): number {
  return balance.tiers[tier].promptsPerRound.length;
}

/** In-fight prompts offered in a 1-based round; 0 past the last round. */
export function promptBudget(tier: FightTier, round: number): number {
  return balance.tiers[tier].promptsPerRound[round - 1] ?? 0;
}

/**
 * The tier a booking carries. Main when the opponent is ranked at or better
 * than balance.mainEventMaxRanking, or the player's hype reaches
 * balance.mainEventMinHype; otherwise prelim. Never title in M9.
 */
export function tierFor(opponentRanking: number | null, playerHype: number): FightTier {
  if (opponentRanking !== null && opponentRanking <= balance.mainEventMaxRanking) return 'main';
  if (playerHype >= balance.mainEventMinHype) return 'main';
  return 'prelim';
}
