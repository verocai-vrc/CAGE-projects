// lifeEvents.spec.ts — Loop 8.4's verify, all three clauses:
//
//   "The M4 event pool is reachable in play: a 20-week career surfaces >=15
//    distinct events, none twice. **This currently returns zero** —
//    `drawLifeEvent` is called only by `daily.ts`, whose `eventDeckOrder`
//    `CareerScreen` throws away."
//   "Test: a daily run's event order matches `buildDailySetup`'s precomputed
//    order exactly."
//   "Test: choices move the bars they claim to, and the deck reshuffles rather
//    than running dry."
//
// The first clause is the one that matters, and it is written as the loop states
// it — a count over a simulated career, not a check that a function exists. A
// test that asserted `drawWeekEvent` returns an event would have passed against
// the broken build too, because the break was never in the draw: it was that
// nothing called it. So the career is played here the way `CampScreen` plays it,
// and what is counted is what a player would have seen.

import { describe, expect, it } from 'vitest';
import { amateurMoments } from '../src/content';
import { lifeEvents } from '../src/content/lifeDeck';
import { buildDailySetup } from '../src/career/daily';
import { t } from '../src/i18n';
import { drawWeekEvent, consequenceChip, optionChip } from '../src/career/weekEvent';
import { resolveLifeEventChoice } from '../src/career/events';
import { rollRandomOrigin } from '../src/career/origin';
import { originRng } from '../src/career/seed';
import { startCareer } from '../src/career/progression';
import type { CareerState } from '../src/state/store';
import type { LifeEvent } from '../src/state/schema';

function careerFor(seed: string): CareerState {
  const origin = rollRandomOrigin(amateurMoments, originRng(seed));
  return startCareer(origin, seed, 'player-1', 'Your Fighter');
}

/**
 * Play `weeks` camp weeks the way `CampScreen` does: draw the week's event,
 * take the first option, fold it in, and record the id as seen.
 *
 * The fold and the seen-list write are one step here because they are one step
 * in the screen — `choose` writes both in a single `setCareer`. A helper that
 * did them separately would be testing a sequence the app never runs.
 */
function playWeeks(
  seed: string,
  weeks: number,
  pool: readonly LifeEvent[] = lifeEvents,
  deckOrder?: readonly string[],
): { seen: string[]; career: CareerState } {
  let career = careerFor(seed);
  const seen: string[] = [];
  for (let week = 0; week < weeks; week++) {
    const event = drawWeekEvent(career, week, pool, deckOrder);
    career = { ...career, week: week + 1 };
    if (!event) continue;
    seen.push(event.id);
    career = {
      ...resolveLifeEventChoice(career, event.options[0]),
      week: week + 1,
      seenEventIds: [...career.seenEventIds, event.id],
    };
  }
  return { seen, career };
}

// The headline. Before this loop the answer was zero for every seed, because the
// only caller of `drawLifeEvent` was `buildDailySetup` and the order it produced
// was discarded by the hub.
describe('§12 — the event pool is reachable in play', () => {
  it('a 20-week career surfaces at least 15 distinct events', () => {
    const { seen } = playWeeks('LIFESEED01', 20);
    expect(new Set(seen).size).toBeGreaterThanOrEqual(15);
  });

  it('none of them repeat', () => {
    const { seen } = playWeeks('LIFESEED01', 20);
    expect(new Set(seen).size).toBe(seen.length);
  });

  // Not one seed's luck: the claim is about the deck, so it holds across seeds.
  it('holds across seeds, not just the one the loop was written against', () => {
    for (const seed of ['AAAAAAAAAA', 'BBBBBBBBBB', 'CCCCCCCCCC', 'ZZZZZZZZZZ']) {
      const { seen } = playWeeks(seed, 20);
      expect(new Set(seen).size).toBeGreaterThanOrEqual(15);
      expect(new Set(seen).size).toBe(seen.length);
    }
  });

  // The regression guard for the bug this loop fixed, stated as the loop states
  // it. If a future change unhooks the draw from camp again, this is what says so.
  it('the count is not zero, which is what it was before this loop', () => {
    expect(playWeeks('LIFESEED01', 20).seen.length).toBeGreaterThan(0);
  });
});

