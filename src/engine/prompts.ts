// engine/prompts.ts — Loop 9.7: decision prompts (spec M9-C, M9-D, M9-G).
//
// A prompt is an exchange both corners take part in. Side a (always the
// player) answers with a recorded `PromptInput`, a lab policy, or — the
// auto-resolve path — its game plan's default action at performance 0. Side b
// always plays its own plan's default for the mirrored situation. Exactly one
// rng.next() decides the exchange, whoever answered it, and the outcome opens
// a "window" of modifiers on each side for the next few ticks.
//
// This file holds the pieces that need no fight internals: the catalogue
// lookups, game-plan resolution, situation mirroring, the exchange roll and
// window bookkeeping. fight.ts decides WHEN a prompt fires and applies the
// action's immediate effect (a takedown, an escape, a submission), because
// those touch the position, the tape and the strike path it owns.
//
// The property everything here protects (spec §5.2, M9 exit gate): an input at
// prompt k never changes any event before prompt k's own event. It holds by
// construction — whether a prompt fires, and in which situation, is decided
// from state before the exchange, and the input is read only inside it.
//
// Pure: no Math.random, Date, or DOM. Every draw goes through the caller's rng.

import { actions, balance, gamePlans } from '../content';
import { rollLogistic, type RNG } from './rng';
import type { Pillars } from './round';
import type {
  ActionDef,
  GamePlan,
  GamePlanId,
  PromptInput,
  PromptInputs,
  PromptSituation,
  TacticId,
  Tactics,
  WeaknessId,
  WindowMods,
} from './types';

const ACTIONS_BY_ID: ReadonlyMap<string, ActionDef> = new Map(actions.map((action) => [action.id, action]));
const PLANS_BY_ID: ReadonlyMap<GamePlanId, GamePlan> = new Map(gamePlans.map((plan) => [plan.id, plan]));

/** The catalogue entry for an action id. Throws on an unknown id: content is validated, so this is a bug. */
export function actionById(id: string): ActionDef {
  const action = ACTIONS_BY_ID.get(id);
  if (!action) throw new Error(`unknown action '${id}'`);
  return action;
}

export function planById(id: GamePlanId): GamePlan {
  const plan = PLANS_BY_ID.get(id);
  if (!plan) throw new Error(`unknown game plan '${id}'`);
  return plan;
}

/**
 * The plan a fighter of this archetype brings when nobody chose one: the first
 * plan in plans.json whose `fitsArchetypes` names it. An archetype no plan
 * claims gets `distance`, the plan whose tactics are all `balanced` — the
 * closest thing to the engine's pre-plan default.
 */
export function defaultPlanFor(archetype: string): GamePlanId {
  return gamePlans.find((plan) => plan.fitsArchetypes.includes(archetype))?.id ?? 'distance';
}

/** Rule 1: the latest `byRound[k]` with k <= round, else the archetype's default. */
export function planIdAt(
  byRound: Record<number, GamePlanId> | undefined,
  round: number,
  archetype: string,
): GamePlanId {
  let chosen: GamePlanId | null = null;
  let chosenRound = -Infinity;
  for (const [key, planId] of Object.entries(byRound ?? {})) {
    const k = Number(key);
    if (k <= round && k > chosenRound) {
      chosen = planId;
      chosenRound = k;
    }
  }
  return chosen ?? defaultPlanFor(archetype);
}

/** Rule 1: a recorded corner call wins; otherwise the plan's tactic for the round (its last entry repeats). */
export function effectiveTactic(tactics: Tactics, fighterId: string, round: number, plan: GamePlan): TacticId {
  return tactics[fighterId]?.rounds[round] ?? plan.tactics[Math.min(round, plan.tactics.length) - 1];
}

const MIRROR: Readonly<Record<PromptSituation, PromptSituation>> = Object.freeze({
  feetOffence: 'feetDefence',
  feetDefence: 'feetOffence',
  takedownTheirs: 'takedownYours',
  takedownYours: 'takedownTheirs',
  groundTop: 'groundBottom',
  groundBottom: 'groundTop',
  subTheirs: 'subYours',
  subYours: 'subTheirs',
  hurtYou: 'hurtThem',
  hurtThem: 'hurtYou',
});

/** The same moment seen from the other corner. */
export function mirrorSituation(situation: PromptSituation): PromptSituation {
  return MIRROR[situation];
}

/** Hurt prompts are mandatory and spend no budget (spec M9-G). */
export function isHurtSituation(situation: PromptSituation): boolean {
  return situation === 'hurtYou' || situation === 'hurtThem';
}

/**
 * Rule 2's trigger: with `budgetLeft` prompts to place in `checksLeft`
 * remaining checks, fire with probability budgetLeft / checksLeft. Once the
 * budget left reaches the checks left the probability is 1, so a round that
 * reaches its last check always spends its whole budget.
 */
