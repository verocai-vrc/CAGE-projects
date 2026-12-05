// Loop 8.7 — retirement and the career card (DESIGN.md §8.5).
//
// The loop's build list is "the retirement flow (trigger -> a retirement beat
// -> card)", and the half that did not exist was the first arrow. `retired`
// flipped to true and every screen downstream of it said the same eleven words
// about every career that had ever ended.
//
// Three things are held here, and the first is the one that would have gone on
// being invisible:
//
//   1. BOTH TRIGGERS FIRE. §8.5 has described two endings since M3 — the fight
//      cap and accumulated wear — and until this loop the second could not
//      happen at all, because nothing in the game had ever moved career health
//      downward. A branch nothing can reach is not an ending, it is a comment.
//   2. The reason is DERIVED and stable, so the card months later says what the
//      aftermath said on the night.
//   3. The beat is one function, so those two cannot drift.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { archetypes, balance, namePools, amateurMoments } from '../src/content';
import { runBout } from '../src/career/bout';
import { generateOpponent, offerQuality } from '../src/career/matchmaking';
import {
  applyAftermath, boutHealthCost, checkRetirement, startCareer,
} from '../src/career/progression';
import { retirementBeat, retirementReason } from '../src/career/retirement';
import { careerRng, originRng } from '../src/career/seed';
import { rollRandomOrigin } from '../src/career/origin';
import { sponsorPurseMultiplier } from '../src/career/life';
import { classifyCut, initialCutProgress } from '../src/career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { withLedger } from '../src/career/ledger';
import type { CareerState } from '../src/state/store';
import type { Fighter, FightResult, FightSummary } from '../src/engine/types';

function freshCareer(seed = 'RETIREONE'): CareerState {
  const origin = rollRandomOrigin(amateurMoments, originRng(seed));
  const face = serializeFaceCode(faceFromSeed(originRng(seed)));
  return startCareer(origin, seed, 'player-1', 'Your Fighter', { face });
}

/** A career with the record and condition set directly — the two inputs the
 *  trigger reads, and nothing else. */
function careerWith(
  { fights = 0, health = 100 }: { fights?: number; health?: number },
): CareerState {
  const base = freshCareer();
  const player = base.player!;
  return {
    ...base,
    player: {
      ...player,
      record: { wins: fights, losses: 0, draws: 0, noContests: 0 },
      condition: { ...player.condition, health },
    },
  };
}

/** A finished bout, as `applyAftermath` wants one. */
const bout = (s: FightSummary): FightResult => ({
  seed: s.seed, summary: s, winnerId: s.winnerId, method: s.method,
  endRound: s.endRound, events: [], scorecards: [],
});

const summary = (over: Partial<FightSummary> = {}): FightSummary => ({
  seed: 's', fighterAId: 'player-1', fighterBId: 'opp',
  winnerId: 'player-1', method: 'UD', endRound: 3,
  scorecardTotals: [], knockdownsA: 0, knockdownsB: 0,
  opponentName: 'Someone', opponentFaceCode: '000000000000',
  opponentNickname: null, headline: 'It went the distance.',
  ...over,
});

// --- the trigger --------------------------------------------------------------

describe('§8.5: a career ends for a reason, and the reason is derivable', () => {
  it('a running career has none', () => {
    expect(retirementReason(careerWith({ fights: 3 }), balance)).toBeNull();
    expect(checkRetirement(careerWith({ fights: 3 }), balance)).toBe(false);
  });

  it('a career with no fighter has none', () => {
    const empty = { ...freshCareer(), player: null };
    expect(retirementReason(empty, balance)).toBeNull();
  });

  it("the fight cap ends it, and says so", () => {
    const done = careerWith({ fights: balance.maxCareerFights });
    expect(retirementReason(done, balance)).toBe('fights');
    expect(checkRetirement(done, balance)).toBe(true);
  });

  it('the health floor ends it, and says so', () => {
    const broken = careerWith({ fights: 6, health: balance.retirementHealthFloor });
    expect(retirementReason(broken, balance)).toBe('wear');
    expect(checkRetirement(broken, balance)).toBe(true);
  });

  it('wear wins when both are true on the same night', () => {
    // A fighter under the floor is done whatever the licence says. Filing them
    // under "ran the full course" is the one reading of that career nobody in
    // it would recognise.
    const both = careerWith({ fights: balance.maxCareerFights, health: 1 });
    expect(retirementReason(both, balance)).toBe('wear');
  });

  it('a career already retired always has a sentence, even if the balance moved under it', () => {
    // The card must not render blank for a finished run because a constant was
    // retuned after it ended.
    const stale: CareerState = { ...careerWith({ fights: 2 }), retired: true };
    expect(retirementReason(stale, balance)).toBe('fights');
  });

  it('the reason does not change once the career has stopped moving', () => {
    const done = { ...careerWith({ fights: balance.maxCareerFights }), retired: true };
    const first = retirementReason(done, balance);
    // Nothing a retired career can do — reload, re-render, be read on the card
    // twenty minutes later — touches the record or the condition it is read from.
    expect(retirementReason(done, balance)).toBe(first);
    expect(retirementReason(JSON.parse(JSON.stringify(done)) as CareerState, balance)).toBe(first);
  });
});

