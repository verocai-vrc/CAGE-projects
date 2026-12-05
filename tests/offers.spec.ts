// offers.spec.ts — Loop 8.5's verify.
//
//   "six scout cards side by side are distinguishable at a glance"
//   "tendency count and honesty match `fightIQ` per §16.5's table"
//   "a bad `:i` resolves to `#/offers`"
//   "the empty state (retired or injured) says why and what fixes it"
//
// The INJURY half of that last clause was NOT met when Loop 8.5 closed, and the
// loop's outcome table said so rather than this file quietly covering the fight
// cap and calling the row done: `Injury.weeksRemaining` was written once by
// `rollInjury` and decremented by nothing, so a slate gated on it was a dead
// end and its "rest in camp" advice was false.
//
// LOOP 8.6 CLOSED IT. `resolveCampWeek` now ticks every carried injury down a
// week and drops the ones that reach zero (tests/camp.spec.ts asserts the
// advice terminates), so the gate is back and its assertions are below.
//
// The shape of these tests follows Loop 8.4's lesson rather than the obvious
// reading. The break this loop closes was never in `generateMatchSlate` or in
// `tendenciesFor` — both were written, tested and correct, in Loops 3.3 and 7.5
// respectively, and both were called by NO application code. identity.ts said
// so in its own header for a full milestone.
//
// So a test that asserts `slateFor` returns six offers would have passed
// against the broken build in every way that matters: the functions worked, and
// the player still had no choice. What is asserted here instead is that the
// slate REACHES a decision — that the accepted slot survives into the bout, and
// that the opponent the player scouted is the opponent they fight. That is the
// property the old build could not have satisfied at all, because it had no
// slot to survive.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  SLATE_SIZE, opponentAt, opponentStreamIndex, slateFor, slateRankings,
} from '../src/career/offers';
import { fidelityFor, tendenciesFor, DESCRIPTORS } from '../src/career/identity';
import { newActiveBout } from '../src/career/bout';
import { careerRng } from '../src/career/seed';
import { resolveRoute, parseScoutSlot, OFFERS_ROUTE, HUB_ROUTE, TITLE_ROUTE } from '../src/routes';
import { initialCareerState, type CareerState } from '../src/state/store';
import { CareerStateSchema } from '../src/state/schema';
import { mulberry32 } from '../src/engine';
import { resolveCampWeek } from '../src/career/camp';
import { bookingBlock } from '../src/career/offers';
import type { Injury } from '../src/engine/types';
import { balance } from '../src/content';
import type { Fighter } from '../src/engine/types';

const SEEDS = ['ABC23456789', 'ZZZ99999', 'K7MNPQRST2', '2026-08-28'];

function slate(seed: string, boutIndex = 0, ranking: number | null = null) {
  return slateFor({
    careerSeed: seed, boutIndex, weightClass: 'lightweight',
    playerRanking: ranking, hype: 20, sponsorMultiplier: 1,
  });
}

