// progression.ts — Loop 3.4: aftermath (DESIGN.md §8.1, §8.4). Turns a
// completed simulateFight call into career consequences: purse paid, hype
// adjusted, ranking updated, a basic injury roll applied, and the fight
// recorded to history. Full injury/life decay across camp weeks is M4
// (Loop 4.1) — this loop only applies a one-shot post-fight injury check.

import type { RNG } from '../engine';
import type { Fighter, FightRecord, FightResult, FightSummary, Injury, Origin } from '../engine/types';
import { retirementReason, type RetirementBalance } from './retirement';
import { fighterFromOrigin } from './origin';
import { nicknameFor } from './identity';
import { careerRng } from './seed';
import { generateCoach } from './coach';
import { initialCareerState, type CareerState } from '../state/store';

export interface ProgressionBalance extends RetirementBalance {
  purseWinBonus: number;
  hypeGainWin: number;
  hypeLossLoss: number;
  rankingMoveOnWin: number;
  rankingMoveOnLoss: number;
  unrankedEntryRanking: number;
  injuryChanceOnWin: number;
  injuryChanceOnLoss: number;
  injurySeverityMin: number;
  injurySeverityMax: number;
  injuryWeeksMin: number;
  injuryWeeksMax: number;
  /** Loop 8.7: what one bout takes off `condition.health`. See `boutHealthCost`. */
  boutHealthCost: number;
  boutHealthCostPerKnockdown: number;
  boutHealthCostFinished: number;
}

export type FightOutcome = 'win' | 'loss' | 'draw';

// 'nose' is a real, reachable body part specifically so ui/portrait/wear.ts
// has an injury signal to gate the nose-break layer on (Loop 6.6/DESIGN.md
// §15.4) — every other value here is flavor text, this one is load-bearing.
const INJURY_BODY_PARTS = ['hand', 'foot', 'knee', 'shoulder', 'ribs', 'eye', 'nose'];

function resolveOutcome(playerId: string, result: FightResult): FightOutcome {
  if (result.winnerId === null) return 'draw';
  return result.winnerId === playerId ? 'win' : 'loss';
}

function nextRanking(
  currentRanking: number | null,
  outcome: FightOutcome,
  balance: ProgressionBalance,
): number | null {
  if (outcome === 'draw') return currentRanking;
  if (currentRanking === null) {
    return outcome === 'win' ? balance.unrankedEntryRanking : null;
  }
  if (outcome === 'win') return Math.max(1, currentRanking - balance.rankingMoveOnWin);
  // Loop 8.6: the floor the ladder screen made visible.
  //
  // This line was `currentRanking + rankingMoveOnLoss`, unbounded, since Loop
  // 3.4. The ladder is `unrankedEntryRanking` rungs deep (§4: "~#15 to the
  // title"), so a #15 who lost became #17 — a position off the bottom of the
  // ladder, on a career that had no way to render one. Nothing was wrong until
  // `#/ladder` had to answer "where is #17", and the answer is that there is no
  // such rung.
  //
  // Falling past the bottom returns the fighter to UNRANKED rather than
  // clamping them to #15. Clamping would make the bottom rung a place you
  // cannot be dropped from, which reads as protection the ladder does not
  // offer; unranked is what "you are no longer one of the fifteen" means, and
  // it is recoverable on exactly the terms it was earned on — one win re-enters
  // at `unrankedEntryRanking`, the same door every fighter comes in through.
  const dropped = currentRanking + balance.rankingMoveOnLoss;
  return dropped > balance.unrankedEntryRanking ? null : dropped;
}

function nextHype(currentHype: number, outcome: FightOutcome, balance: ProgressionBalance): number {
  const delta = outcome === 'win' ? balance.hypeGainWin : outcome === 'loss' ? -balance.hypeLossLoss : 0;
  return Math.max(0, Math.min(100, currentHype + delta));
}

