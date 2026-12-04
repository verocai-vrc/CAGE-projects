import { describe, expect, it } from 'vitest';
import { buildDailySetup, dailyOrigin } from '../src/career/daily';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { amateurMoments } from '../src/content';
import { lifeEvents } from '../src/content/lifeDeck';
import { OriginSchema } from '../src/state/schema';

describe('buildDailySetup', () => {
  it('is byte-identical for the same date string run twice', () => {
    const first = buildDailySetup('2026-08-15', amateurMoments, lifeEvents);
    const second = buildDailySetup('2026-08-15', amateurMoments, lifeEvents);
    expect(first).toEqual(second);
  });

  it('produces a schema-valid Origin', () => {
    const { origin } = buildDailySetup('2026-08-15', amateurMoments, lifeEvents);
    expect(OriginSchema.safeParse(origin).success).toBe(true);
  });

  it('produces an event deck order drawing every pool event exactly once by default', () => {
    const { eventDeckOrder } = buildDailySetup('2026-08-15', amateurMoments, lifeEvents);
    expect(eventDeckOrder).toHaveLength(lifeEvents.length);
    expect(new Set(eventDeckOrder).size).toBe(lifeEvents.length);
  });

  it('different date strings produce different prospects and different deck orders', () => {
    const dates = ['2026-08-15', '2026-08-16', '2027-01-01', '2030-12-31'];
    const setups = dates.map((d) => buildDailySetup(d, amateurMoments, lifeEvents));

    const distinctStatDeltas = new Set(setups.map((s) => JSON.stringify(s.origin.statDeltas)));
    const distinctDeckOrders = new Set(setups.map((s) => s.eventDeckOrder.join(',')));
    expect(distinctStatDeltas.size).toBeGreaterThan(1);
    expect(distinctDeckOrders.size).toBeGreaterThan(1);
  });

  it('respects a custom deckSize, wrapping the seen-list once the pool is exhausted', () => {
    const bigDeck = buildDailySetup('2026-08-15', amateurMoments, lifeEvents, lifeEvents.length + 5);
    expect(bigDeck.eventDeckOrder).toHaveLength(lifeEvents.length + 5);
  });
});

// DESIGN.md §15.9's structural cut: the life deck left first paint. Two things
// make that true, and each is asserted rather than trusted.
describe('the life deck stays out of first paint', () => {
  it('dailyOrigin is the same prospect buildDailySetup rolls — the deck is not needed to start a daily', () => {
    for (const date of ['2026-08-15', '2026-12-04', '2027-02-28', '2030-12-31']) {
      expect(dailyOrigin(date, amateurMoments)).toEqual(buildDailySetup(date, amateurMoments, lifeEvents).origin);
    }
  });

  it('only LifeScreen (a deferred route) imports content/lifeDeck — nothing eager, and not the barrel', () => {
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && /(?:from|import\()\s*'[^']*(?:\/lifeDeck|events\/life\.json)'/.test(readFileSync(path, 'utf8'))) {
          importers.push(path.replace(/\\/g, '/'));
        }
      }
    };
    walk('src');
    expect(importers.sort()).toEqual(['src/content/lifeDeck.ts', 'src/ui/screens/LifeScreen.tsx']);
    // ...and LifeScreen fetches it rather than bundling it: a dynamic import, never a static one.
    const life = readFileSync('src/ui/screens/LifeScreen.tsx', 'utf8');
    expect(life).toMatch(/import\('\.\.\/\.\.\/content\/lifeDeck'\)/);
    expect(life).not.toMatch(/from '[^']*lifeDeck'/);
  });
});

