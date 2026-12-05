// Loop 9.11: the gesture state machine, pure. The pad (src/ui/gestures) turns
// pointer, keyboard and visibility events into these; every time is passed in
// (the pad reads performance.now()), so the same events always give the same
// result. No DOM, no clock, no Math.random.

import { scoreHold, scoreMash, scoreSwipe, scoreTap, swipeCueAt, swipeDeadline } from './qte';
import type { Dir, GestureSpec } from './qte';

export type GestureEvent =
  | { type: 'start'; t: number } | { type: 'down'; t: number } | { type: 'up'; t: number }
  | { type: 'swipe'; dir: Dir; t: number } | { type: 'press'; t: number; repeat: boolean }
  | { type: 'cancel' } | { type: 'hide'; t: number } | { type: 'show'; t: number } | { type: 'tick'; t: number };

export interface GestureState {
  phase: 'armed' | 'running' | 'done';
  startedAt: number;
  /** Set while the page is hidden; null otherwise. */
  pausedAt: number | null;
  pausedMs: number;
  taps: number;
  /** Elapsed time (pauses removed) at which a hold began, or null. */
  downAt: number | null;
  result: number | null;
}

/** A tap or hold nobody answers times out after this many periods / charges. */
const IDLE_CYCLES = 3;

export function initialGesture(): GestureState {
  return { phase: 'armed', startedAt: 0, pausedAt: null, pausedMs: 0, taps: 0, downAt: null, result: null };
}

/** Elapsed ms since the start, with time spent hidden removed. */
export function gestureElapsed(state: GestureState, t: number): number {
  return t - state.startedAt - state.pausedMs;
}

/** The longest a gesture can run before it times out, in elapsed ms. */
export function gestureLimitMs(spec: GestureSpec): number {
  switch (spec.gesture) {
    case 'tap': return spec.periodMs * IDLE_CYCLES;
    case 'swipe': return swipeDeadline(spec);
    case 'hold': return spec.chargeMs * IDLE_CYCLES;
    case 'mash': return spec.timeMs;
    default: return 0;
  }
}

const finish = (s: GestureState, result: number): GestureState => ({ ...s, phase: 'done', result, downAt: null });

function timeout(spec: GestureSpec, s: GestureState): GestureState {
  switch (spec.gesture) {
    case 'tap': return finish(s, scoreTap(null, spec));
    case 'swipe': return finish(s, scoreSwipe(null, 0, spec));
    case 'hold': return finish(s, scoreHold(null, spec));
    case 'mash': return finish(s, scoreMash(s.taps, spec));
    default: return finish(s, 0);
  }
}

export function stepGesture(spec: GestureSpec, state: GestureState, event: GestureEvent): GestureState {
  if (state.phase === 'done') return state;
  if (event.type === 'cancel') return initialGesture();
  if (event.type === 'start') {
    if (state.phase !== 'armed') return state;
    const running: GestureState = { ...initialGesture(), phase: 'running', startedAt: event.t };
    return spec.gesture === 'none' ? finish(running, 0) : running;
  }
  if (state.phase !== 'running') return state;

  if (event.type === 'hide') return state.pausedAt === null ? { ...state, pausedAt: event.t } : state;
  if (event.type === 'show') {
    if (state.pausedAt === null) return state;
    return { ...state, pausedAt: null, pausedMs: state.pausedMs + Math.max(0, event.t - state.pausedAt) };
  }
  if (state.pausedAt !== null) return state; // input while hidden is ignored

  const elapsed = gestureElapsed(state, event.t);
  // Anything that arrives after the limit finishes the gesture first, so a
  // late input cannot score and a stalled frame cannot extend the time.
  if (spec.gesture === 'mash' || spec.gesture === 'swipe' || event.type === 'tick') {
    if (elapsed > gestureLimitMs(spec)) return timeout(spec, state);
  }
  if (event.type === 'tick') {
    if (spec.gesture === 'hold' && state.downAt !== null && (elapsed - state.downAt) / spec.chargeMs >= 1) {
      return finish(state, scoreHold(1, spec));
    }
    return state;
  }

  const isPress = event.type === 'down' || (event.type === 'press' && !event.repeat);
  switch (spec.gesture) {
    case 'tap': {
      if (!isPress) return state;
      const position = (((elapsed % spec.periodMs) + spec.periodMs) % spec.periodMs) / spec.periodMs;
      return finish(state, scoreTap(position, spec));
    }
    case 'swipe':
      if (event.type !== 'swipe') return state;
      return finish(state, scoreSwipe(event.dir, elapsed - swipeCueAt(spec), spec));
    case 'hold':
      if (isPress) return state.downAt === null ? { ...state, downAt: elapsed } : state;
      if (event.type === 'up' && state.downAt !== null) {
        return finish(state, scoreHold((elapsed - state.downAt) / spec.chargeMs, spec));
      }
      return state;
    case 'mash': {
      if (!isPress) return state;
      const taps = state.taps + 1;
      return taps >= spec.tapsNeeded ? finish({ ...state, taps }, scoreMash(taps, spec)) : { ...state, taps };
    }
    default:
      return state;
  }
}
