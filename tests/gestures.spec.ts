import { describe, expect, it } from 'vitest';
import { balance } from '../src/content';
import {
  initialGesture, stepGesture, type GestureEvent, type GestureState,
} from '../src/fight/gestures';
import {
  scoreHold, scoreMash, scoreSwipe, scoreTap,
  type GestureSpec, type HoldSpec, type MashSpec, type SwipeSpec, type TapSpec,
  swipeCueAt, swipeDeadline,
} from '../src/fight/qte';

const tap: TapSpec = { gesture: 'tap', zoneStart: 0.4, zoneWidth: 0.2, periodMs: 1000 };
const swipe: SwipeSpec = { gesture: 'swipe', direction: 'left', windowMs: 600, tellMs: 100 };
const hold: HoldSpec = { gesture: 'hold', sweetStart: 0.5, sweetWidth: 0.2, chargeMs: 1000 };
const mash: MashSpec = { gesture: 'mash', tapsNeeded: 5, timeMs: 2000 };

function run(spec: GestureSpec, events: GestureEvent[], from: GestureState = initialGesture()): GestureState {
  return events.reduce((s, e) => stepGesture(spec, s, e), from);
}
const started = (spec: GestureSpec, t = 1000) => run(spec, [{ type: 'start', t }]);

describe('gesture state machine', () => {
  it('starts armed and runs on start', () => {
    expect(initialGesture().phase).toBe('armed');
    const s = started(tap, 500);
    expect(s.phase).toBe('running');
    expect(s.startedAt).toBe(500);
  });

  it('cancel resets to armed with no result', () => {
    const s = run(hold, [{ type: 'start', t: 0 }, { type: 'down', t: 100 }, { type: 'cancel' }]);
    expect(s.phase).toBe('armed');
    expect(s.result).toBeNull();
    expect(s.downAt).toBeNull();
    expect(s.taps).toBe(0);
  });

  it('time while hidden does not count toward the limit', () => {
    // mash limit is 2000ms: 1500ms visible + 5000ms hidden is still inside it.
    let s = run(mash, [
      { type: 'start', t: 0 }, { type: 'tick', t: 1500 },
      { type: 'hide', t: 1500 }, { type: 'tick', t: 6000 }, { type: 'show', t: 6500 },
      { type: 'tick', t: 6900 },
    ]);
    expect(s.phase).toBe('running');
    expect(s.pausedMs).toBe(5000);
    s = stepGesture(mash, s, { type: 'tick', t: 7600 });
    expect(s.phase).toBe('done');
    // a tap scores against elapsed time with the pause removed
    const t = run(tap, [{ type: 'start', t: 0 }, { type: 'hide', t: 100 }, { type: 'show', t: 1100 }, { type: 'down', t: 1550 }]);
    expect(t.result).toBe(scoreTap(0.55, tap));
  });

  it('a repeated keydown does not count for mash and does not end a hold', () => {
    const m = run(mash, [
      { type: 'start', t: 0 },
      { type: 'press', t: 10, repeat: false }, { type: 'press', t: 20, repeat: true }, { type: 'press', t: 30, repeat: true },
    ]);
    expect(m.taps).toBe(1);
    const h = run(hold, [
      { type: 'start', t: 0 }, { type: 'press', t: 100, repeat: false },
      { type: 'press', t: 150, repeat: true }, { type: 'press', t: 200, repeat: true },
    ]);
    expect(h.phase).toBe('running');
    expect(h.downAt).toBe(100);
    const done = stepGesture(hold, h, { type: 'up', t: 600 });
    expect(done.result).toBe(scoreHold(0.5, hold));
  });

  it('a second tap after done is ignored', () => {
    const s = run(tap, [{ type: 'start', t: 0 }, { type: 'down', t: 500 }]);
    expect(s.phase).toBe('done');
    const again = stepGesture(tap, s, { type: 'down', t: 900 });
    expect(again).toEqual(s);
    expect(stepGesture(tap, s, { type: 'cancel' })).toEqual(s);
  });

  it('timing out scores the timeout value (-1)', () => {
    for (const spec of [tap, swipe, hold, mash]) {
      const s = run(spec, [{ type: 'start', t: 0 }, { type: 'tick', t: 100000 }]);
      expect(s.phase).toBe('done');
      expect(s.result).toBe(-1);
    }
  });

  it('each gesture resolves with its scoring function output', () => {
    expect(run(tap, [{ type: 'start', t: 0 }, { type: 'down', t: 1500 }]).result).toBe(scoreTap(0.5, tap));
    expect(run(tap, [{ type: 'start', t: 0 }, { type: 'press', t: 100, repeat: false }]).result).toBe(scoreTap(0.1, tap));
    expect(run(swipe, [{ type: 'start', t: 0 }, { type: 'swipe', dir: 'left', t: 750 }]).result).toBe(scoreSwipe('left', 50, swipe));
    expect(run(swipe, [{ type: 'start', t: 0 }, { type: 'swipe', dir: 'right', t: 750 }]).result).toBe(-1);
    expect(run(swipe, [{ type: 'start', t: 0 }, { type: 'swipe', dir: 'left', t: 600 }]).result).toBe(-1);
    expect(run(hold, [{ type: 'start', t: 0 }, { type: 'down', t: 200 }, { type: 'up', t: 800 }]).result).toBe(scoreHold(0.6, hold));
    expect(run(mash, [{ type: 'start', t: 0 }, { type: 'down', t: 10 }, { type: 'down', t: 20 }, { type: 'down', t: 30 }, { type: 'tick', t: 2500 }]).result)
      .toBe(scoreMash(3, mash));
    expect(run(mash, [{ type: 'start', t: 0 }, ...[1, 2, 3, 4, 5].map((t): GestureEvent => ({ type: 'down', t }))]).result).toBe(1);
  });

  it('an overcharged hold is released by the tick at -1', () => {
    const s = run(hold, [{ type: 'start', t: 0 }, { type: 'down', t: 0 }, { type: 'tick', t: 1200 }]);
    expect(s.result).toBe(-1);
  });

  it('none resolves immediately at 0', () => {
    expect(run({ gesture: 'none' }, [{ type: 'start', t: 0 }]).result).toBe(0);
  });
});