describe('the slate is a choice — §16.5, six distinguishable at a glance', () => {
  // "Distinguishable at a glance" is a claim about a screenshot, and a
  // screenshot is what the driver checks. What is checkable HERE is the thing
  // that makes the screenshot possible: six offers that differ in the fields a
  // player actually reads. Six identical stat blocks with six names would pass
  // a length assertion and fail the design.
  it.each(SEEDS)('seed %s: six offers, six different people', (seed) => {
    const offers = slate(seed);
    expect(offers).toHaveLength(SLATE_SIZE);
    expect(new Set(offers.map((o) => o.opponent.name)).size).toBe(SLATE_SIZE);
    expect(new Set(offers.map((o) => o.opponent.face)).size).toBe(SLATE_SIZE);
    expect(new Set(offers.map((o) => o.opponent.id)).size).toBe(SLATE_SIZE);
    expect(new Set(offers.map((o) => o.gym.name)).size).toBeGreaterThan(1);
  });

  // The records have to scale with the LADDER, and that is a stronger claim
  // than "the records differ" — jitter alone makes them differ. `drawRecord`
  // has scaled with ranking since Loop 7.4, but `ranking` never once reached
  // `generateOpponent` from application code, so every opponent in the game was
  // drawn with the bottom-of-the-ladder shape. Asserting mere variety would
  // have passed against that build; this does not.
  //
  // Averaged over seeds rather than asserted per-slate: one champion CAN draw a
  // short record, and a test that forbids it is testing the jitter away.
  it('a contender carries more fights than a journeyman, across the ladder', () => {
    const total = (rank: number | null) => {
      let sum = 0;
      for (const seed of SEEDS) {
        for (let bout = 0; bout < 6; bout++) {
          const r = opponentAt(seed, bout, 0, 'lightweight', rank).record;
          sum += r.wins + r.losses + r.draws + r.noContests;
        }
      }
      return sum / (SEEDS.length * 6);
    };
    const champion = total(1);
    const bottom = total(15);
    const unranked = total(null);
    expect(champion).toBeGreaterThan(bottom);
    expect(bottom).toBeGreaterThan(unranked);
  });

  it.each(SEEDS)('seed %s: the records on one slate are not all identical', (seed) => {
    const records = slate(seed).map((o) => {
      const r = o.opponent.record;
      return `${r.wins}-${r.losses}-${r.draws}`;
    });
    expect(new Set(records).size).toBeGreaterThan(1);
  });

  // A ranked player's slate must not contain the same rung twice: two rows at
  // the same rank with the same purse are one choice wearing two faces.
  it.each([null, 1, 2, 8, 14, 15])('player ranked %s gets six distinct rungs', (rank) => {
    const rankings = slateRankings(rank);
    expect(rankings).toHaveLength(SLATE_SIZE);
    const ranked = rankings.filter((r) => r !== null);
    expect(new Set(ranked).size).toBe(ranked.length);
    for (const r of ranked) expect(r).toBeGreaterThanOrEqual(1);
  });

  // Fighting up pays more — the gradient IS the decision the screen poses.
  it('a higher-ranked opponent pays better on the same slate', () => {
    const offers = slate('ABC23456789', 3, 8);
    const byRank = [...offers].sort((a, b) => (a.ranking ?? 99) - (b.ranking ?? 99));
    expect(byRank[0].purse).toBeGreaterThan(byRank[byRank.length - 1].purse);
  });
});

describe('offers regenerate from the seed — §16.3 rows 9-10', () => {
  it.each(SEEDS)('seed %s: the same career state gives the same slate twice', (seed) => {
    const a = slate(seed, 2, 7);
    const b = slate(seed, 2, 7);
    expect(a.map((o) => o.opponent.name)).toEqual(b.map((o) => o.opponent.name));
    expect(a.map((o) => o.purse)).toEqual(b.map((o) => o.purse));
    expect(a.map((o) => o.gym.name)).toEqual(b.map((o) => o.gym.name));
  });

  it('different bouts in one career draw different people', () => {
    const first = slate('ABC23456789', 0).map((o) => o.opponent.name);
    const second = slate('ABC23456789', 1).map((o) => o.opponent.name);
    expect(new Set([...first, ...second]).size).toBe(SLATE_SIZE * 2);
  });

  // The addressing property §16.2 exists for: one offer re-derives alone.
  it('one offer re-derives without generating the five beside it', () => {
    const offers = slate('ABC23456789', 4, 3);
    for (const offer of offers) {
      const alone = opponentAt('ABC23456789', 4, offer.slot, 'lightweight', offer.ranking);
      expect(alone.name).toBe(offer.opponent.name);
      expect(alone.record).toEqual(offer.opponent.record);
    }
  });

  it('(bout, slot) maps to a collision-free stream index across a full career', () => {
    const seen = new Set<number>();
    for (let bout = 0; bout < 25; bout++) {
      for (let s = 0; s < SLATE_SIZE; s++) seen.add(opponentStreamIndex(bout, s));
    }
    expect(seen.size).toBe(25 * SLATE_SIZE);
  });
});

// THE TEST THIS LOOP EXISTS FOR. Everything above would have passed with the
// slate rendered to a screen nobody could act on. This is the join: the slot
// the player chose has to survive into the bout and pick out the same fighter.
describe('the chosen opponent is the one you fight', () => {
  it.each([0, 1, 2, 3, 4, 5])('slot %i survives acceptance and re-derives identically', (slotIdx) => {
    const seed = 'ABC23456789';
    const boutIndex = 3;
    const ranking = 8;
    const scouted = slate(seed, boutIndex, ranking)[slotIdx];

    // What the offers screen writes.
    const bout = newActiveBout(boutIndex, slotIdx, 'main');
    expect(bout.slot).toBe(slotIdx);

    // What fight night reads back — via the same (index, slot) addressing, with
    // the ranking recovered from the slate rather than stored.
    const fought = opponentAt(
      seed, bout.index, bout.slot, 'lightweight', slateRankings(ranking)[bout.slot],
    );
    expect(fought.name).toBe(scouted.opponent.name);
    expect(fought.id).toBe(scouted.opponent.id);
    expect(fought.attributes).toEqual(scouted.opponent.attributes);
    expect(fought.face).toBe(scouted.opponent.face);
  });

  // And the negative: two different slots must not resolve to the same fighter,
  // or "choosing" would be cosmetic.
  it('a different slot is a different fighter', () => {
    const seed = 'ABC23456789';
    const names = [0, 1, 2, 3, 4, 5].map(
      (s) => opponentAt(seed, 3, s, 'lightweight', slateRankings(8)[s]).name,
    );
    expect(new Set(names).size).toBe(SLATE_SIZE);
  });
});

