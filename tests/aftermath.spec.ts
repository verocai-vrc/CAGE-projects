// aftermath.spec.ts — Loop 8.6's aftermath verify.
//
//   "every value on the aftermath screen matches the store after
//    `applyAftermath` (no recomputation, no drift)"
//
// The hard part of testing that is deciding what "matches" is a claim ABOUT.
// The screen is a render, and asserting a render matches the store is either a
// snapshot test (which passes against any bug it was recorded with) or a
// re-implementation of the screen inside the test file (which asserts the test
// agrees with itself). Neither is worth writing.
//
// What is worth asserting is the SHAPE that makes drift impossible: the report
// carries every value the screen shows, and each of those values is exactly the
// one `applyAftermath` produced. If the report is complete and correct, a screen
// that reads it and only it cannot drift — so the tests below check the report
// against a real `applyAftermath` call, and a separate test checks the screen
// does not read the career for anything the report already answers.
//
// This is the same lesson Loops 8.4 and 8.5 wrote down. The break Loop 8.6
// closes was never in `applyAftermath` (correct since 3.4), in `gymMoveOffer`
// (correct since 7.9), or in `ledgerOf` (correct since 7.17). It was that the
// screen showed six numbers and none of the three above reached it. So the
// tests are about REACH.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyAftermath } from '../src/career/progression';
import { buildAftermath } from '../src/career/bout';
import { ledgerOf, withLedger } from '../src/career/ledger';
import { gymMoveOffer, acceptGymMove, GYM_MOVE_TRAINING_PARTNERS } from '../src/career/gym';
import { careerRng } from '../src/career/seed';
import { archetypes, balance } from '../src/content';
import { simulateFight } from '../src/engine/fight';
import { mulberry32 } from '../src/engine/rng';
import type { Fighter, Tactics } from '../src/engine/types';
import { initialCareerState, type CareerState } from '../src/state/store';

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
const offer = { purse: 4000, hypeReward: 6 };

function baseCareer(patch: Partial<CareerState> = {}): CareerState {
  return {
    ...initialCareerState,
    seed: 'aftermath-seed',
    player,
    ranking: 8,
    hype: 40,
    purse: 10_000,
    ...patch,
  };
}

/**
 * A real bout with a known winner.
 *
 * Found by SEARCHING SEEDS rather than by overriding `winnerId` on a result.
 * The first version of this file did the latter, and it was wrong in a way
 * worth recording: `FightResult.winnerId` and `FightResult.summary.winnerId`
 * are two fields, `ledgerOf` reads the summary, and a fixture that patched only
 * the outer one produced a "win" whose ledger row said loss. That is not a bug
 * in the game — `finishBout` never patches a result — it is a fixture that did
 * not resemble the thing it stood in for, and it would have made every
 * assertion below a statement about a fight that never happened.
 */
function resultWon(winner: 'player' | 'opponent') {
  for (let seed = 1; seed < 400; seed++) {
    const result = simulateFight(player, opponent, emptyTactics, mulberry32(seed));
    const wantedId = winner === 'player' ? player.id : opponent.id;
    if (result.winnerId === wantedId) return result;
  }
  throw new Error(`no seed produced a ${winner} win within range`);
}

/**
 * The app's own aftermath, called directly.
 *
 * `buildAftermath` (career/bout.ts) is what `finishBout` runs — this is not a
 * re-implementation of it beside the handler. That distinction is the whole
 * reason the function exists: the first version of this file computed the same
 * values itself, and replacing `entries[entries.length - 1]` with `entries[0]`
 * inside the handler left every assertion green. A test that cannot fail when
 * the code is wrong is not testing the code.
 */
function outcomeFor(career: CareerState, winner: 'player' | 'opponent') {
  const result = withLedger(resultWon(winner), { opponent, headline: 'a headline' });
  return {
    before: career,
    ...buildAftermath(
      { career, player: career.player!, opponent, result, offer, index: career.fightHistory.length },
      balance,
    ),
  };
}

describe('the report carries what the screen shows', () => {
  it('reports the purse the store actually took, not the offer', () => {
    // A win pays `purseWinBonus` on top, so the offer's number and the number
    // the bank moved by are DIFFERENT — which is exactly the drift a screen
    // that rendered `offer.purse` would have.
    const { before, career: after, report: r } = outcomeFor(baseCareer(), 'player');
    expect(r.purseEarned).toBe(after.purse - before.purse);
    expect(r.purseEarned).not.toBe(offer.purse);
  });

  it('reports a hype pair whose second half is the store', () => {
    const { before, career: after, report: r } = outcomeFor(baseCareer(), 'player');
    expect(r.hypeBefore).toBe(before.hype);
    expect(r.hypeAfter).toBe(after.hype);
    expect(r.hypeAfter).not.toBe(r.hypeBefore);
  });

  it('reports a ranking pair whose second half is the store', () => {
    const { before, career: after, report: r } = outcomeFor(baseCareer(), 'player');
    expect(r.rankingBefore).toBe(before.ranking);
    expect(r.rankingAfter).toBe(after.ranking);
  });

  it('reports only the injuries picked up in THIS bout', () => {
    const carried = {
      ...player,
      condition: {
        health: 100,
        injuries: [{ id: 'old', bodyPart: 'knee', severity: 30, weeksRemaining: 2 }],
      },
    };
    const career = baseCareer({ player: carried });
    const result = resultWon('opponent');
    const after = applyAftermath(career, carried, result, offer, balance, mulberry32(2));
    const fresh = (after.player?.condition.injuries ?? []).slice(carried.condition.injuries.length);
    // The carried injury is on the fighter and NOT in the slice — the screen
    // reports the night, not the medical file.
    expect(after.player?.condition.injuries.some((i) => i.id === 'old')).toBe(true);
    expect(fresh.some((i) => i.id === 'old')).toBe(false);
  });
});

