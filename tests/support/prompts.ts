// Test support for Loop 9.7's prompts: answering them the way FightScreen will.

import { actions } from '../../src/content';
import type { FightEvent, FightResult, PromptInput, PromptInputs, PromptSituation } from '../../src/engine/types';

export type PromptEvent = Extract<FightEvent, { t: 'prompt' }>;

/** An action of `situation` other than `current` (every situation offers at least two). */
export function anotherAction(situation: PromptSituation, current: string): string {
  const other = actions.find((action) => action.situation === situation && action.id !== current);
  if (!other) throw new Error(`no alternative action for ${situation}`);
  return other.id;
}

/**
 * Answer a bout's prompts one at a time, re-simulating after each — the way the
 * fight screen records them. `answer` sees each prompt as the engine posed it
 * and returns an input, or null to leave it on auto. Prefix stability is what
 * makes this terminate: an answer never moves an earlier prompt.
 */
export function answerPrompts(
  simulate: (inputs: PromptInputs) => FightResult,
  answer: (prompt: PromptEvent) => PromptInput | null,
): FightResult {
  const inputs: PromptInputs = {};
  const declined = new Set<number>();
  for (;;) {
    const result = simulate({ ...inputs });
    const next = result.events.find(
      (event): event is PromptEvent =>
        event.t === 'prompt' && inputs[event.index] === undefined && !declined.has(event.index),
    );
    if (!next) return result;
    const input = answer(next);
    if (input) inputs[next.index] = input;
    else declined.add(next.index);
  }
}

/**
 * The standard samples' played half (it replaces the old moment overrides
 * `{ 0: 0.9, 1: -0.9, 2: 0.5, 3: -0.5 }`): the first four prompts answered,
 * alternating the plan's action and another one, at those performances.
 */
export function firstFourPlayed(prompt: PromptEvent): PromptInput | null {
  const performances = [0.9, -0.9, 0.5, -0.5];
  if (prompt.index >= performances.length) return null;
  const action = prompt.index % 2 === 0 ? prompt.action : anotherAction(prompt.situation, prompt.action);
  return { action, performance: performances[prompt.index] };
}