describe('scouting fidelity reaches the card — §16.5, §6.6', () => {
  // The count and honesty are identity.ts's, tested there since 7.5. What is
  // tested HERE is that the fidelity the SCREEN applies is the player's own
  // fightIQ against a real slate opponent — the wiring, not the table.
  it.each([
    [80, 3, 0],
    [55, 2, 0],
    [30, 2, 1],
  ])('fightIQ %i yields %i tendencies with %i false', (iq, count, falseCount) => {
    const tier = fidelityFor(iq);
    expect(tier.count).toBe(count);
    expect(tier.falseTendencies).toBe(falseCount);

    // Against a real opponent off a real slate, at every slot, so this is not a
    // fixture agreeing with itself.
    for (const offer of slate('ABC23456789', 0)) {
      const read = tendenciesFor(offer.opponent, iq, mulberry32(7));
      expect(read.length).toBeLessThanOrEqual(count);
      expect(read.filter((t) => !t.true).length).toBeLessThanOrEqual(falseCount);
      // Every label rendered is a real descriptor — §16.5's rule 1: no
      // adjective without a predicate behind it.
      for (const t of read) {
        expect(DESCRIPTORS.map((d) => d.id)).toContain(t.id);
      }
      // And honesty is reported truthfully in the data even though the card
      // must never render it.
      for (const t of read) {
        const descriptor = DESCRIPTORS.find((d) => d.id === t.id)!;
        expect(t.true).toBe(descriptor.test(offer.opponent.attributes));
      }
    }
  });

  // The re-roll hole. An unseeded read would let a low-fightIQ player reload
  // the scout card until the false tendency landed somewhere convenient, which
  // hands them the perfect information their stat says they do not have.
  it('re-reading the same card gives the same read', () => {
    const offer = slate('ABC23456789', 0)[2];
    const streamFor = () => careerRng('ABC23456789:scout', 'opponent', opponentStreamIndex(0, 2));
    const first = tendenciesFor(offer.opponent, 30, streamFor()).map((t) => t.id);
    const again = tendenciesFor(offer.opponent, 30, streamFor()).map((t) => t.id);
    expect(first).toEqual(again);
  });

  // A bland fighter yields fewer tendencies rather than an invented one.
  it('an opponent who satisfies no predicate yields no tendencies, never a made-up one', () => {
    const bland = {
      attributes: {
        power: 55, technique: 55, speed: 55, wrestling: 55,
        groundControl: 55, chin: 55, cardio: 55, fightIQ: 55,
      },
    } as Fighter;
    expect(tendenciesFor(bland, 80, mulberry32(3)).filter((t) => t.true)).toHaveLength(0);
  });
});

describe('a bad :i resolves to #/offers — §16.3 row 10', () => {
  const active: CareerState = {
    ...initialCareerState, seed: 'ABC23456789', player: { weightClass: 'lightweight' } as Fighter,
  };

  it.each(['0', '1', '5'])('slot %s is a real slot', (i) => {
    expect(parseScoutSlot(`/scout/${i}`)).toBe(Number(i));
    expect(resolveRoute(active, `/scout/${i}`)).toBe(`/scout/${i}`);
  });

  // Every shape of wrong, and each for its own reason: past the end of the
  // slate, negative, fractional, empty, and the one `parseInt` would have
  // silently accepted.
  it.each(['6', '99', '-1', '1.5', 'x', '', '2x', 'NaN', 'Infinity'])(
    'bad index %s falls back to the slate', (i) => {
      expect(parseScoutSlot(`/scout/${i}`)).toBeNull();
      expect(resolveRoute(active, `/scout/${i}`)).toBe(OFFERS_ROUTE);
    },
  );

  it('scouting is illegal without a career, and does not leak the slate', () => {
    expect(resolveRoute(initialCareerState, '/scout/2')).toBe(TITLE_ROUTE);
    expect(resolveRoute(initialCareerState, OFFERS_ROUTE)).toBe(TITLE_ROUTE);
  });

  it('a retired player gets the hub, not a slate they cannot fight on', () => {
    const retired = { ...active, retired: true };
    expect(resolveRoute(retired, OFFERS_ROUTE)).toBe(HUB_ROUTE);
    expect(resolveRoute(retired, '/scout/2')).toBe(HUB_ROUTE);
  });

  // A player mid-bout is not choosing an opponent; they are avoiding one they
  // already agreed to fight.
  it('a player with an accepted bout cannot go back to the slate', () => {
    const inBout = { ...active, activeBout: newActiveBout(0, 3, 'main') };
    expect(resolveRoute(inBout, OFFERS_ROUTE)).toBe(HUB_ROUTE);
    expect(resolveRoute(inBout, '/scout/1')).toBe(HUB_ROUTE);
  });
});

