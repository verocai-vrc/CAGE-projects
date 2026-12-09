// Loop 9.11: the gesture pad. It maps pointer, keyboard and visibility events
// onto the pure machine in src/fight/gestures.ts and shows the cue. Time is read
// here (performance.now) and passed in; requestAnimationFrame sends `tick`. The
// marker is positioned from JS each frame, never by a CSS transition, so it keeps
// moving under [data-rm] (its sweep is essential, not decoration).

import { useEffect, useRef, useState } from 'preact/hooks';
import { swipeCueAt, swipeDeadline, type Dir, type GestureSpec } from '../../fight/qte';
import {
  gestureElapsed, gestureLimitMs, initialGesture, stepGesture,
  type GestureEvent, type GestureState,
} from '../../fight/gestures';
import { t } from '../../i18n';
import styles from './GesturePad.module.css';

const SWIPE_PX = 24;
const KEY_DIR: Record<string, Dir> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const isActionKey = (key: string) => key === ' ' || key === 'Enter';

export interface GesturePadProps {
  spec: GestureSpec;
  onResolve: (performance: number) => void;
  autoFocus?: boolean;
  /** Loop 9.16: one line of how-to, shown the first time a gesture appears. */
  tip?: string;
}

export function GesturePad({ spec, onResolve, autoFocus = false, tip }: GesturePadProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const specRef = useRef(spec);
  specRef.current = spec;
  const onResolveRef = useRef(onResolve);
  onResolveRef.current = onResolve;
  const stateRef = useRef<GestureState>(initialGesture());
  const resolvedRef = useRef(false);
  const pointerRef = useRef<{ id: number; x: number; y: number; swiped: boolean } | null>(null);
  const [view, setView] = useState<{ state: GestureState; now: number }>({ state: initialGesture(), now: 0 });

  const dispatch = (event: GestureEvent) => {
    const next = stepGesture(specRef.current, stateRef.current, event);
    stateRef.current = next;
    if (next.phase === 'done' && next.result !== null && !resolvedRef.current) {
      resolvedRef.current = true;
      onResolveRef.current(next.result);
    }
    setView({ state: next, now: performance.now() });
  };

  useEffect(() => {
    dispatch({ type: 'start', t: performance.now() });
    let raf = 0;
    const frame = () => {
      const now = performance.now();
      if (stateRef.current.phase === 'armed') dispatch({ type: 'start', t: now });
      else dispatch({ type: 'tick', t: now });
      if (stateRef.current.phase !== 'done') raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const onVisibility = () => dispatch({ type: document.hidden ? 'hide' : 'show', t: performance.now() });
    document.addEventListener('visibilitychange', onVisibility);
    if (autoFocus) rootRef.current?.focus();
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // A cancel drops back to armed; the next frame starts a fresh attempt.
  const cancel = () => {
    pointerRef.current = null;
    dispatch({ type: 'cancel' });
  };

  const onPointerDown = (e: PointerEvent) => {
    // One finger drives tap, hold and swipe. Mash counts every touch, so a
    // second thumb landing while the first is down is a tap, not a dropped one.
    if (pointerRef.current) {
      if (specRef.current.gesture === 'mash') dispatch({ type: 'down', t: performance.now() });
      return;
    }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    pointerRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, swiped: false };
    dispatch({ type: 'down', t: performance.now() });
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = pointerRef.current;
    if (!p || p.id !== e.pointerId || p.swiped || specRef.current.gesture !== 'swipe') return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    p.swiped = true;
    const dir: Dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    dispatch({ type: 'swipe', dir, t: performance.now() });
  };
  const onPointerUp = (e: PointerEvent) => {
    const p = pointerRef.current;
    if (!p || p.id !== e.pointerId) return;
    pointerRef.current = null;
    dispatch({ type: 'up', t: performance.now() });
  };
  const onPointerCancel = (e: PointerEvent) => {
    if (pointerRef.current && pointerRef.current.id === e.pointerId) cancel();
  };
  const onLostCapture = (e: PointerEvent) => {
    // Capture lost with no `up` first: the touch was taken from us.
    if (pointerRef.current && pointerRef.current.id === e.pointerId) cancel();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const dir = KEY_DIR[e.key];
    if (dir) {
      e.preventDefault();
      if (!e.repeat) dispatch({ type: 'swipe', dir, t: performance.now() });
    } else if (isActionKey(e.key)) {
      e.preventDefault();
      dispatch({ type: 'press', t: performance.now(), repeat: e.repeat });
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (isActionKey(e.key)) dispatch({ type: 'up', t: performance.now() });
  };

  const { state, now } = view;
  const attrs: Record<string, string | number> = { 'data-gesture': spec.gesture };
  if (spec.gesture === 'tap') {
    attrs['data-zone-start'] = spec.zoneStart; attrs['data-zone-width'] = spec.zoneWidth; attrs['data-period-ms'] = spec.periodMs;
  } else if (spec.gesture === 'swipe') {
    attrs['data-direction'] = spec.direction; attrs['data-window-ms'] = spec.windowMs; attrs['data-tell-ms'] = spec.tellMs;
    attrs['data-cue-at'] = swipeCueAt(spec); attrs['data-deadline'] = swipeDeadline(spec);
  } else if (spec.gesture === 'hold') {
    attrs['data-sweet-start'] = spec.sweetStart; attrs['data-sweet-width'] = spec.sweetWidth; attrs['data-charge-ms'] = spec.chargeMs;
  } else if (spec.gesture === 'mash') {
    attrs['data-taps-needed'] = spec.tapsNeeded; attrs['data-time-ms'] = spec.timeMs;
  }
  if (state.phase !== 'armed') attrs['data-started-at'] = state.startedAt;
  attrs['data-phase'] = state.phase;

  if (spec.gesture === 'none') return <div {...attrs} />;

  const elapsed = state.phase === 'running' ? gestureElapsed(state, state.pausedAt ?? now) : 0;
  let label: string;
  let aria: string;
  let body: preact.ComponentChildren;
  if (spec.gesture === 'tap') {
    label = t('gestures.tap.label'); aria = t('gestures.tap.aria');
    const pos = ((elapsed % spec.periodMs) / spec.periodMs) * 100;
    body = (
      <div class={styles.track}>
        <div class={styles.zone} style={{ left: `${spec.zoneStart * 100}%`, width: `${spec.zoneWidth * 100}%` }} />
        <div class={styles.marker} style={{ left: `${pos}%` }} />
      </div>
    );
  } else if (spec.gesture === 'swipe') {
    aria = t('gestures.swipe.aria');
    const cued = elapsed >= swipeCueAt(spec);
    label = cued ? t(`gestures.swipe.${spec.direction}`) : t('gestures.swipe.wait');
    body = <div class={`${styles.arrow} ${styles[spec.direction]} ${cued ? styles.cued : ''}`} aria-hidden="true" />;
  } else if (spec.gesture === 'hold') {
    label = t('gestures.hold.label'); aria = t('gestures.hold.aria');
    const charge = state.downAt === null ? 0 : Math.min(1, (elapsed - state.downAt) / spec.chargeMs);
    body = (
      <div class={styles.track}>
        <div class={styles.zone} style={{ left: `${spec.sweetStart * 100}%`, width: `${spec.sweetWidth * 100}%` }} />
        <div class={styles.fill} style={{ width: `${charge * 100}%` }} />
      </div>
    );
  } else {
    label = t('gestures.mash.label'); aria = t('gestures.mash.aria');
    const left = Math.max(0, 1 - elapsed / gestureLimitMs(spec));
    body = (
      <>
        <div class={styles.track}><div class={styles.fill} style={{ width: `${Math.min(1, state.taps / spec.tapsNeeded) * 100}%` }} /></div>
        <div class={styles.track}><div class={styles.time} style={{ width: `${left * 100}%` }} /></div>
        <span class={styles.count}>{t('gestures.mash.count', { n: state.taps, total: spec.tapsNeeded })}</span>
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      class={styles.pad}
      role="button"
      tabIndex={0}
      aria-label={aria}
      aria-describedby={tip ? 'gesture-tip' : undefined}
      {...attrs}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostCapture}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <span class={styles.label}>{label}</span>
      {body}
      {tip && <span id="gesture-tip" class={styles.tip} data-tip>{tip}</span>}
    </div>
  );
}