function rollInjury(outcome: FightOutcome, balance: ProgressionBalance, rng: RNG): Injury | null {
  const chance = outcome === 'loss' ? balance.injuryChanceOnLoss : balance.injuryChanceOnWin;
  if (rng.next() >= chance) return null;

  const bodyPart = INJURY_BODY_PARTS[Math.floor(rng.next() * INJURY_BODY_PARTS.length)];
  const severity = Math.round(
    balance.injurySeverityMin + rng.next() * (balance.injurySeverityMax - balance.injurySeverityMin),
  );
  const weeksRemaining = Math.round(
    balance.injuryWeeksMin + rng.next() * (balance.injuryWeeksMax - balance.injuryWeeksMin),
  );
  const id = `injury-${Math.floor(rng.next() * 1e9).toString(36)}`;

  return { id, bodyPart, severity, weeksRemaining };
}

/**
 * Loop 8.7 (DESIGN.md §8.3, §8.5): what a bout takes out of a fighter.
 *
 * THE HOLE THIS FILLS. `checkRetirement` has offered two endings since Loop
 * 3.4 — the fight cap, and `condition.health` at or under
 * `retirementHealthFloor` — and only one of them could ever happen. Nothing in
 * the game had ever moved career health DOWNWARD: the engine's health is
 * fight-state, discarded with the event log when the bout ends (§2), and
 * `applyAftermath` carried `player.condition` through untouched. Career health
 * only ever went up, by resting in camp. So §8.3's "injury / wear -> forced
 * withdrawals" and §8.5's "accumulated wear has broken them down" described a
 * branch that was unreachable for five milestones — the same species of defect
 * as `nextRanking`'s missing floor (8.6), `weeksRemaining` decremented by
 * nothing (8.6), and `gymMoveOffer` called by nothing (7.9 to 8.6).
 *
 * WHAT IT COSTS, and why these three terms. The bout itself is the flat part;
 * everything else is punishment actually taken, read off the same two summary
 * fields §15.4's wear layers read (`knockdownsA`/`knockdownsB`, added to
 * `FightSummary` at Loop 6.6 precisely because a missing signal belongs on the
 * summary). A fighter who wins clean pays the flat cost and rests it off in a
 * single camp week; a fighter who gets dropped three times and stopped pays
 * about a quarter of a career's health in one night. That is the shape §8.3
 * asks for — the tension is not that health drains, it is that REST COMPETES
 * with training for the same weekly energy budget, and until this loop rest
 * bought a number no screen displayed and no rule read.
 *
 * Pure, and deliberately not seeded: what a beating costs is not a roll. The
 * injury roll beside it is.
 */
export function boutHealthCost(
  summary: FightSummary,
  fighterId: string,
  balance: ProgressionBalance,
): number {
  const knockdownsTaken =
    summary.fighterAId === fighterId ? summary.knockdownsB : summary.knockdownsA;
  const stopped =
    summary.winnerId !== null &&
    summary.winnerId !== fighterId &&
    (summary.method === 'KO' || summary.method === 'TKO');
  return (
    balance.boutHealthCost +
    knockdownsTaken * balance.boutHealthCostPerKnockdown +
    (stopped ? balance.boutHealthCostFinished : 0)
  );
}

// Pure: applies one fight's aftermath to career state. `offer` is the
// matchmaking offer (Loop 3.3's offerQuality) that was accepted for this
// bout — purse is always paid; a win pays a bonus on top.
export function applyAftermath(
  career: CareerState,
  player: Fighter,
  result: FightResult,
  offer: { purse: number; hypeReward: number },
  balance: ProgressionBalance,
  rng: RNG,
): CareerState {
  const outcome = resolveOutcome(player.id, result);

  const purse = career.purse + Math.round(offer.purse * (outcome === 'win' ? balance.purseWinBonus : 1));
  const hype = nextHype(career.hype + (outcome === 'win' ? offer.hypeReward : 0), outcome, balance);
  const ranking = nextRanking(career.ranking, outcome, balance);

  // Loop 7.4 (§16.5): the record lives on the fighter now, not on CareerState,
  // so it is written in the same object as the injury rather than alongside it.
  const record: FightRecord = {
    ...player.record,
    wins: player.record.wins + (outcome === 'win' ? 1 : 0),
    losses: player.record.losses + (outcome === 'loss' ? 1 : 0),
    draws: player.record.draws + (outcome === 'draw' ? 1 : 0),
  };

  const injury = rollInjury(outcome, balance, rng);
  const updatedPlayer: Fighter = {
    ...player,
    record,
    // Loop 8.7: the bout is subtracted from career health here, in the same
    // object as the injury, because they are the same event seen at two
    // resolutions — the injury is what has a name and a number of weeks on it,
    // the health cost is everything else the night took. Floored at zero: a
    // fighter is retired by `retirementHealthFloor` long before this, and a
    // negative health would render as a negative meter on the way there.
    condition: {
      ...player.condition,
      health: Math.max(0, player.condition.health - boutHealthCost(result.summary, player.id, balance)),
      injuries: injury ? [...player.condition.injuries, injury] : player.condition.injuries,
    },
  };

  return {
    ...career,
    player: updatedPlayer,
    purse,
    hype,
    ranking,
    fightHistory: [...career.fightHistory, result.summary],
  };
}

