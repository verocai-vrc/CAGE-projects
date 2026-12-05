// Loop 9.10: gesture difficulty and scoring, pure. How hard each fight-prompt
// gesture is (from stats and state) and how a gesture result scores into a
// performance in [-1, +1]. No DOM, no clock, no Math.random: seeded parts come
// from the prompt seed (`${boutSeed}:prompt:${index}`). Starting constants live
// in balance.json's `qte` block.

import { balance } from '../content';
import { mulberry32, seedFromString } from '../engine';
import type { ActionDef, Attributes } from '../engine';

export type Dir = 'left' | 'right' | 'up' | 'down';
export type GestureSpec =
  | { gesture: 'tap'; zoneStart: number; zoneWidth: number; periodMs: number }
  | { gesture: 'swipe'; direction: Dir; windowMs: number; tellMs: number }
  | { gesture: 'hold'; sweetStart: number; sweetWidth: number; chargeMs: number }
  | { gesture: 'mash'; tapsNeeded: number; timeMs: number }
  | { gesture: 'none' };
export type TapSpec = Extract<GestureSpec, { gesture: 'tap' }>;
export type SwipeSpec = Extract<GestureSpec, { gesture: 'swipe' }>;
export type HoldSpec = Extract<GestureSpec, { gesture: 'hold' }>;
export type MashSpec = Extract<GestureSpec, { gesture: 'mash' }>;

export interface QteInput {
  action: ActionDef;
  player: Attributes;
  opponent: Attributes;
  self: { stamina: number; hurt: boolean; cut: number };
  firstTime: boolean;
  seed: string;
}

const DIRS: Dir[] = ['left', 'right', 'up', 'down'];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function stateMultiplier(input: QteInput): number {
  const m = balance.qte.stateMult;
  const { stamina, hurt, cut } = input.self;
  return (stamina < m.lowStaminaBelow ? m.lowStamina : 1)
    * (hurt ? m.hurt : 1)
    * (1 - m.cutPerLevel * cut)
    * (input.firstTime ? m.firstTime : 1);
}

export function qteSpec(input: QteInput): GestureSpec {
  const { action, player, opponent } = input;
  const q = balance.qte;
  const mult = stateMultiplier(input);
  const rng = mulberry32(seedFromString(input.seed));
  switch (action.gesture) {
    case 'tap': {
      const raw = q.tap.baseWidth
        + ((player.technique + player.speed) / 2 - 50) * q.tap.statSlope
        - (opponent.speed - 50) * q.tap.oppSpeedSlope;
      const zoneWidth = clamp(raw * mult, q.tap.minWidth, q.tap.maxWidth);
      const lo = q.tap.startMin;
      const hi = q.tap.startMax - zoneWidth;
      return { gesture: 'tap', zoneStart: lo + rng.next() * (hi - lo), zoneWidth, periodMs: q.tap.periodMs };
    }
    case 'swipe': {
      const raw = q.swipe.baseWindowMs
        + (player.speed - 50) * q.swipe.speedSlope
        + (player.fightIQ - 50) * q.swipe.iqWindowSlope;
      const windowMs = clamp(raw * mult, q.swipe.minWindowMs, q.swipe.maxWindowMs);
      const tellMs = clamp((player.fightIQ - q.swipe.tellIqBase) * q.swipe.iqTellSlope, q.swipe.minTellMs, q.swipe.maxTellMs);
      const drawn = DIRS[Math.min(3, Math.floor(rng.next() * 4))];
      const direction: Dir = action.id === 'sprawl' ? 'down' : action.id === 'getUp' ? 'up' : drawn;
      return { gesture: 'swipe', direction, windowMs, tellMs };
    }
    case 'hold': {
      const stat = action.pillar === 'striking' ? player.power
        : action.pillar === 'grappling' ? Math.max(player.wrestling, player.groundControl)
        : player.chin;
      const sweetWidth = clamp((q.hold.baseWidth + (stat - 50) * q.hold.statSlope) * mult, q.hold.minWidth, q.hold.maxWidth);
      const lo = q.hold.startMin;
      const hi = q.hold.startMax - sweetWidth;
      return { gesture: 'hold', sweetStart: lo + rng.next() * (hi - lo), sweetWidth, chargeMs: q.hold.chargeMs };
    }
    case 'mash': {
      const [own, opp] = action.pillar === 'grappling'
        ? [player.wrestling, opponent.wrestling]
        : [player.power, opponent.chin];
      const tapsNeeded = clamp(Math.round(q.mash.baseTaps + (opp - own) * q.mash.statSlope), q.mash.minTaps, q.mash.maxTaps);
      const timeMs = q.mash.baseTimeMs * (q.mash.staminaFloor + q.mash.staminaWeight * input.self.stamina / 100) * mult;
      return { gesture: 'mash', tapsNeeded, timeMs };
    }
    default:
      return { gesture: 'none' };
  }
}

/** `position` is the marker's place in [0,1] at the tap; null means no tap.
 * Every scorer returns -1 for non-finite input (NaN, Infinity). */
export function scoreTap(position: number | null, spec: TapSpec): number {
  if (position === null || !Number.isFinite(position)) return -1;
  const end = spec.zoneStart + spec.zoneWidth;
  if (position >= spec.zoneStart && position <= end) {
    const centre = spec.zoneStart + spec.zoneWidth / 2;
    return 1 - 0.5 * Math.abs(position - centre) / (spec.zoneWidth / 2);
  }
  const distance = position < spec.zoneStart ? spec.zoneStart - position : position - end;
  return -Math.min(1, distance / balance.qte.tap.missScale);
}

/** The strike lands `strikeMs` after the start; the cue (the opponent's tell)
 * shows `tellMs` before it, so more fight IQ means more warning. */
export function swipeCueAt(spec: SwipeSpec): number {
  return balance.qte.swipe.strikeMs - spec.tellMs;
}
/** The last moment a swipe still counts: `windowMs` after the strike. */
export function swipeDeadline(spec: SwipeSpec): number {
  return balance.qte.swipe.strikeMs + spec.windowMs;
}

/** `reactionMs` is measured from the cue (`swipeCueAt`); negative means the
 * swipe came before it. The scoring window runs from the cue to the deadline,
 * `tellMs + windowMs` long, so extra tell is extra time to react. */
export function scoreSwipe(dir: Dir | null, reactionMs: number, spec: SwipeSpec): number {
  const window = spec.tellMs + spec.windowMs;
  if (!Number.isFinite(reactionMs) || dir !== spec.direction || reactionMs < 0 || reactionMs > window) return -1;
  return 1 - 0.5 * reactionMs / window;
}

/** `charge` is in [0,1] at release; null means never released. Releasing past
 * the sweet spot but before full charge scores like an early release, mirrored
 * over the remaining charge, so it runs continuously down to -1 at charge 1. */
export function scoreHold(charge: number | null, spec: HoldSpec): number {
  if (charge === null || !Number.isFinite(charge) || charge >= 1) return -1;
  const end = spec.sweetStart + spec.sweetWidth;
  if (charge >= spec.sweetStart && charge <= end) {
    const mid = spec.sweetStart + spec.sweetWidth / 2;
    return 1 - 0.5 * Math.abs(charge - mid) / (spec.sweetWidth / 2);
  }
  if (charge < spec.sweetStart) return -Math.min(1, (spec.sweetStart - charge) / spec.sweetStart);
  return -Math.min(1, (charge - end) / (1 - end));
}

export function scoreMash(taps: number, spec: MashSpec): number {
  if (!Number.isFinite(taps)) return -1;
  return clamp(2 * taps / spec.tapsNeeded - 1, -1, 1);
}