describe('swipe tell model', () => {
  const at = (spec: SwipeSpec, t: number) =>
    run(spec, [{ type: 'start', t: 0 }, { type: 'swipe', dir: spec.direction, t }]).result;

  it('a larger tellMs shows the cue earlier relative to the strike', () => {
    const lo = { ...swipe, tellMs: 50 };
    const hi = { ...swipe, tellMs: 250 };
    expect(swipeCueAt(hi)).toBeLessThan(swipeCueAt(lo));
    expect(swipeCueAt(hi)).toBe(balance.qte.swipe.strikeMs - 250);
  });
  it('the same swipe time after the cue scores no worse with more tell', () => {
    const lo = { ...swipe, tellMs: 50 };
    const hi = { ...swipe, tellMs: 250 };
    // Both swipe 100ms after their own cue.
    const sLo = at(lo, swipeCueAt(lo) + 100) as number;
    const sHi = at(hi, swipeCueAt(hi) + 100) as number;
    expect(sHi).toBeGreaterThan(sLo);
  });
  it('a swipe before the cue scores -1', () => {
    expect(at(swipe, swipeCueAt(swipe) - 1)).toBe(-1);
    expect(at(swipe, swipeCueAt(swipe))).toBe(1);
  });
  it('the deadline is windowMs after the strike', () => {
    const deadline = swipeDeadline(swipe);
    expect(deadline).toBe(balance.qte.swipe.strikeMs + swipe.windowMs);
    expect(at(swipe, deadline)).toBeCloseTo(0.5);
    expect(at(swipe, deadline + 1)).toBe(-1);
    const idle = run(swipe, [{ type: 'start', t: 0 }, { type: 'tick', t: deadline }]);
    expect(idle.phase).toBe('running');
    expect(run(swipe, [{ type: 'start', t: 0 }, { type: 'tick', t: deadline + 1 }]).result).toBe(-1);
  });
});

describe('scorers reject non-finite input', () => {
  it('returns -1', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(scoreTap(bad, tap)).toBe(-1);
      expect(scoreSwipe('left', bad, swipe)).toBe(-1);
      expect(scoreHold(bad, hold)).toBe(-1);
      expect(scoreMash(bad, mash)).toBe(-1);
    }
  });
});

describe('input after the limit', () => {
  it('a tap arriving after the idle limit times out instead of scoring by position', () => {
    // limit is 3 periods = 3000ms; 3500ms lands at position 0.5, inside the zone.
    const s = run(tap, [{ type: 'start', t: 0 }, { type: 'down', t: 3500 }]);
    expect(s.phase).toBe('done');
    expect(s.result).toBe(scoreTap(null, tap));
  });

  it('a hold press or key press after the limit also times out', () => {
    expect(run(hold, [{ type: 'start', t: 0 }, { type: 'down', t: 3500 }]).result).toBe(scoreHold(null, hold));
    expect(run(tap, [{ type: 'start', t: 0 }, { type: 'press', t: 3500, repeat: false }]).result).toBe(scoreTap(null, tap));
  });
});