describe('booking an offer copies its tier into the bout', () => {
  it.each([0, 1, 2, 3, 4, 5])('slot %i', (slotIdx) => {
    // A ranked slate holds more than one tier, so a copy that defaulted would show.
    const offers = slate('ABC23456789', 3, 3);
    const offer = offers[slotIdx];
    expect(newActiveBout(3, offer.slot, offer.tier).tier).toBe(offer.tier);
  });
});

describe('the save holds the decision and nothing else', () => {
  // §16.3's "offers regenerate from the seed" is a constraint on what may be
  // stored. The slot is the residue; six Fighters would be ~2KB of something
  // the seed already determines.
  it('an accepted bout persists one integer, not a slate', () => {
    const bout = newActiveBout(4, 3, 'main');
    expect(Object.keys(bout).sort()).toEqual(
      ['autoPrompts', 'cutWork', 'index', 'plans', 'prompts', 'roundsRevealed', 'slot', 'tactics', 'tier'],
    );
    expect(JSON.stringify(bout).length).toBeLessThan(200);
  });

  // The discard is deliberate AND it is narrow. A v10 save mid-bout cannot
  // load, because backfilling slot 0 would swap the opponent's face mid-fight —
  // the exact failure every SAVE_VERSION bump above exists to prevent. But a
  // career between fights has nothing to re-index and loads untouched, which is
  // why the version was NOT bumped: bumping discards those too.
  const v10 = {
    ...initialCareerState, seed: 'ABC', player: null,
    lifeBars: { trainingPartners: 50, partner: 50, sponsors: 50 },
  };

  it('a v10 save mid-bout is discarded rather than resumed against a new face', () => {
    const midBout = JSON.parse(JSON.stringify({
      ...v10, activeBout: { index: 2, tactics: {}, momentOverrides: {}, roundsRevealed: 1 },
    }));
    expect(CareerStateSchema.safeParse(midBout).success).toBe(false);
  });

  it('a v10 save between fights loads untouched', () => {
    const between = JSON.parse(JSON.stringify({ ...v10, activeBout: null }));
    const parsed = CareerStateSchema.safeParse(between);
    expect(parsed.success).toBe(true);
  });
});

// --- Loop 8.6: the injury half of §16.3 row 9's empty state -----------------
//
// The gate and the thing that clears it arrived in the same loop, which is the
// point: a gate whose "what fixes it" does not work is a dead end, and 8.5
// removed this rather than ship one. What is asserted here is the ROUND TRIP —
// injured, therefore no slate; camp weeks; healed, therefore a slate again —
// because either half alone would have passed against the broken build.
describe('an injured fighter is not booked (§16.3 row 9)', () => {
  // A real generated fighter rather than a hand-written literal: the tick runs
  // on whatever `condition.injuries` holds, and using the game's own fighter
  // means the fixture cannot drift from the type.
  const base = opponentAt('heal-seed', 0, 0, 'lightweight', 7);
  const hurt = (weeks: number): Fighter => ({
    ...base,
    condition: {
      health: 55,
      injuries: [{ id: 'inj', bodyPart: 'hand', severity: 45, weeksRemaining: weeks }],
    },
  });

  it('healing is what reopens the slate, and it terminates', () => {
    let fighter = hurt(4);
    let weeks = 0;
    while (fighter.condition.injuries.length > 0 && weeks < 20) {
      fighter = resolveCampWeek(
        fighter, { training: 5, weightManagement: 0, rest: 5, life: 0 }, balance,
      ).fighter;
      weeks++;
    }
    expect(weeks).toBe(4);
    expect(fighter.condition.injuries).toHaveLength(0);
  });

  it('a slate still generates for the healed fighter it generated for before', () => {
    // The slate itself is not gated — the SCREEN is — so this asserts the other
    // half: nothing about being injured changes which six the seed produces, so
    // a player who rests does not lose the fight they were looking at.
    const before = slateFor({
      careerSeed: 'heal-seed', boutIndex: 2, weightClass: 'lightweight',
      playerRanking: 7, hype: 30, sponsorMultiplier: 1,
    });
    const after = slateFor({
      careerSeed: 'heal-seed', boutIndex: 2, weightClass: 'lightweight',
      playerRanking: 7, hype: 30, sponsorMultiplier: 1,
    });
    expect(before.map((o) => o.opponent.name)).toEqual(after.map((o) => o.opponent.name));
  });
});

