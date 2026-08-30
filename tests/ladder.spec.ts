// ladder.spec.ts — Loop 8.6's ladder verify.
//
//   "the ladder's unranked empty state explains what ranks you"
//
// and the thing the ladder screen FOUND, which is the more important half:
// `nextRanking` had no floor, so a #15 who lost became #17 on a fifteen-rung
// ladder. Nothing had ever rendered a rung, so nothing had ever had to answer
// "where is #17".
//
// Following Loop 8.4's and 8.5's lesson about what to assert: a test that
// `rungsFor` returns fifteen objects would have passed against a build where
// the ladder was unreachable, and one that `nextRanking` returns a number would
// have passed against the unbounded version. So what is asserted here is the
// PROPERTY that was false before: that every position a career can actually
// reach through play is a position the ladder can render, and that the two
// cannot drift apart.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LADDER_DEPTH, rungsFor, winsToTitle } from '../src/career/ladder';
import { applyAftermath } from '../src/career/progression';
import { balance, archetypes } from '../src/content';
import { simulateFight } from '../src/engine/fight';
import { mulberry32 } from '../src/engine/rng';
import type { Fighter, Tactics } from '../src/engine/types';
import { initialCareerState, type CareerState } from '../src/state/store';
import { resolveRoute, LADDER_ROUTE, TITLE_ROUTE, KNOWN_ROUTES } from '../src/routes';

function fighterFromArchetype(id: string, archetypeId: string): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`missing archetype fixture: ${archetypeId}`);
  return {
    id,
    name: id,
    nickname: null,
    nationality: 'testland',
    face: '000000000',
    weightClass: 'lightweight',
    stance: 'orthodox',
    attributes: { ...archetype.attributes },
    archetype: archetype.id,
    weakness: null,
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [],
    condition: { health: 100, injuries: [] },
  };
}

const player = fighterFromArchetype('player', 'striker');
const opponent = fighterFromArchetype('opponent', 'wrestler');
const emptyTactics: Tactics = {};
const offer = { purse: 1000, hypeReward: 5 };

/** A fight the player loses, for driving `applyAftermath` down the ladder. */
function lossResult() {
  const result = simulateFight(player, opponent, emptyTactics, mulberry32(7));
  return { ...result, winnerId: opponent.id };
}

function careerAt(ranking: number | null): CareerState {
  return { ...initialCareerState, seed: 'ladder-seed', player, ranking };
}

describe('the ladder is as deep as the game says it is', () => {
  it('has exactly one rung per ranked position, champion first', () => {
    const rungs = rungsFor(careerAt(7));
    expect(rungs).toHaveLength(LADDER_DEPTH);
    expect(rungs.map((r) => r.ranking)).toEqual(
      Array.from({ length: LADDER_DEPTH }, (_, i) => i + 1),
    );
  });

  it('takes its depth from the rung an unranked winner enters at', () => {
    // The two are the same fact. A designer who moves `unrankedEntryRanking`
    // without moving the ladder would create a career that enters the rankings
    // at a rung the ladder does not have.
    expect(LADDER_DEPTH).toBe(balance.unrankedEntryRanking);
  });

  it('marks exactly one rung as the player, and only when they are ranked', () => {
    const ranked = rungsFor(careerAt(4));
    expect(ranked.filter((r) => r.isPlayer)).toHaveLength(1);
    expect(ranked.find((r) => r.isPlayer)?.ranking).toBe(4);
    expect(ranked.find((r) => r.isPlayer)?.fighter.id).toBe(player.id);

    // §16.3 row 13's empty state: the ladder still renders, with nobody on it
    // marked. Hiding it from an unranked player would hide the goal from the
    // players who most need it named.
    const unranked = rungsFor(careerAt(null));
    expect(unranked).toHaveLength(LADDER_DEPTH);
    expect(unranked.filter((r) => r.isPlayer)).toHaveLength(0);
  });

  it('renders no rungs at all without a fighter to put on one', () => {
    expect(rungsFor(initialCareerState)).toEqual([]);
  });
});

describe('the contenders are furniture, not a fresh roll', () => {
  it('puts the same fighter on the same rung every time the screen opens', () => {
    const first = rungsFor(careerAt(9));
    const second = rungsFor(careerAt(9));
    expect(first.map((r) => r.fighter.name)).toEqual(second.map((r) => r.fighter.name));
    expect(first.map((r) => r.fighter.face)).toEqual(second.map((r) => r.fighter.face));
  });

  it('does not reshuffle when the player moves, or when they fight', () => {
    // The ladder is drawn at `boutIndex: 0` on a stream of its own, so neither
    // a ranking change nor a new bout may repopulate it. A ladder that changed
    // faces every fight would be a leaderboard of strangers.
    const atNine = rungsFor(careerAt(9));
    const atThree = rungsFor(careerAt(3));
    const unrankedRungs = rungsFor(careerAt(null));

    for (const ranking of [1, 2, 5, 12, 15]) {
      const name = (rungs: ReturnType<typeof rungsFor>) =>
        rungs.find((r) => r.ranking === ranking)?.fighter.name;
      // Rung 3 and rung 9 are the player in one of the three careers, so only
      // rungs nobody is standing on are compared.
      if (ranking === 9 || ranking === 3) continue;
      expect(name(atNine)).toBe(name(atThree));
      expect(name(atNine)).toBe(name(unrankedRungs));
    }
  });

  it('gives six different careers, not six stat blocks', () => {
    // Loop 7.4's `drawRecord` scales a record with ladder position and reached
    // a player for the first time in Loop 8.5. The same must be true here or
    // the ladder is fifteen identical debutants.
    const rungs = rungsFor(careerAt(null));
    const names = new Set(rungs.map((r) => r.fighter.name));
    expect(names.size).toBe(LADDER_DEPTH);

    const fightsAt = (ranking: number) => {
      const f = rungs.find((r) => r.ranking === ranking)!.fighter;
      return f.record.wins + f.record.losses + f.record.draws;
    };
    // The champion has been at it longer than the man clinging to #15.
    expect(fightsAt(1)).toBeGreaterThan(fightsAt(LADDER_DEPTH));
  });

  it('does not draw the player from the seed — the player rung IS the player', () => {
    const rungs = rungsFor(careerAt(1));
    expect(rungs[0].fighter).toBe(player);
  });
});