// §16.2/§11: everyone on the same date plays the same run.
describe("§11 — a daily run's event order is buildDailySetup's, exactly", () => {
  const date = '2026-08-26';

  it('matches the precomputed order, week for week', () => {
    const { eventDeckOrder } = buildDailySetup(date, amateurMoments, lifeEvents);
    const { seen } = playWeeks(date, 20, lifeEvents, eventDeckOrder);
    expect(seen).toEqual(eventDeckOrder.slice(0, 20));
  });

  // The reason `drawWeekEvent` branches on the seed rather than on a flag: a
  // daily must not fall through to the `'event'` stream, which would be
  // deterministic and still be a different order from every other player's.
  it('a daily does NOT use the career event stream', () => {
    const { eventDeckOrder } = buildDailySetup(date, amateurMoments, lifeEvents);
    const withDeck = playWeeks(date, 12, lifeEvents, eventDeckOrder).seen;
    const withoutDeck = playWeeks(date, 12, lifeEvents, undefined).seen;
    expect(withDeck).not.toEqual(withoutDeck);
  });

  it('two players on the same date see the same events', () => {
    const { eventDeckOrder } = buildDailySetup(date, amateurMoments, lifeEvents);
    expect(playWeeks(date, 20, lifeEvents, eventDeckOrder).seen).toEqual(
      playWeeks(date, 20, lifeEvents, eventDeckOrder).seen,
    );
  });

  it('a different date is a different run', () => {
    const a = buildDailySetup('2026-08-26', amateurMoments, lifeEvents).eventDeckOrder;
    const b = buildDailySetup('2026-08-27', amateurMoments, lifeEvents).eventDeckOrder;
    expect(a).not.toEqual(b);
  });

  // A normal run is addressable by week (§16.2's `(seed, purpose, index)`), so
  // week 9 re-derives without replaying weeks 1-8. That is what makes a reload
  // land on the event it left rather than on the next one.
  it("a normal run's week is re-derivable without replaying the weeks before it", () => {
    const career = careerFor('ADDRESSABLE');
    const first = drawWeekEvent(career, 9, lifeEvents);
    const again = drawWeekEvent(career, 9, lifeEvents);
    expect(again?.id).toBe(first?.id);
  });
});

// "choices move the bars they claim to" — and the chip is what does the
// claiming, so this checks the chip against the fold rather than checking the
// fold against itself.
describe('§8.3 — choices move the bars they claim to', () => {
  it('every option in the pool moves exactly what its chip says', () => {
    for (const event of lifeEvents) {
      for (const option of event.options) {
        const before = careerFor('BARSEED001');
        const after = resolveLifeEventChoice(before, option);
        const effects = option.effects;

        // Each channel, against the fold's actual result. Clamping is why this
        // compares to a clamped expectation rather than to a raw sum.
        const clamp = (v: number) => Math.max(0, Math.min(100, v));
        expect(after.lifeBars.trainingPartners).toBe(
          clamp(before.lifeBars.trainingPartners + (effects.lifeBars?.trainingPartners ?? 0)),
        );
        expect(after.lifeBars.partner).toBe(
          clamp(before.lifeBars.partner + (effects.lifeBars?.partner ?? 0)),
        );
        expect(after.lifeBars.sponsors).toBe(
          clamp(before.lifeBars.sponsors + (effects.lifeBars?.sponsors ?? 0)),
        );
        expect(after.hype).toBe(clamp(before.hype + (effects.hype ?? 0)));
        expect(after.purse).toBe(Math.max(0, before.purse + (effects.purse ?? 0)));
      }
    }
  });

  // The chip is DERIVED from the effects, so it cannot claim a channel the fold
  // does not touch. This is the honesty check §16.7 asks for.
  it('a chip names every channel its option moves, and no others', () => {
    for (const event of lifeEvents) {
      for (const option of event.options) {
        const chip = optionChip(option);
        const e = option.effects;
        expect(chip.includes(t('life.bar.trainingPartners'))).toBe(Boolean(e.lifeBars?.trainingPartners));
        expect(chip.includes(t('life.bar.partner'))).toBe(Boolean(e.lifeBars?.partner));
        expect(chip.includes(t('life.bar.sponsors'))).toBe(Boolean(e.lifeBars?.sponsors));
        expect(chip.includes(t('life.bar.hype'))).toBe(Boolean(e.hype));
        expect(chip.includes(t('life.bar.health'))).toBe(Boolean(e.health));
        expect(chip.includes(t('life.bar.purse'))).toBe(Boolean(e.purse));
      }
    }
  });

  it('a chip is never empty — §16.7: the cost is always present, never hidden', () => {
    for (const event of lifeEvents) {
      for (const option of event.options) {
        expect(optionChip(option).length).toBeGreaterThan(0);
      }
    }
  });

  it('an option that changes nothing says so rather than rendering a blank chip', () => {
    expect(consequenceChip({})).toBe(t('life.noChange'));
  });

  it('a negative uses a real minus sign, not a hyphen', () => {
    expect(consequenceChip({ hype: -5 })).toBe(`${t('life.bar.hype')} −5`);
    expect(consequenceChip({ hype: 5 })).toBe(`${t('life.bar.hype')} +5`);
  });

  it('money reads as money, not as a bar', () => {
    expect(consequenceChip({ purse: 1200 })).toBe('Bolsa +US$ 1.200');
    expect(consequenceChip({ purse: -800 })).toBe('Bolsa −US$ 800');
  });
});