// --- the half that made 'wear' reachable ---------------------------------------

describe("what a bout costs, which is what makes §8.5's wear ending possible", () => {
  it('a clean win costs the flat rate and nothing else', () => {
    expect(boutHealthCost(summary(), 'player-1', balance)).toBe(balance.boutHealthCost);
  });

  it('knockdowns absorbed are read from the opposite side of the tally', () => {
    // knockdownsB is what B scored, i.e. what A (the player, fighter A here)
    // absorbed. Getting this backwards would charge a fighter for the damage
    // they dealt.
    const dropped = summary({ knockdownsA: 3, knockdownsB: 2 });
    expect(boutHealthCost(dropped, 'player-1', balance)).toBe(
      balance.boutHealthCost + 2 * balance.boutHealthCostPerKnockdown,
    );
    // Same bout, read from the other corner.
    expect(boutHealthCost(dropped, 'opp', balance)).toBe(
      balance.boutHealthCost + 3 * balance.boutHealthCostPerKnockdown,
    );
  });

  it('being stopped costs more than losing a decision', () => {
    const stopped = summary({ winnerId: 'opp', method: 'KO' });
    const outpointed = summary({ winnerId: 'opp', method: 'UD' });
    expect(boutHealthCost(stopped, 'player-1', balance)).toBeGreaterThan(
      boutHealthCost(outpointed, 'player-1', balance),
    );
  });

  it('stopping SOMEBODY ELSE costs the winner nothing extra', () => {
    const win = summary({ winnerId: 'player-1', method: 'KO' });
    expect(boutHealthCost(win, 'player-1', balance)).toBe(balance.boutHealthCost);
  });

  it('applyAftermath actually takes it off the career, floored at zero', () => {
    const career = careerWith({ fights: 0, health: 4 });
    const player = career.player as Fighter;
    const brutal = summary({ winnerId: 'opp', method: 'TKO', knockdownsB: 3 });
    const after = applyAftermath(
      career, player,
      bout(brutal),
      { purse: 1000, hypeReward: 5 }, balance, careerRng('seed', 'injury', 0),
    );
    expect(after.player!.condition.health).toBe(0);
    expect(after.player!.condition.health).toBeGreaterThanOrEqual(0);
  });

  it('and that is enough to end a career on wear rather than on the cap', () => {
    // The whole point: run bouts at the worst realistic punishment and the
    // fighter retires WITHOUT reaching maxCareerFights. Before this loop this
    // test could not be written, because career health only ever went up.
    let career = careerWith({ fights: 0, health: 100 });
    let bouts = 0;
    while (!checkRetirement(career, balance) && bouts < balance.maxCareerFights) {
      const player = career.player as Fighter;
      const brutal = summary({ winnerId: 'opp', method: 'TKO', knockdownsB: 2 });
      career = applyAftermath(
        career, player,
        bout(brutal),
        { purse: 1000, hypeReward: 5 }, balance, careerRng('seed', 'injury', bouts),
      );
      bouts++;
    }
    expect(bouts).toBeLessThan(balance.maxCareerFights);
    expect(retirementReason(career, balance)).toBe('wear');
  });

  it('a fighter who rests is not retired by wear', () => {
    // Rest regenerates faster than a clean bout costs, so the ending is a
    // consequence of neglect rather than of time passing. If this ever fails,
    // the balance has made retirement unavoidable rather than earned.
    const perWeek = balance.weeklyEnergyBudget * balance.restRegenPerEnergy;
    expect(perWeek).toBeGreaterThan(balance.boutHealthCost);
  });
});

// --- the beat -----------------------------------------------------------------

describe('the retirement beat', () => {
  it('says something different about each ending', () => {
    expect(retirementBeat('wear', 14)).not.toBe(retirementBeat('fights', 14));
  });

  it('carries the fight count rather than a hard-coded twenty-five', () => {
    expect(retirementBeat('fights', 25)).toContain('25');
    expect(retirementBeat('fights', 14)).toContain('14');
  });

  it('is prose — no ids, no numbers a player did not earn, no placeholders', () => {
    for (const reason of ['wear', 'fights'] as const) {
      const line = retirementBeat(reason, 20);
      expect(line).not.toMatch(/[{}[\]<>]|player-|opp-|undefined|NaN/);
      expect(line.trim()).toBe(line);
      expect(line.endsWith('.')).toBe(true);
    }
  });
});

// --- end to end ---------------------------------------------------------------