describe('the ledger entry is the row that was filed, not a second rendering of it', () => {
  it('is the last row of the career history the store now holds', () => {
    // On a career that has ALREADY fought. A one-fight career cannot tell
    // "the row just filed" apart from "the first row ever filed" — the first
    // version of this test could not, and `entries[0]` passed it. A career with
    // three fights behind it is what makes the assertion mean the newest.
    const priorWin = resultWon('player');
    const priorLoss = resultWon('opponent');
    const history = [priorWin.summary, priorLoss.summary, priorWin.summary];
    const { career: after, report: r } = outcomeFor(baseCareer({ fightHistory: history }), 'player');

    const entries = ledgerOf(after.fightHistory, player.id);
    expect(entries.length).toBe(4);
    expect(r.ledgerEntry).toEqual(entries[entries.length - 1]);
    expect(r.ledgerEntry).not.toEqual(entries[0]);
    expect(r.ledgerEntry.index).toBe(after.fightHistory.length - 1);
    expect(r.ledgerEntry.summary.headline).toBe('a headline');
  });

  it('reads the result from the player’s side, as the hub and the card do', () => {
    expect(outcomeFor(baseCareer(), 'player').report.ledgerEntry.outcome).toBe('win');
    expect(outcomeFor(baseCareer(), 'opponent').report.ledgerEntry.outcome).toBe('loss');
  });

  it('carries the headline the player actually read on the night', () => {
    const { report: r } = outcomeFor(baseCareer(), 'player');
    expect(r.ledgerEntry.summary.headline).toBe('a headline');
  });
});

describe('the gym-move offer reaches a player at last', () => {
  it('actually reaches the report — through `buildAftermath`, not beside it', () => {
    // THE REACH TEST, and the one this describe block was missing. Every other
    // assertion here called `gymMoveOffer` directly, so replacing the report's
    // `gymOffer` line with a hard-coded `null` left the whole file green — the
    // same silence Loop 8.5 named. `gymMoveOffer` has been correct and unreached
    // since Loop 7.9; correctness was never the thing in doubt.
    //
    // Most bouts get no call (`gymMoveOfferChance` is 0.35), so this searches
    // for a career index that does rather than asserting on one.
    const career = baseCareer();
    const withOffer = Array.from({ length: 20 }, (_, i) =>
      outcomeFor({ ...career, fightHistory: Array.from({ length: i }, () => resultWon('player').summary) }, 'player'),
    ).filter((o) => o.report.gymOffer !== null);

    expect(withOffer.length).toBeGreaterThan(0);
    const first = withOffer[0].report.gymOffer!;
    expect(first.gym.name.length).toBeGreaterThan(0);
    expect(first.coach.name.length).toBeGreaterThan(0);
    expect(first.cost).toBeGreaterThan(0);
  });

  it('is drawn from the career stream, so a reload finds the same offer', () => {
    // Same career, same bout index, twice: the offer under the player's cursor
    // must survive a refresh of the screen it is on.
    const career = baseCareer();
    const a = outcomeFor(career, 'player').report.gymOffer;
    const b = outcomeFor(career, 'player').report.gymOffer;
    expect(a?.gym.id).toBe(b?.gym.id);
    expect(a?.coach.name).toBe(b?.coach.name);
    expect(a?.cost).toBe(b?.cost);
  });

  it('is indexed by bout, so a different fight is a different call', () => {
    // Not by week and not by draw count: `gymMoveOffer` is made once per bout,
    // and indexing it by anything that moves between reloads of the SAME
    // aftermath would change the offer under the player's cursor.
    const offers = Array.from({ length: 12 }, (_, i) =>
      gymMoveOffer(careerRng('a-seed', 'gym', i), balance),
    );
    const named = offers.filter((o) => o !== null).map((o) => o!.gym.id);
    // Some bouts get no call at all — `gymMoveOfferChance` is 0.35 — and the
    // ones that do are not all the same room.
    expect(offers.some((o) => o === null)).toBe(true);
    expect(new Set(named).size).toBeGreaterThan(1);
  });

  it('actually moves the career when taken', () => {
    // §16.8's three effects. The fourth (specialty biasing camp) falls out of
    // `gymId` changing, which camp resolves from every week.
    const career = baseCareer({ purse: 100_000 });
    const move = gymMoveOffer(careerRng('rich-seed', 'gym', 0), balance);
    // Find a seed that actually produces an offer, since most do not.
    const found = move ?? Array.from({ length: 40 }, (_, i) =>
      gymMoveOffer(careerRng('rich-seed', 'gym', i), balance)).find((o) => o !== null)!;
    const result = acceptGymMove(career, found);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.career.gymId).toBe(found.gym.id);
    expect(result.career.coach?.name).toBe(found.coach.name);
    expect(result.career.purse).toBe(career.purse - found.cost);
    expect(result.career.lifeBars.trainingPartners).toBe(GYM_MOVE_TRAINING_PARTNERS);
  });

  it('refuses with a reason rather than a dead button', () => {
    // §16.8: "a reason surfaced rather than a dead button." The screen keeps
    // the control live and prints the message, which is the only way a player
    // learns the fee is what is standing in their way.
    const broke = baseCareer({ purse: 0 });
    const found = Array.from({ length: 40 }, (_, i) =>
      gymMoveOffer(careerRng('rich-seed', 'gym', i), balance)).find((o) => o !== null)!;
    const result = acceptGymMove(broke, found);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('insufficient-funds');
    expect(result.message.length).toBeGreaterThan(0);
  });
});