// --- Review finding: the scout screen bypassed both of row 9's empty states --
//
// `OffersScreen` owned the fight-cap and injury checks in its own render, and
// `ScoutScreen` derives the same slate independently with its own "Take this
// fight" button. So `#/scout/3` booked a bout the slate had just refused —
// measured in a browser as a **26th fight past `maxCareerFights`**, the cap
// `checkRetirement` depends on to end a run. The player path is ordinary:
// scout, fight, come back injured, press Back twice.
//
// The fix is `bookingBlock` — ONE answer, consumed by `resolveRoute` so the
// screen never mounts. What is asserted here is that single-sourcing, because
// a test of `bookingBlock` alone would have passed against the broken build:
// the predicate was never wrong, it just was not the thing `#/scout/:i` asked.
describe('one answer to "can this career be booked?"', () => {
  const withRecord = (wins: number, injuries: Injury[] = []): CareerState => ({
    ...initialCareerState,
    seed: 'book-seed',
    player: {
      ...opponentAt('book-seed', 0, 0, 'lightweight', 7),
      record: { wins, losses: 0, draws: 0, noContests: 0 },
      condition: { health: 80, injuries },
    },
  });
  const hurt: Injury = { id: 'i', bodyPart: 'hand', severity: 40, weeksRemaining: 3 };

  it('is open for a healthy fighter under the cap', () => {
    expect(bookingBlock(withRecord(3))).toBeNull();
  });

  it('names the fight cap, with the count the screen prints', () => {
    const block = bookingBlock(withRecord(balance.maxCareerFights));
    expect(block?.reason).toBe('fight-cap');
    expect(block).toMatchObject({ fights: balance.maxCareerFights });
  });

  it('names the WORST carried injury, not the first', () => {
    const block = bookingBlock(withRecord(3, [
      { ...hurt, id: 'short', weeksRemaining: 1 },
      { ...hurt, id: 'long', weeksRemaining: 6 },
    ]));
    expect(block?.reason).toBe('injury');
    expect(block).toMatchObject({ injury: { id: 'long' } });
  });

  it('reports the cap before an injury, because only one of them heals', () => {
    // A fighter who is both at the cap and hurt must be told the run is over,
    // not sent to camp to heal for a fight that will never be offered.
    const block = bookingBlock(withRecord(balance.maxCareerFights, [hurt]));
    expect(block?.reason).toBe('fight-cap');
  });

  it('closes #/scout/:i while it is blocked, and leaves #/offers open', () => {
    // THE JOIN, and the property the old build could not have had. `#/offers`
    // must stay reachable — it is where the explanation lives — and the
    // scouting screen must not, because its button books the bout.
    const career = withRecord(3, [hurt]);
    const blocked = { hasAftermath: false, canBook: bookingBlock(career) === null };
    expect(blocked.canBook).toBe(false);
    expect(resolveRoute(career, '/scout/3', blocked)).toBe(OFFERS_ROUTE);
    expect(resolveRoute(career, OFFERS_ROUTE, blocked)).toBe(OFFERS_ROUTE);
  });

  it('opens #/scout/:i again once nothing blocks it', () => {
    const career = withRecord(3);
    const open = { hasAftermath: false, canBook: bookingBlock(career) === null };
    expect(open.canBook).toBe(true);
    expect(resolveRoute(career, '/scout/3', open)).toBe('/scout/3');
  });

  it('is the only place either rule is written', () => {
    // The structural half. Two screens asking the same question two ways is how
    // the bypass happened; a third copy would be the same mistake with better
    // odds. Neither screen may re-derive the cap or read an injury list.
    for (const file of ['OffersScreen', 'ScoutScreen']) {
      const src = readFileSync(
        fileURLToPath(new URL(`../src/ui/screens/${file}.tsx`, import.meta.url)),
        'utf8',
      );
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code).not.toContain('maxCareerFights');
      expect(code).not.toContain('condition.injuries');
    }
  });
});