export function promptFires(draw: number, budgetLeft: number, checksLeft: number): boolean {
  return budgetLeft > 0 && checksLeft > 0 && draw < budgetLeft / checksLeft;
}

// --- Windows (rule 6) --------------------------------------------------------

/** A side's live window: the action's modifiers and the ticks it has left. */
export interface ActiveWindow {
  mods: WindowMods;
  left: number;
}

export function openWindow(mods: WindowMods): ActiveWindow {
  return { mods, left: mods.ticks };
}

const NO_MODS: WindowMods = Object.freeze({ ticks: 0 });

/** The modifiers in force right now — none once the window has run out. */
export function liveMods(active: ActiveWindow | null): WindowMods {
  return active && active.left > 0 ? active.mods : NO_MODS;
}

/**
 * One tick has passed. A window covers `ticks` ticks counting the one it opened
 * in, and runs on the tick clock alone — a round break does not close it.
 */
export function tickWindow(active: ActiveWindow | null): void {
  if (active && active.left > 0) active.left--;
}

// --- The exchange (rule 5) ---------------------------------------------------

export interface ExchangeSide {
  pillars: Pillars;
  stamina: number;
  fighter: { weakness: WeaknessId | null };
}

/**
 * The weakness that bites the DEFENDING side of an exchange (§16.5), from side
 * a's chair: `takedown-defense` for whoever defends a takedown (a in
 * takedownTheirs; b in takedownYours and when a shoots from feetOffence),
 * `striking-defense` for whoever defends a feet exchange (b in feetOffence, a
 * in feetDefence). Submission exchanges apply `submission-defense` in
 * fight.ts's finish roll instead, and the other situations have no defender in
 * §16.5's sense.
 */
function exchangeWeakness(situation: PromptSituation, actionA: ActionDef): { defender: 'a' | 'b'; id: WeaknessId } | null {
  switch (situation) {
    case 'takedownTheirs':
      return { defender: 'a', id: 'takedown-defense' };
    case 'takedownYours':
      return { defender: 'b', id: 'takedown-defense' };
    case 'feetOffence':
      return { defender: 'b', id: actionA.immediate === 'takedown' ? 'takedown-defense' : 'striking-defense' };
    case 'feetDefence':
      return { defender: 'a', id: 'striking-defense' };
    default:
      return null;
  }
}

export interface Exchange {
  actionA: ActionDef;
  actionB: ActionDef;
  success: boolean;
  played: boolean;
}

export type PromptPolicy = (situation: PromptSituation, defaultAction: string) => PromptInput | null;

function clampPerformance(performance: number): number {
  if (!Number.isFinite(performance)) return 0;
  return Math.max(-1, Math.min(1, performance));
}

/**
 * Resolve prompt `index` in `situation`.
 *
 * Side a's answer is the recorded input, else the policy's, else the plan
 * default. An answer naming an action that does not belong to the situation
 * (or no action at all) keeps its performance but plays the plan default — a
 * stale or malformed input must not be able to crash a bout or play an action
 * the situation does not offer.
 *
 * Exactly one rng.next(), whatever the answer: the roll is the engine's, and a
 * performance only tilts it, by at most balance.promptSkillSwing.
 */
export function resolveExchange(
  situation: PromptSituation,
  index: number,
  planA: GamePlan,
  planB: GamePlan,
  a: ExchangeSide,
  b: ExchangeSide,
  inputs: PromptInputs,
  policy: PromptPolicy | undefined,
  rng: RNG,
): Exchange {
  const defaultA = planA.defaults[situation];
  const recorded = inputs[index];
  const played = recorded !== undefined;
  const answer = recorded ?? policy?.(situation, defaultA) ?? null;

  const answered = answer ? ACTIONS_BY_ID.get(answer.action) : undefined;
  const actionA = answered && answered.situation === situation ? answered : actionById(defaultA);
  const performance = answer ? clampPerformance(answer.performance) : 0;
  const actionB = actionById(planB.defaults[mirrorSituation(situation)]);

  // A weakness comes off the defender's pillar before stamina scales it, as in
  // fight.ts's default rolls.
  const weakness = exchangeWeakness(situation, actionA);
  const penalty = (side: 'a' | 'b', runtime: ExchangeSide) =>
    weakness?.defender === side && runtime.fighter.weakness === weakness.id ? balance.weaknessPenalty : 0;
  const pillarA = a.pillars[actionA.pillar] - penalty('a', a);
  const pillarB = b.pillars[actionB.pillar] - penalty('b', b);
  const attack = (pillarA * a.stamina) / 100 + actionA.base + performance * balance.promptSkillSwing;
  const defence = (pillarB * b.stamina) / 100 + actionB.base;
  const success = rollLogistic(attack, defence, balance.kPrompt, rng);

  return { actionA, actionB, success, played };
}
