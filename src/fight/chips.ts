// Loop 9.14: the consequence chip on a prompt card, read from the action's own
// data so a retune of actions.json can never leave a card describing an old
// trade. Pure: no DOM, clock or RNG.
//
// A chip is at most two parts, a gain and a cost:
//   gain  the action's immediate effect (a takedown, an escape...), or else its
//         largest benefit on success
//   cost  its largest drawback on success, or else its largest drawback on a
//         failure, marked "se falhar"
// Benefits and drawbacks rank by kind first (attack/defence/control points,
// then power, then takedown chance, then stamina), then by size within a kind.

import { t } from '../i18n';
import type { ActionDef, WindowMods } from '../engine/types';

type ModKey = Exclude<keyof WindowMods, 'ticks'>;

const POINT_KEYS: readonly ModKey[] = ['ownStriking', 'ownDefence', 'groundStriking', 'control', 'escape'];

interface Part {
  key: ModKey;
  /** true when this modifier helps the acting side. */
  gain: boolean;
  tier: number;
  size: number;
}

function partsOf(mods: WindowMods): Part[] {
  const parts: Part[] = [];
  for (const key of POINT_KEYS) {
    const v = mods[key];
    if (v) parts.push({ key, gain: v > 0, tier: 0, size: Math.abs(v) });
  }
  if (mods.power !== undefined && mods.power !== 1) {
    parts.push({ key: 'power', gain: mods.power > 1, tier: 1, size: Math.abs(mods.power - 1) });
  }
  if (mods.takedownChance) parts.push({ key: 'takedownChance', gain: true, tier: 2, size: mods.takedownChance });
  // Drain is a cost when positive: it adds to the stamina spent per tick.
  if (mods.drain) parts.push({ key: 'drain', gain: mods.drain < 0, tier: 3, size: Math.abs(mods.drain) });
  return parts.sort((a, b) => a.tier - b.tier || b.size - a.size);
}

function word(part: Part): string {
  return t(`prompts.chip.${part.key}.${part.gain ? 'gain' : 'cost'}`);
}

export function actionChip(action: ActionDef): string {
  const success = partsOf(action.onSuccess);
  const fail = partsOf(action.onFail);

  const bestGain = success.find((p) => p.gain);
  const gain = action.immediate
    ? t(`prompts.chip.immediate.${action.immediate}`)
    : bestGain ? word(bestGain) : null;

  const successCost = success.find((p) => !p.gain);
  const failCost = fail.find((p) => !p.gain);
  const cost = successCost
    ? word(successCost)
    : failCost ? t('prompts.chip.ifFail', { chip: word(failCost) }) : null;

  return [gain, cost].filter((part): part is string => part !== null).join(' · ');
}
