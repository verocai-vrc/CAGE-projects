// Loop 9.14: what fight night is waiting on. Pure (no DOM, clock or RNG): the
// screen asks these on every render and a test can ask them the same way.

import type { ActiveBout } from '../career/bout';
import type { FightEvent, GamePlanId, PromptInput, TacticId } from '../engine/types';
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

/**
 * The round whose corner is waiting: the last revealed event is a horn, another
 * round is scheduled, and the player has neither called a tactic for it nor sent
 * the corner to work the cut.
 */
export function pendingCorner(
  events: FightEvent[],
  revealCount: number,
  bout: Pick<ActiveBout, 'tactics' | 'cutWork'>,
  rounds: number,
): number | null {
  const last = events[revealCount - 1];
  if (last?.t !== 'roundEnd' || last.round >= rounds) return null;
  const next = last.round + 1;
  if (bout.tactics[next] !== undefined || bout.cutWork[next] === true) return null;
  return next;
}

/** `fighterId`'s cut level after the first `revealCount` events. */
export function cutLevelAt(events: FightEvent[], revealCount: number, fighterId: string): number {
  let level = 0;
  for (let i = 0; i < revealCount && i < events.length; i++) {
    const event = events[i];
    if ((event.t === 'cut' || event.t === 'cutWork') && event.who === fighterId) level = event.level;
  }
  return level;
}

/** The last round watched to its end; every round once the whole bout is revealed. */
export function watchedRounds(beats: Beat[], revealed: number, endRound: number): number {
  if (revealed >= beats.length) return endRound;
  let last = 0;
  for (let i = 0; i < revealed; i++) {
    if (beats[i].kind === 'roundEnd') last = beats[i].round;
  }
  return last;
}

// --- recording ---------------------------------------------------------------

/** The game plan from `round` onwards; round 1 is the pre-fight choice. */
export function withPlan(bout: ActiveBout, round: number, plan: GamePlanId): ActiveBout {
  return { ...bout, plans: { ...bout.plans, [round]: plan } };
}

/**
 * A corner call. A cut fighter who takes instructions has declined the cut
 * work: left unrecorded, the automatic rule could work the cut anyway and the
 * call would be forgone.
 */
export function withTactic(bout: ActiveBout, round: number, tactic: TacticId, cutLevel: number): ActiveBout {
  const cutWork = cutLevel > 0 ? { ...bout.cutWork, [round]: false } : bout.cutWork;
  return { ...bout, tactics: { ...bout.tactics, [round]: tactic }, cutWork };
}

/** The corner spends the minute on the cut, and gives no instructions. */
export function withCutWork(bout: ActiveBout, round: number): ActiveBout {
  return { ...bout, cutWork: { ...bout.cutWork, [round]: true } };
}

/** "Automático" at the corner: take the call, leave the cut to the automatic rule. */
export function withAutoCorner(bout: ActiveBout, round: number, tactic: TacticId): ActiveBout {
  return { ...bout, tactics: { ...bout.tactics, [round]: tactic } };
}

export function withPromptAnswer(bout: ActiveBout, index: number, input: PromptInput): ActiveBout {
  if (handledPrompts(bout).has(index)) return bout;
  return { ...bout, prompts: { ...bout.prompts, [index]: input } };
}

export function withAutoPrompt(bout: ActiveBout, index: number): ActiveBout {
  if (handledPrompts(bout).has(index)) return bout;
  return { ...bout, autoPrompts: [...bout.autoPrompts, index] };
}