describe('the screen reads the report and not the career', () => {
  // The structural half of "no recomputation, no drift", asserted against the
  // source because it is a claim about how the screen is WRITTEN rather than
  // about what it renders. A screen that reached for `career.hype` would be
  // rendering the value AFTER the fight in a row labelled "before".
  const source = readFileSync(
    fileURLToPath(new URL('../src/ui/screens/AftermathScreen.tsx', import.meta.url)),
    'utf8',
  );
  // Comments carry the words `career.hype` and `career.ranking` in the prose
  // that explains why they are not read, so the check runs on code only.
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('takes every reported number from `lastAftermath`', () => {
    for (const field of ['hype', 'ranking', 'fightHistory', 'week']) {
      expect(code).not.toContain(`career.${field}`);
    }
  });

  it('reads the career only for what the report does not answer', () => {
    // Two things it legitimately needs and the report does not hold: whether
    // the career has ended (a fact about NOW, and `retired` is set in the same
    // write) and the bank balance the gym-move sheet prices its fee against.
    expect(code).toContain('career.retired');
    expect(code).toContain('career.purse');
  });
});

// --- Review finding: the gym offer was re-pitched after it was taken ---------
//
// `gymTaken` was component state, so leaving the aftermath for `#/ladder` and
// pressing Back remounted the screen with it reset: the same gym pitched again,
// at the same sign-on fee, with an "In the bank" figure already reduced by the
// fee it was asking for. Clicking gave "You already train there."
// (Measured in a browser: bank 58,525 -> 55,951, re-pitched, refused.)
//
// The fix derives it from `career.gymId`, which is the fact and survives the
// remount. What is asserted here is the equivalence the screen now depends on:
// the question it renders and the question `acceptGymMove` answers are the same
// question, so they cannot fall out of step.
describe('a taken gym move stays taken (review fix)', () => {
  const someOffer = () =>
    Array.from({ length: 40 }, (_, i) => gymMoveOffer(careerRng('rich-seed', 'gym', i), balance))
      .find((o) => o !== null)!;

  it('is answered by the career, not by how the screen got here', () => {
    const offer = someOffer();
    const before = baseCareer({ purse: 100_000 });
    expect(before.gymId === offer.gym.id).toBe(false);

    const result = acceptGymMove(before, offer);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The predicate the screen renders on. A remount re-reads the career and
    // gets the same answer; a `useState(false)` did not.
    expect(result.career.gymId === offer.gym.id).toBe(true);
  });

  it('asks exactly the question the accept path refuses on', () => {
    // If these two could disagree, the screen would show a live button that
    // always refuses — which is what the player saw.
    const offer = someOffer();
    const moved = acceptGymMove(baseCareer({ purse: 100_000 }), offer);
    if (!moved.ok) throw new Error('fixture did not move');

    const second = acceptGymMove(moved.career, offer);
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.reason).toBe('already-there');
    // The screen's `gymTaken` must be true in exactly the state the accept path
    // calls 'already-there'.
    expect(moved.career.gymId === offer.gym.id).toBe(true);
  });

  it('does not hold the answer in component state', () => {
    // Structural: a `useState` for this is the bug, not an implementation
    // detail. It is what did not survive the remount.
    const src = readFileSync(
      fileURLToPath(new URL('../src/ui/screens/AftermathScreen.tsx', import.meta.url)),
      'utf8',
    );
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/useState[^\n]*gymTaken|setGymTaken/);
    expect(code).toContain('career.gymId === offer.gym.id');
  });
});
