// fight/resume.ts — Loop 9.12: where a reloaded bout picks its beats back up.
//
// Pure (no DOM, clock or RNG). The save holds inputs; the engine re-simulates
// the whole bout, and this says which beat the player had not yet seen.

import type { ActiveBout } from '../career/bout';
import type { FightEvent } from '../engine/types';
import type { Beat } from '../narration/beats';

/**
 * The index of the first beat not yet seen.
 *
 * The later of two positions: the first beat after the last fully revealed
 * round, and the beat after the `promptOutcome` of the highest handled prompt
 * (answered or left on Automatico). Capped at the first unhandled prompt's
 * `promptSetup`, so a reload can never skip a decision nor repeat one the
 * player already made.
 */
export function resumeBeat(
  beats: Beat[],
  bout: Pick<ActiveBout, 'prompts' | 'autoPrompts' | 'roundsRevealed'>,
  events: FightEvent[],
): number {
  const handled = new Set<number>([
    ...Object.keys(bout.prompts).map(Number),
    ...bout.autoPrompts,
  ]);

  let position = 0;
  if (bout.roundsRevealed > 0) {
    const first = beats.findIndex((beat) => beat.round > bout.roundsRevealed);
    position = first === -1 ? beats.length : first;
  }

  // Event position of each prompt, by its prompt index.
  const eventAt = new Map<number, number>();
  events.forEach((event, i) => {
    if (event.t === 'prompt') eventAt.set(event.index, i);
  });

  let highest = -1;
  for (const index of handled) {
    if (eventAt.has(index) && index > highest) highest = index;
  }
  if (highest >= 0) {
    const at = eventAt.get(highest)!;
    const outcome = beats.find((beat) => beat.kind === 'promptOutcome' && beat.throughEvent === at);
    if (outcome) position = Math.max(position, outcome.index + 1);
  }

  // Never past the first prompt the player has not handled.
  let firstUnhandled: Beat | undefined;
  for (const beat of beats) {
    if (beat.kind === 'promptSetup' && !handled.has(Number(beat.facts.index))) {
      firstUnhandled = beat;
      break;
    }
  }
  if (firstUnhandled) position = Math.min(position, firstUnhandled.index);

  return position;
}
