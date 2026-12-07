// Loop 9.14: what fight night is waiting on. Pure (no DOM, clock or RNG): the
// screen asks these on every render and a test can ask them the same way.

import type { ActiveBout } from '../career/bout';
import type { FightEvent, GamePlanId } from '../engine/types';
import type { Beat } from '../narration/beats';

/** Prompt indexes the player has dealt with: answered, or left on Automático. */
export function handledPrompts(bout: Pick<ActiveBout, 'prompts' | 'autoPrompts'>): Set<number> {
  return new Set<number>([...Object.keys(bout.prompts).map(Number), ...bout.autoPrompts]);
}

/** The pre-fight plan has not been chosen yet. */
export function pendingPlan(bout: Pick<ActiveBout, 'plans'>): boolean {
  return bout.plans[1] === undefined;
}

/**
 * The prompt the screen must stop for: the one whose `promptSetup` beat is the
 * next to reveal (`beats[revealed]`) and that the player has not handled.
 * Null when the next beat is anything else.
 */
export function pendingPrompt(
  beats: Beat[],
  revealed: number,
  events: FightEvent[],
  bout: Pick<ActiveBout, 'prompts' | 'autoPrompts'>,
): number | null {
  const next = beats[revealed];
  if (!next || next.kind !== 'promptSetup') return null;
  const index = Number(next.facts.index);
  if (handledPrompts(bout).has(index)) return null;
  // The setup beat sits just before its prompt event.
  const event = events[next.throughEvent + 1];
  if (!event || event.t !== 'prompt' || event.index !== index) return null;
  return index;
}

/**
 * "Pular para o fim": every decision still open is left to the automatic rule.
 * Fills the pre-fight plan with `defaultPlan` when none was chosen, and puts
 * every prompt in `events` that has no answer and is not already on auto into
 * `autoPrompts`, once. Corner rounds need no record: an unrecorded round
 * already follows the plan and the automatic cut rule.
 *
 * Nothing here changes the simulation: an unanswered prompt already plays the
 * plan's default at performance 0, and the default plan is what an empty
 * `plans` meant. So the revealed result stays valid without a re-run.
 *
 * It also records every round as watched, so a reload lands on the result
 * instead of re-asking a corner whose outcome the player has already seen.
 */
export function skipToEnd(bout: ActiveBout, events: FightEvent[], defaultPlan: GamePlanId): ActiveBout {
  const handled = handledPrompts(bout);
  const added: number[] = [];
  for (const event of events) {
    if (event.t !== 'prompt' || handled.has(event.index)) continue;
    handled.add(event.index);
    added.push(event.index);
  }
  const plans = pendingPlan(bout) ? { ...bout.plans, 1: defaultPlan } : bout.plans;
  const roundsRevealed = events.reduce((last, event) => Math.max(last, event.round), bout.roundsRevealed);
  if (added.length === 0 && plans === bout.plans && roundsRevealed === bout.roundsRevealed) return bout;
  return { ...bout, plans, roundsRevealed, autoPrompts: [...bout.autoPrompts, ...added] };
}
