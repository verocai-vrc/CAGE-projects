// narration/corner.ts — Loop 7.14: the corner's voice (DESIGN.md §16.7).
//
// §16.7 in one sentence: "Between rounds the coach speaks, and the three options
// stop being neutral verbs." Three things have to be true at once for that to be
// more than a reskin of the buttons:
//
//   1. The instruction is in the COACH'S voice, not a generic imperative. That
//      is content — content/narration/corner.json, selected here.
//   2. One tactic is RECOMMENDED, and whether the recommendation is right is
//      where the coach's `acuity` and the fighter's `fightIQ` meet. §6.6 is
//      explicit that IQ is fidelity of information, never `+X` on a roll, so a
//      followed recommendation buys the player nothing directly — it is only
//      worth something because a sound recommendation names a tactic that is
//      genuinely better on the merits.
//   3. The consequence chip is HONEST when the advice is sound and MISLEADING
//      when it is not. A chip that is always true would make the corner a
//      free oracle; a chip that is always suspect would make it noise.
//
// WHY THE POOL IS SHARED WITH THE COMMENTARY FEED. These lines are `on: 'corner'`
// in the same schema as every other narration pool, and the `corner` beat
// (§16.6's coverage matrix asks for ten) narrates from them too. That is
// deliberate: the beat the extractor emits at a `cornerCall` IS the corner
// speaking, so the thing to say at that beat is the thing the coach said. One
// pool, two consumers, no second content shape to keep in sync.
//
// The two consumers differ in exactly one way, and it is enforced below: a CARD
// line must name its tactic (`when.tacticId`), because a card that showed
// "The corner is up and shouting through the fence" under *Shoot for takedowns*
// would be an instruction that instructs nothing. Lines without a `tacticId`
// clause are feed-only.
//
// DETERMINISM. The prompt for round N must be identical every time it is
// rendered, and FightScreen re-simulates the whole bout on every corner call and
// every played moment — so the same prompt is built many times over. The stream
// is therefore derived per round, `mulberry32(seedFromString(seed:corner:N))`,
// and never shared with the fight or with §16.6's narration stream. Draw count
// is fixed at 1 + one per tactic, in a fixed order, so adding a tactic cannot
// shift the advice for an existing one.

import { mulberry32, seedFromString } from '../engine/rng';
import type { TacticId } from '../engine/types';
import type { CoachTemperament } from '../career/coach';
import { pickWeighted, predicateHolds, topPriorityOnly } from './select';
import type { BeatFacts } from './beats';
import type { NarrationLine } from './types';
import { slotsIn } from './types';

/**
 * The five tactics, in the order the prompt shows them.
 *
 * Declared here rather than derived from a map, because the draw order below is
 * part of the determinism contract: a card's line is chosen from the n-th draw
 * of the round's stream, so reordering this array changes what every coach says.
 */
export const CORNER_TACTICS: readonly TacticId[] = Object.freeze([
  'pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced',
]);

export const TACTIC_LABELS: Readonly<Record<TacticId, string>> = Object.freeze({
  pressPace: 'Press the pace',
  shootTakedowns: 'Shoot for takedowns',
  protectLead: 'Protect the lead',
  headhunt: 'Headhunt',
  balanced: 'Stay balanced',
});

/**
 * The fight state the corner is talking into.
 *
 * The same shape the `corner` beat carries in its facts (narration/beats.ts), so
 * the pool's predicates read identically whether a line is being chosen for a
 * card mid-bout or for the feed on replay. Every field is from the PLAYER'S
 * point of view — fight.ts fixes the player to side 'a' and FightScreen offers
 * no corner call for the opponent.
 */
export interface CornerSituation {
  /** The round about to start. */
  round: number;
  leader: 'a' | 'b' | 'even';
  ahead: boolean;
  behind: boolean;
  /** Ahead or behind by two points or more on the running cards. */
  decisive: boolean;
  tired: boolean;
  /** The player was knocked down in the round just finished. */
  hurt: boolean;
  opponentHurt: boolean;
}

/**
 * The tactic the situation actually calls for.
 *
 * This is what "the recommendation is right" MEANS — everything else in this
 * file is about whether the coach arrives here or somewhere else. It is a fixed
 * table rather than a scored search on purpose: the player has to be able to
 * learn it, and a rule they can learn is the only kind of advice that can be
 * judged as good or bad afterwards.
 *
 * Ordered, first match wins:
 *
 *   opponent hurt  -> headhunt        the only window where the accuracy cost
 *                                     of swinging for it is worth paying
 *   hurt           -> protectLead     survive the round; the defence bonus is
 *                                     the only thing that reads on health
 *   tired          -> protectLead if ahead, else balanced
 *                                     pressPace's stamina cost compounds, so it
 *                                     is the one thing an empty tank cannot buy
 *   behind by 2+   -> shootTakedowns  points will not close a two-point gap;
 *                                     changing where the fight happens might
 *   behind by 1    -> pressPace       volume closes a one-round gap
 *   ahead          -> protectLead
 *   otherwise      -> balanced
 *
 * All five tactics are reachable, which matters: a table that could never
 * recommend `shootTakedowns` would make one of the player's five buttons
 * permanently unendorsed.
 */