// "the deck reshuffles rather than running dry".
describe('§12 — the deck reshuffles rather than running dry', () => {
  // A tiny pool, so exhaustion is reachable in a test rather than after 60 weeks.
  const smallPool = lifeEvents.slice(0, 3);

  it('keeps drawing after every event in the pool has been seen', () => {
    const { seen } = playWeeks('RESHUFFLE1', 9, smallPool);
    expect(seen.length).toBe(9);
  });

  it('draws every event once before it repeats any', () => {
    const { seen } = playWeeks('RESHUFFLE1', 3, smallPool);
    expect(new Set(seen).size).toBe(3);
  });

  it('never returns null while the pool has events, however long the career', () => {
    let career = careerFor('LONGRUN001');
    for (let week = 0; week < 40; week++) {
      const event = drawWeekEvent(career, week, smallPool);
      expect(event).not.toBeNull();
      career = { ...career, seenEventIds: [...career.seenEventIds, event!.id] };
    }
  });

  // §16.3 row 8's empty state has exactly one cause, and it is not a long career:
  // a daily deck that has run past its end.
  it("a daily past the end of its deck is a quiet week, not a wrap-around", () => {
    const career = careerFor('2026-08-26');
    expect(drawWeekEvent(career, 3, lifeEvents, ['a', 'b', 'c'])).toBeNull();
  });

  it('an empty pool is a quiet week rather than a crash', () => {
    expect(drawWeekEvent(careerFor('EMPTYPOOL1'), 0, [])).toBeNull();
  });

  // A daily whose deck names an id the pool does not carry: content changed under
  // a saved run. A fresh draw would desync this player from everyone else on the
  // date, so the honest answer is the quiet week.
  it('a daily deck naming an unknown id is a quiet week, not a resync', () => {
    const career = careerFor('2026-08-26');
    expect(drawWeekEvent(career, 0, lifeEvents, ['no-such-event'])).toBeNull();
  });
});

// The persistence claim this loop rests on: a required field was added to
// CareerState without bumping SAVE_VERSION, because `.default([])` backfills.
describe('§16.2 — seenEventIds was added without discarding every save', () => {
  it('a v10-shaped career with no seenEventIds still validates, and backfills empty', async () => {
    const { CareerStateSchema } = await import('../src/state/schema');
    const career = careerFor('BACKFILL01');
    const withoutField: Record<string, unknown> = { ...career };
    delete withoutField.seenEventIds;

    const parsed = CareerStateSchema.safeParse(withoutField);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.seenEventIds).toEqual([]);
  });
});