// A career ends (DESIGN.md §8.5) when either the fighter has racked up
// enough fights to have had a full run, or accumulated wear has broken them
// down past the point the fiction can plausibly continue. Age isn't part of
// the v1 data model (DESIGN.md §4), so fight count stands in for it — a
// bounded 20-40 minute run naturally caps out well under maxCareerFights.
//
// Loop 8.7 moves the decision itself to career/retirement.ts and leaves this as
// the boolean its callers want. The two are one function now on purpose: while
// they were two, "is this career over" and "why is this career over" could
// answer differently, and the card would have had to guess at a sentence for a
// run the game had already ended.
export function checkRetirement(career: CareerState, balance: ProgressionBalance): boolean {
  return retirementReason(career, balance) !== null;
}

// Fresh CareerState from an Origin (Loop 3.5: stub Origin only, real
// wrapper is M4). Pure aside from the id it's handed.
//
// `face` defaults to an empty FaceCode (all-zero, base36 "000000000") rather than
// requiring every existing call site to pick one — parseFaceCode already treats a
// malformed/short string as clamp-to-zero, so this is a real, renderable face
// (bald, clean-shaven, the first skin/head/feature variant), just not a rolled
// one. Loop 6.5's portrait editor and the skip path's own seed are the callers
// that pass a real one.
//
// Loop 7.1 adds `seed` (DESIGN.md §16.2) and collapses the three trailing
// optionals into an options object — three of the eight call sites were already
// passing `undefined, undefined, face` to reach past them, and `seed` is far too
// load-bearing to sit at the end of that queue.
export interface StartCareerOptions {
  nationality?: string;
  weightClass?: string;
  face?: string;
  /**
   * Loop 7.6: omitted means "roll one from the career seed", which is what
   * every caller does today — the ~65% assignment rate applies to the player
   * exactly as it does to an opponent (§16.5), so a daily run gives everyone
   * the same fighter with the same handle. Pass `null` for no nickname, or a
   * string once there is a surface for the player to author one (the chargen
   * names neither the fighter nor the nickname yet; see the note in
   * career/identity.ts).
   */
  nickname?: string | null;
}

export function startCareer(
  origin: Origin,
  seed: string,
  playerId: string,
  playerName: string,
  {
    nationality = 'USA',
    weightClass = 'lightweight',
    face = '000000000',
    nickname,
  }: StartCareerOptions = {},
): CareerState {
  // Its own addressable slot in the career stream (§16.2), so rolling it cannot
  // shift the origin, the gym, or the first opponent.
  const resolvedNickname =
    nickname === undefined ? nicknameFor(careerRng(seed, 'origin', 1), origin.archetype, nationality) : nickname;

  return {
    ...initialCareerState,
    seed,
    player: fighterFromOrigin(origin, playerId, playerName, nationality, weightClass, face, resolvedNickname),
    origin,
    // Loop 7.8 (§16.8): "the mentor gym is where the player starts." This is the
    // first thing that has ever read `origin.mentorGymId`, which the amateur
    // wrapper has been authoring since M4.
    gymId: origin.mentorGymId,
    // An anchor gym, so it re-resolves from the id alone and does not need to be
    // carried on the career (see gym.ts's resolveGym).
    currentGym: null,
    // Loop 7.9 (§16.8): the corner, on its own addressable slot in the career
    // stream (§16.2) so rolling it cannot shift the gym or the first opponent.
    coach: generateCoach(careerRng(seed, 'coach', 0)),
    hype: Math.max(0, Math.min(100, origin.hypeModifier)),
  };
}