export function idealTactic(situation: CornerSituation): TacticId {
  if (situation.opponentHurt) return 'headhunt';
  if (situation.hurt) return 'protectLead';
  if (situation.tired) return situation.ahead ? 'protectLead' : 'balanced';
  if (situation.behind) return situation.decisive ? 'shootTakedowns' : 'pressPace';
  if (situation.ahead) return 'protectLead';
  return 'balanced';
}

/**
 * What a coach reaches for when they have read the round wrong (§16.7:
 * "Temperament biases *which* tactic gets recommended").
 *
 * A wrong recommendation is not random — it is the coach's habit showing through
 * where their judgement should have been. The gambler reaches for the finish,
 * the calm corner reaches for the safe round, the analytical one reaches for the
 * neutral option they can still justify afterwards. The first entry that is not
 * the ideal is the one that gets said.
 */
const TEMPERAMENT_PREFERENCE: Readonly<Record<CoachTemperament, readonly TacticId[]>> = Object.freeze({
  calm: ['protectLead', 'balanced', 'pressPace', 'shootTakedowns', 'headhunt'],
  furious: ['pressPace', 'headhunt', 'shootTakedowns', 'balanced', 'protectLead'],
  analytical: ['balanced', 'shootTakedowns', 'protectLead', 'pressPace', 'headhunt'],
  gambler: ['headhunt', 'pressPace', 'shootTakedowns', 'balanced', 'protectLead'],
});

// --- how often the corner is right ------------------------------------------
//
// Named constants here rather than in balance.json, following the precedent
// career/identity.ts sets for NICKNAME_CHANCE: balance.json is what the lab
// tunes (DESIGN.md §10 — "balancing is editing JSON and re-running the lab"),
// and a lab run has nothing to say about how honest a corner is. Nothing here
// touches a fight roll; it decides which sentence a player reads.
//
// The span, at §16.8's `acuity` range of 25..95 and a plausible fightIQ range of
// 30..90:
//
//   worst corner, worst fighter   0.15 + 0.113 + 0.090 = 0.35
//   best corner, best fighter     0.15 + 0.428 + 0.270 = 0.85
//
// A floor of one-in-three is deliberate. A corner that is wrong two times in
// three is not a bad corner, it is a broken feature: the player learns to ignore
// the recommendation entirely and §16.7's card becomes decoration again.
export const ADVICE_BASE_ACCURACY = 0.15;
export const ADVICE_ACUITY_WEIGHT = 0.45;
export const ADVICE_FIGHT_IQ_WEIGHT = 0.3;
export const ADVICE_ACCURACY_FLOOR = 0.1;
export const ADVICE_ACCURACY_CEILING = 0.95;

/** §16.7: "a probability derived from the coach's `acuity` and the fighter's `fightIQ`". */
export function adviceAccuracy(acuity: number, fightIQ: number): number {
  const raw =
    ADVICE_BASE_ACCURACY +
    ADVICE_ACUITY_WEIGHT * (acuity / 100) +
    ADVICE_FIGHT_IQ_WEIGHT * (fightIQ / 100);
  return Math.min(ADVICE_ACCURACY_CEILING, Math.max(ADVICE_ACCURACY_FLOOR, raw));
}

// --- consequence chips -------------------------------------------------------
//
// §16.7: "a consequence chip stating the trade honestly ('costs stamina', 'gives
// up the takedown', 'you stop scoring')". Every honest chip below names the cost
// the engine actually applies in fight.ts's tacticModifiersFor — this table is a
// plain-English rendering of that switch, and if the modifiers are re-tuned the
// chips have to move with them.
export const HONEST_CHIPS: Readonly<Record<TacticId, string>> = Object.freeze({
  pressPace: 'Costs stamina',
  shootTakedowns: 'Nothing if he sprawls',
  protectLead: 'You stop scoring',
  headhunt: 'You land less often',
  balanced: 'No edge either way',
});

/**
 * The same trade, undersold.
 *
 * These are what the coach says when they have the round wrong — not lies about
 * a different tactic, but the real trade with the cost filed off, which is how
 * a corner actually gets it wrong. "Free volume" is `pressPace` described by
 * someone who has not noticed the tank.
 */
export const MISLEADING_CHIPS: Readonly<Record<TacticId, string>> = Object.freeze({
  pressPace: 'Free volume',
  shootTakedowns: 'He cannot stop it',
  protectLead: 'Still scoring',
  headhunt: 'Same accuracy, more power',
  balanced: 'Keeps every option open',
});

