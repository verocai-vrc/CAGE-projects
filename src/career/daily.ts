// daily.ts — Loop 5.1: seeded daily run (DESIGN.md §8.5, §11). Everyone on
// the same date gets the same prospect + event deck. A single RNG derived
// from the date string is threaded through both origin.ts's skip-path
// generator and events.ts's deck draw, in that fixed order, so the whole
// setup collapses to one reproducible function of the date alone — no
// separate seed for each part.

import { mulberry32, seedFromString, type RNG } from '../engine';
import type { Origin } from '../engine/types';
import type { AmateurMoment, LifeEvent } from '../state/schema';
import { drawLifeEvent } from './events';
import { rollRandomOrigin } from './origin';

export function dailyRng(dateString: string): RNG {
  return mulberry32(seedFromString(dateString));
}

/**
 * Today's date as `YYYY-MM-DD`, in the player's own local calendar rather than
 * UTC — §11's daily challenge is meant to turn over at their midnight.
 *
 * **This is the only clock read in the entire codebase**, and Loop 7.1 moved it
 * here from CareerScreen so that it is one named, exempt place rather than an
 * inline `new Date()` somewhere in the UI. §16.2 removed every other one: a
 * career's draws derive from its seed (career/seed.ts), never from the time it
 * happened to be played. tests/seed.spec.ts enforces that structurally, and
 * exempts exactly this function.
 */
export function todayDateString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/**
 * The daily's prospect alone — the first draw on the date's stream, so it is
 * identical to `buildDailySetup(...).origin` by construction (tests/daily.spec.ts
 * asserts it). It exists so a daily can START without the life-event deck, which
 * is a deferred chunk (content/lifeDeck.ts) that `#/new` must not pull into
 * first paint.
 */
export function dailyOrigin(dateString: string, moments: readonly AmateurMoment[]): Origin {
  return rollRandomOrigin(moments, dailyRng(dateString));
}

export interface DailySetup {
  origin: Origin;
  eventDeckOrder: string[]; // LifeEvent ids, in draw order
}

// Pure given the content pools: derives the day's origin and lays out the
// full event-deck draw order in advance. `deckSize` defaults to one full
// pass of the pool (deck-of-cards semantics: draw every card once before any
// repeat) — comfortably more than a single run's camp weeks will consume.
export function buildDailySetup(
  dateString: string,
  moments: readonly AmateurMoment[],
  eventPool: readonly LifeEvent[],
  deckSize: number = eventPool.length,
): DailySetup {
  // Origin first, deck second, on ONE stream — `dailyOrigin` depends on this order.
  const rng = dailyRng(dateString);
  const origin = rollRandomOrigin(moments, rng);

  const eventDeckOrder: string[] = [];
  let seenEventIds: string[] = [];
  for (let i = 0; i < deckSize; i++) {
    const draw = drawLifeEvent(eventPool, seenEventIds, rng);
    eventDeckOrder.push(draw.event.id);
    seenEventIds = draw.seenEventIds;
  }

  return { origin, eventDeckOrder };
}

/**
 * Is this career a daily run? — Loop 8.3 (§16.3's "the daily run is a stamp").
 *
 * Derived from the seed, and deliberately NOT a flag on `CareerState`. A stored
 * `daily: boolean` would be a second source of truth for something the seed
 * already says, and it would cost a `SAVE_VERSION` bump — every player's career
 * discarded — to record a fact that was already in the save.
 *
 * The two seed shapes cannot collide, and that is a property of the alphabet
 * rather than a coincidence worth re-checking by eye: `rollCareerSeed` draws
 * from a base32 set with no `0`, `1`, `I`, `L`, `O` and no punctuation, so a
 * rolled seed can never contain a hyphen. A daily seed is `todayDateString`'s
 * `YYYY-MM-DD` and always does. tests/newrun.spec.ts asserts both halves against
 * the real generator rather than against this comment — 2,000 rolled seeds, none
 * of which may read as a daily.
 *
 * The regex is anchored and shape-checked rather than merely "contains a dash":
 * the string is shown to the player under a `DAILY ·` stamp, so a malformed seed
 * that happened to carry a hyphen should read as a normal run, not as a daily
 * for a date that does not exist.
 */
const DAILY_SEED = /^\d{4}-\d{2}-\d{2}$/;

export function isDailySeed(seed: string): boolean {
  return DAILY_SEED.test(seed);
}
