// weekEvent.ts — Loop 8.4 (§16.3 row 8): the draw that puts §12's 60 events
// into a career.
//
// `events.ts` has had `drawLifeEvent` and `resolveLifeEventChoice` since Loop
// 4.5, and `daily.ts` has laid out an `eventDeckOrder` since Loop 5.1. Neither
// reached a player: `drawLifeEvent` was called only by `buildDailySetup`, whose
// order `CareerScreen` discarded, and `resolveLifeEventChoice` was called by
// nothing at all. Sixty authored events, zero of them in the game. This module
// is the missing middle — it decides WHICH event a given week shows, and it is
// the only new decision the loop makes.
//
// PURE, and pure the way the rest of the career layer is pure: content pools
// and the career come in as arguments, nothing reads a clock, and the draw for
// week N is a function of `(seed, N)` rather than of the weeks before it.

import { formatMoney, formatNumber, t, type MessageKey } from '../i18n';
import type { LifeEvent, LifeEventEffects, LifeEventOption } from '../state/schema';
import type { CareerState } from '../state/store';
import { drawLifeEvent } from './events';
import { isDailySeed } from './daily';
import { careerRng } from './seed';

/**
 * The event a given camp week shows, or null when the week is quiet.
 *
 * Two draws, one rule. §16.3 row 8's empty state is "deck exhausted → nothing
 * this week", and a null return is that state — the screen renders it rather
 * than the caller branching around it.
 *
 * **A daily run replays its precomputed order.** §11's contract is that
 * everyone on the same date gets the same run, and `buildDailySetup` already
 * lays the whole deck out in advance from the date string. Re-drawing here from
 * an `'event'` stream would produce a *different* deterministic order — still
 * reproducible, still wrong, because it would not be the order every other
 * player on that date is seeing. So a daily run indexes into the order it was
 * handed, and `deckOrder` is that hand-off.
 *
 * **A normal run draws from its own `'event'` stream.** §16.2 fixes the purpose
 * list and reserved `'event'` for exactly this; Loop 7.1 added it and nothing
 * had used it until now. Indexing by week rather than by draw count is what
 * makes it addressable: re-deriving week 9's event does not require having
 * drawn weeks 1 through 8, so a reload lands on the same event it left.
 *
 * @param career  the career the week belongs to — its seed and its seen-list
 * @param week    the week being resolved (the week the player just spent)
 * @param pool    the full authored event pool
 * @param deckOrder a daily run's precomputed ids, in order; ignored otherwise
 */
export function drawWeekEvent(
  career: CareerState,
  week: number,
  pool: readonly LifeEvent[],
  deckOrder?: readonly string[],
): LifeEvent | null {
  if (pool.length === 0) return null;

  if (isDailySeed(career.seed) && deckOrder && deckOrder.length > 0) {
    // The deck is a fixed sequence, so a week past its end is a quiet week
    // rather than a wrap-around. `buildDailySetup` lays out one full pass of
    // the pool by default — 60 events against a career of ~25 fights — so this
    // is the honest end of a finite deck, not a limit a player will meet.
    const id = deckOrder[week];
    if (id === undefined) return null;
    // An id the pool does not carry means the deck was built against different
    // content. Falling back to a fresh draw would silently desync this player
    // from everyone else on the date, which is the one thing a daily must not
    // do; a quiet week is the honest answer.
    return pool.find((event) => event.id === id) ?? null;
  }

  // `drawLifeEvent` already owns the no-repeat rule and the reshuffle when the
  // seen-list has consumed the pool, so this does not re-implement either.
  return drawLifeEvent(pool, career.seenEventIds, careerRng(career.seed, 'event', week)).event;
}

/**
 * §16.3's `ChoiceCard` chip — "a labelled choice carrying a consequence chip",
 * and §16.7's word for what belongs on one: "the trade honestly".
 *
 * DERIVED from the option's own effects, never authored beside them. An
 * authored chip is a second source of truth for what a choice does, and the two
 * drift the moment a number is re-tuned — the player would be reading a promise
 * the fold no longer keeps. This reads the effects the fold will actually
 * apply, so a chip cannot be wrong about its own option.
 *
 * The channel names match the meters on camp and the hub exactly. A chip that
 * said "partner" while the bar said "Personal life" would be honest and still
 * unreadable.
 */
const CHANNEL_LABELS: Record<string, MessageKey> = {
  trainingPartners: 'life.bar.trainingPartners',
  partner: 'life.bar.partner',
  sponsors: 'life.bar.sponsors',
  hype: 'life.bar.hype',
  health: 'life.bar.health',
};

/** One effect channel, as it reads on a chip: "Patrocínios +8". */
function chipTerm(label: string, delta: number): string {
  return `${label} ${delta > 0 ? '+' : '\u2212'}${formatNumber(Math.abs(delta))}`;
}

/**
 * Money is the one channel that is not a 0..100 bar, so it is not written like
 * one: a purse effect is currency, and `US$ 1.200` reads as money where `+1200`
 * reads as a bar that has gone off the end of its scale.
 */
function moneyTerm(delta: number): string {
  const amount = formatMoney(Math.abs(delta));
  return `${t('life.bar.purse')} ${delta > 0 ? '+' : '\u2212'}${amount}`;
}

/**
 * Every non-zero effect an option carries, in a fixed order.
 *
 * Fixed rather than object order because JSON key order is an authoring
 * accident: two events that both cost sponsors and pay purse should put those
 * terms in the same place on the card, or the player has to re-read the chip
 * every time instead of scanning it.
 *
 * An option with no effects at all returns "Sem mudança" rather than an empty
 * chip. §16.7's rule is that the cost is "always present, never hidden", and an
 * empty chip reads as a missing chip — as if the game declined to say.
 */
export function consequenceChip(effects: LifeEventEffects): string {
  const terms: string[] = [];
  const bars = effects.lifeBars;
  const label = (channel: string) => t(CHANNEL_LABELS[channel]);
  if (bars?.trainingPartners) terms.push(chipTerm(label('trainingPartners'), bars.trainingPartners));
  if (bars?.partner) terms.push(chipTerm(label('partner'), bars.partner));
  if (bars?.sponsors) terms.push(chipTerm(label('sponsors'), bars.sponsors));
  if (effects.hype) terms.push(chipTerm(label('hype'), effects.hype));
  if (effects.health) terms.push(chipTerm(label('health'), effects.health));
  if (effects.purse) terms.push(moneyTerm(effects.purse));
  return terms.length > 0 ? terms.join(' \u00b7 ') : t('life.noChange');
}

/** The chip for one option — the form the screen actually calls. */
export function optionChip(option: LifeEventOption): string {
  return consequenceChip(option.effects);
}