// --- selection ---------------------------------------------------------------

/** The facts a corner line's `when` is evaluated against. */
function factsFor(
  temperament: CoachTemperament,
  tactic: TacticId,
  situation: CornerSituation,
): BeatFacts {
  return { ...situation, temperament, tacticId: tactic };
}

/** Does this line name a tactic — i.e. can it be a card, not just a feed line? */
export function isCardLine(line: NarrationLine): boolean {
  const clause = line.when?.tacticId;
  return !!clause && 'eq' in clause && typeof clause.eq === 'string';
}

/**
 * The coach's instruction for one tactic, or null if the pool has none.
 *
 * Null is a content defect rather than a runtime state — content/narration/
 * corner.json carries one unconditional line per temperament x tactic for
 * exactly this reason, and tests/corner-voice.spec.ts walks all twenty cells.
 * The caller degrades to the bare tactic label rather than throwing, on the same
 * principle as §16.6's "commentary off, tape on".
 *
 * Card lines carry no `{SLOT}`s — asserted in the spec, filtered here — so no
 * slot context is needed and the instruction is the template verbatim.
 */
export function coachInstruction(
  pool: readonly NarrationLine[],
  temperament: CoachTemperament,
  tactic: TacticId,
  situation: CornerSituation,
  roll: number,
): string | null {
  const facts = factsFor(temperament, tactic, situation);
  const candidates = pool.filter(
    (line) =>
      line.on === 'corner' &&
      isCardLine(line) &&
      slotsIn(line.text).length === 0 &&
      predicateHolds(line.when, facts),
  );
  if (candidates.length === 0) return null;
  return pickWeighted(topPriorityOnly(candidates), roll).text;
}

export interface CornerCard {
  tactic: TacticId;
  label: string;
  /** The coach's own words, or null when the pool cannot supply them. */
  instruction: string | null;
  consequence: string;
  recommended: boolean;
  /** False only on a recommended card whose chip has been shaded (see below). */
  honest: boolean;
}

export interface CornerAdvice {
  cards: CornerCard[];
  recommended: TacticId;
  /**
   * Whether the recommendation matches `idealTactic`.
   *
   * Never rendered — the player is not told whether the corner is right, which
   * is the entire point of §16.7. It is returned so tests can measure the rate
   * and so a later loop can report it after the fact.
   */
  sound: boolean;
}

export interface CornerAdviceInput {
  pool: readonly NarrationLine[];
  temperament: CoachTemperament;
  /** §16.8's coach acuity, 25..95. */
  acuity: number;
  /** The player's `fightIQ` attribute. */
  fightIQ: number;
  situation: CornerSituation;
  /** The bout seed. The advice stream is derived from it, never shared. */
  boutSeed: string;
}

/**
 * Build the between-rounds prompt.
 *
 * Pure and total: five cards always, in `CORNER_TACTICS` order, exactly one
 * marked recommended. Draw order is fixed — one for soundness, then one per
 * tactic — so the same seed and round reproduce the same prompt however many
 * times the bout is re-simulated underneath it.
 */
export function cornerAdvice(input: CornerAdviceInput): CornerAdvice {
  const { pool, temperament, acuity, fightIQ, situation, boutSeed } = input;
  const rng = mulberry32(seedFromString(`${boutSeed}:corner:${situation.round}`));

  const ideal = idealTactic(situation);
  const sound = rng.next() < adviceAccuracy(acuity, fightIQ);
  const recommended = sound
    ? ideal
    : (TEMPERAMENT_PREFERENCE[temperament].find((tactic) => tactic !== ideal) ?? ideal);

  const cards = CORNER_TACTICS.map((tactic) => {
    const roll = rng.next();
    const isRecommended = tactic === recommended;
    // §16.7: the chip is "accurate when the advice is sound and misleading when
    // it is not" — and only on the card being pushed. A player reading four
    // honest chips and one shaded one has been misled about the recommendation,
    // which is the failure mode a bad corner actually produces; shading all five
    // would just be a coach who cannot describe the sport.
    //
    // The analytical temperament is the stated exception: §16.7 gives it "the
    // most accurate consequence chip", so it can still read the round wrong and
    // recommend the wrong thing, but what it says about the trade stays true.
    // That is a genuinely different kind of bad corner to have, and it is the
    // one the player can most easily catch.
    const honest = !isRecommended || sound || temperament === 'analytical';
    return {
      tactic,
      label: TACTIC_LABELS[tactic],
      instruction: coachInstruction(pool, temperament, tactic, situation, roll),
      consequence: honest ? HONEST_CHIPS[tactic] : MISLEADING_CHIPS[tactic],
      recommended: isRecommended,
      honest,
    };
  });

  return { cards, recommended, sound };
}