describe('wins to the title', () => {
  it('counts at the rate a win actually moves you', () => {
    // #10 at three places a win: 10 -> 7 -> 4 -> 1. Three.
    expect(winsToTitle(10)).toBe(Math.ceil(9 / balance.rankingMoveOnWin));
    expect(winsToTitle(1)).toBe(0);
  });

  it('is not a number for someone who is not on the ladder', () => {
    // Their answer is one win, not N wins, and the empty state says it in
    // words rather than printing a count that would be a different promise.
    expect(winsToTitle(null)).toBeNull();
  });
});

describe('the floor the ladder found', () => {
  it('drops a fighter OFF the ladder rather than past the bottom of it', () => {
    // THE BUG. Before Loop 8.6 this returned `LADDER_DEPTH + rankingMoveOnLoss`
    // — #17 on a fifteen-rung ladder — and there was no screen that had to
    // render it, so it went unnoticed from Loop 3.4 to here.
    const bottom = careerAt(LADDER_DEPTH);
    const after = applyAftermath(bottom, player, lossResult(), offer, balance, mulberry32(1));
    expect(after.ranking).toBeNull();
  });

  it('never puts a career on a rung the ladder cannot render', () => {
    // The property, stated over a whole career rather than over one call: no
    // sequence of losses can produce a position outside 1..LADDER_DEPTH.
    let career = careerAt(1);
    for (let i = 0; i < 20; i++) {
      career = applyAftermath(career, career.player!, lossResult(), offer, balance, mulberry32(i));
      if (career.ranking === null) continue;
      expect(career.ranking).toBeGreaterThanOrEqual(1);
      expect(career.ranking).toBeLessThanOrEqual(LADDER_DEPTH);
      // And the rung it names is a rung that exists.
      expect(rungsFor(career).some((r) => r.isPlayer)).toBe(true);
    }
  });

  it('leaves the door open on exactly the terms it was earned on', () => {
    // Falling off is recoverable: one win re-enters at the same rung any
    // unranked fighter enters at. Clamping to #15 instead would have made the
    // bottom rung a place you cannot be dropped from.
    const fallen = careerAt(null);
    const win = { ...lossResult(), winnerId: player.id };
    const after = applyAftermath(fallen, player, win, offer, balance, mulberry32(3));
    expect(after.ranking).toBe(balance.unrankedEntryRanking);
  });
});

describe('the ladder is reachable', () => {
  it('is a row in the route table rather than a screen bolted on beside it', () => {
    expect(KNOWN_ROUTES).toContain(LADDER_ROUTE);
  });

  it('is legal with a career and goes to the title without one', () => {
    expect(resolveRoute(careerAt(5), LADDER_ROUTE)).toBe(LADDER_ROUTE);
    expect(resolveRoute(initialCareerState, LADDER_ROUTE)).toBe(TITLE_ROUTE);
  });

  it('stays legal for a retired career, unlike camp and offers', () => {
    // A finished career's last position is part of what its card means, so the
    // ladder is a fact about the division rather than an action inside a run.
    const retired = { ...careerAt(2), retired: true };
    expect(resolveRoute(retired, LADDER_ROUTE)).toBe(LADDER_ROUTE);
  });
});

// --- Review finding: the empty state pointed at an illegal route -------------
//
// The ladder was deliberately made legal for a retired career (a finished
// career's last position is part of what its card means). Its unranked empty
// state's only control linked to `#/offers`, which is illegal once retired — so
// a player who never made the ladder and then retired was told to go win a
// fight and was silently bounced to the hub when they tried.
//
// That is the dead end §16.3's empty-state column exists to prevent, produced
// BY an empty state. Reachable by losing: `nextRanking` returns null for an
// unranked fighter who loses, so a career that never won retires unranked.
describe('a finished career is never told to go win a fight', () => {
  const retiredUnranked: CareerState = {
    ...careerAt(null), retired: true,
    player: { ...player, record: { wins: 0, losses: 25, draws: 0, noContests: 0 } },
  };

  it('cannot reach the slate the old empty state linked to', () => {
    // The precondition that made the link a lie, stated directly.
    expect(resolveRoute(retiredUnranked, '/offers')).not.toBe('/offers');
    expect(resolveRoute(retiredUnranked, '/ladder')).toBe('/ladder');
  });

  it('offers the card instead, which is legal for a finished career', () => {
    expect(resolveRoute(retiredUnranked, '/card')).toBe('/card');
  });

  it('branches its only control on `retired` rather than linking blind', () => {
    // Structural, because this is a claim about which href is rendered and the
    // route table cannot see a screen. A single unconditional `#/offers` here
    // is exactly the bug that was found.
    const src = readFileSync(
      fileURLToPath(new URL('../src/ui/screens/LadderScreen.tsx', import.meta.url)),
      'utf8',
    );
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).toContain("career.retired ? '#/card' : '#/offers'");
    expect(code).not.toMatch(/href="#\/offers"/);
  });
});
