// Public engine API surface (DESIGN.md §3). Code outside /engine should
// import only from here, not reach into individual engine files.

export { simulateFight } from './fight';
export { roundsFor, promptBudget, tierFor } from './tier';
export { mulberry32, seedFromString, rollLogistic } from './rng';
export type { RNG } from './rng';
export { computePillars } from './round';
export type { Pillars } from './round';

export type {
  Attributes,
  Fighter,
  FightTier,
  FightOptions,
  FightRecord,
  Injury,
  Origin,
  Pillar,
  Tactics,
  FighterPlan,
  TacticId,
  PromptSituation,
  Gesture,
  GamePlanId,
  Immediate,
  WindowMods,
  ActionDef,
  GamePlan,
  CutQuality,
  PositionState,
  MomentKind,
  FightEvent,
  FightMethod,
  FightResult,
  FightSummary,
  Scorecard,
  ArchetypeId,
  WeaknessId,
  TraitId,
  WeightClass,
} from './types';