describe('a career played to its end', () => {
  // The same walk the hub and fight night perform, run until the game says stop.
  function playToRetirement(seed: string): CareerState {
    let career = freshCareer(seed);
    for (let index = 0; index < balance.maxCareerFights + 5; index++) {
      if (career.retired || !career.player) break;
      const player = career.player;
      const opponent = generateOpponent(
        archetypes, namePools,
        careerRng(career.seed, 'opponent', index),
        { weightClass: player.weightClass, idPrefix: 'opp' },
        (rng) => serializeFaceCode(faceFromSeed(rng)),
      );
      const { result } = runBout({
        careerSeed: career.seed, index, player, opponent,
        cutQuality: classifyCut(career.weightCutProgress, balance),
        tier: 'main', plans: {}, tactics: {}, cutWork: {}, prompts: {},
      });
      const filed = withLedger(result, { opponent, headline: 'Filed.' });
      const offer = offerQuality(
        career.ranking, career.hype, balance, sponsorPurseMultiplier(career.lifeBars),
      );
      const after = applyAftermath(
        career, player, filed, offer, balance, careerRng(career.seed, 'injury', index),
      );
      career = {
        ...after,
        retired: checkRetirement(after, balance),
        weightCutProgress: initialCutProgress,
        activeBout: null,
      };
    }
    return career;
  }

  it('retires, and the reason it retired for is one the beat can speak to', () => {
    const career = playToRetirement('RETIREEND');
    expect(career.retired).toBe(true);
    const reason = retirementReason(career, balance);
    expect(reason).not.toBeNull();
    expect(retirementBeat(reason!, 1)).not.toBe('');
  });

  it('a fighter who never rests loses condition across the run', () => {
    // Not an assertion about WHERE it ends up — that is the balance's business
    // and it is seeded. It is an assertion that the number moves at all, which
    // is what was false for five milestones.
    const career = playToRetirement('RETIREEND');
    expect(career.player!.condition.health).toBeLessThan(100);
  });
});

// --- the flow, held structurally ----------------------------------------------
//
// These read the screens' source rather than rendering them, which is how every
// screen-level rule in this repo is bound (tests/aftermath.spec.ts,
// tests/offers.spec.ts, tests/ladder.spec.ts). The Playwright driver renders
// them; this is what stops the two ends of "trigger -> beat -> card" from
// quietly becoming two different sentences between driver runs.

const AFTERMATH = readFileSync('src/ui/screens/AftermathScreen.tsx', 'utf-8');
const CARD = readFileSync('src/ui/screens/CareerCardScreen.tsx', 'utf-8');

describe('the beat has one source and both ends of the flow read it', () => {
  it('the aftermath speaks it', () => {
    expect(AFTERMATH).toContain('retirementBeat');
    expect(AFTERMATH).toContain('retirementReason');
  });

  it('the card speaks the same one', () => {
    expect(CARD).toContain('retirementBeat');
    expect(CARD).toContain('retirementReason');
  });

  it('neither screen carries a retirement sentence of its own', () => {
    // The line this loop deleted: "That was the last one. The card is filed."
    // — true of every career that has ever ended and an account of none of them.
    // A hard-coded replacement on either screen is the drift this test exists
    // for, since the two are read minutes apart and nothing else would compare
    // them.
    expect(AFTERMATH).not.toContain('That was the last one');
    for (const source of [AFTERMATH, CARD]) {
      expect(source).not.toMatch(/licence runs out|medicals came back/);
    }
  });

  it('§16.3 row 12 keeps both exits when the career is over', () => {
    // "-> hub; -> card if retired". The card is the primary, but a finished
    // career still has a file, a ladder position and a ledger behind it, and
    // leaving the card as the only way off this screen made the end of a run
    // narrower than the game behind it.
    const retiredBlock = AFTERMATH.slice(AFTERMATH.indexOf('{retired && retirement'));
    expect(retiredBlock).toContain('#/card');
    expect(retiredBlock).toContain('HUB_ROUTE');
  });
});

describe('§15.4: the card puts one face beside itself', () => {
  it('renders the same FaceCode twice, and only the wear differs', () => {
    // "The retirement card puts the debut face beside the retirement face...
    // derived entirely from state already tracked." Both portraits read
    // `player.face`; the right-hand one is the only one handed `wear`. A second
    // face code anywhere here would make the pair two men rather than one man
    // aged, which is the entire claim the screenshot is asked to support.
    const faces = CARD.slice(CARD.indexOf('class={styles.faces}'), CARD.indexOf('styles.status'));
    const portraits = faces.match(/<Portrait[^>]*>/g) ?? [];
    expect(portraits).toHaveLength(2);
    expect(portraits.every((p) => p.includes('face={player.face}'))).toBe(true);
    expect(portraits.filter((p) => p.includes('wear=')).length).toBe(1);
  });

  it('and says in words what the difference cost him', () => {
    // `wearNotes` reads the same WearLayers object the right-hand portrait is
    // drawn from — so the caption cannot describe a face that is not there.
    expect(CARD).toContain('wearNotes(wear)');
  });
});
