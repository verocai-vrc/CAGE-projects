// Loop 9.13 — plan options from the scouting report (DESIGN.md §16.5).
//
// The player's own default plan is always recommended. The first shown
// tendency that points at a different plan recommends that plan too, with the
// tendency as its reason. Tendencies come from `tendenciesFor`, so at low
// fight IQ the reason can be a false one — the honesty rule, shown with the
// same confidence as a true one.

import type { Fighter, GamePlan, GamePlanId, RNG } from '../engine';
import { defaultPlanFor } from '../engine';
import { gamePlans } from '../content';
import { tendenciesFor, type DescriptorId } from './identity';

export interface PlanOption {
  plan: GamePlan;
  recommended: boolean;
  reason: DescriptorId | null;
}

const PLAN_FOR_TENDENCY: Record<DescriptorId, GamePlanId> = {
  'suspect-chin': 'pressure',
  'chain-wrestler': 'distance',
  'top-control-grinder': 'distance',
  'front-runner': 'counter',
  'pressure-striker': 'counter',
  technician: 'groundEarly',
  'late-rounds-grinder': 'pressure',
  granite: 'groundEarly',
  'reads-the-fight': 'distance',
};

export function planOptions(player: Fighter, opponent: Fighter, rng: RNG): PlanOption[] {
  const own = defaultPlanFor(player.archetype);
  const tendencies = tendenciesFor(opponent, player.attributes.fightIQ, rng);
  const hint = tendencies.find((t) => PLAN_FOR_TENDENCY[t.id] !== own);
  const hinted = hint ? PLAN_FOR_TENDENCY[hint.id] : null;

  return gamePlans.map((plan) => {
    if (plan.id === own) return { plan, recommended: true, reason: null };
    if (plan.id === hinted && hint) return { plan, recommended: true, reason: hint.id };
    return { plan, recommended: false, reason: null };
  });
}
