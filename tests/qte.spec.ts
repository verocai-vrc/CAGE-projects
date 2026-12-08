import { describe, expect, it } from 'vitest';
import { balance } from '../src/content';
import type { ActionDef, Attributes } from '../src/engine';
import {
  qteSpec, scoreHold, scoreMash, scoreSwipe, scoreTap,
  type HoldSpec, type MashSpec, type QteInput, type SwipeSpec, type TapSpec,
} from '../src/fight/qte';

const attrs = (o: Partial<Attributes> = {}): Attributes => ({
  power: 50, technique: 50, speed: 50, wrestling: 50, groundControl: 50, chin: 50, cardio: 50, fightIQ: 50, ...o,
});
const action = (gesture: ActionDef['gesture'], pillar: ActionDef['pillar'] = 'striking', id = 'x'): ActionDef => ({
  id, situation: 'feetOffence', gesture, pillar, base: 0,
  onSuccess: { ticks: 1 }, onFail: { ticks: 1 },
});
const input = (gesture: ActionDef['gesture'], o: Partial<QteInput> = {}, pillar: ActionDef['pillar'] = 'striking', id = 'x'): QteInput => ({
  action: action(gesture, pillar, id), player: attrs(), opponent: attrs(),
  self: { stamina: 100, hurt: false, cut: 0 }, firstTime: false, seed: 's:prompt:0', ...o,
});
const tapOf = (o: Partial<QteInput> = {}) => qteSpec(input('tap', o)) as TapSpec;
const swipeOf = (o: Partial<QteInput> = {}, id = 'x') => qteSpec(input('swipe', o, 'striking', id)) as SwipeSpec;
const holdOf = (o: Partial<QteInput> = {}, p: ActionDef['pillar'] = 'striking') => qteSpec(input('hold', o, p)) as HoldSpec;
const mashOf = (o: Partial<QteInput> = {}, p: ActionDef['pillar'] = 'striking') => qteSpec(input('mash', o, p)) as MashSpec;

describe('qteSpec difficulty', () => {
  it('firstTime widens the window 1.5x before clamping', () => {
    expect(tapOf({ firstTime: true }).zoneWidth).toBeCloseTo(0.18 * 1.5);
    // 650ms * 1.5 is over the 900ms ceiling: widened first, clamped second.
    expect(swipeOf({ firstTime: true }).windowMs).toBe(balance.qte.swipe.maxWindowMs);
    expect(holdOf({ firstTime: true }).sweetWidth).toBeCloseTo(0.16 * 1.5);
    expect(mashOf({ firstTime: true }).timeMs).toBeCloseTo(mashOf().timeMs * 1.5);
  });
  it('none gesture gives none', () => {
    expect(qteSpec(input('none'))).toEqual({ gesture: 'none' });
  });
  it('tap at average stats', () => {
    const t = tapOf();
    expect(t.zoneWidth).toBeCloseTo(0.18);
    expect(t.periodMs).toBe(1300);
    expect(t.zoneStart).toBeGreaterThanOrEqual(0.2);
    expect(t.zoneStart + t.zoneWidth).toBeLessThanOrEqual(0.8 + 1e-9);
  });
  it('tap formula and clamps', () => {
    expect(tapOf({ player: attrs({ technique: 70, speed: 50 }) }).zoneWidth).toBeCloseTo(0.18 + 10 * 0.003);
    expect(tapOf({ opponent: attrs({ speed: 70 }) }).zoneWidth).toBeCloseTo(0.18 - 0.04);
    expect(tapOf({ player: attrs({ technique: 0, speed: 0 }), opponent: attrs({ speed: 100 }) }).zoneWidth).toBeCloseTo(0.10);
    expect(tapOf({ player: attrs({ technique: 100, speed: 100 }), opponent: attrs({ speed: 0 }), firstTime: true }).zoneWidth).toBeCloseTo(0.40);
  });
  it('speed widens the tap zone and swipe window, fight IQ lengthens the tell', () => {
    expect(tapOf({ player: attrs({ speed: 80 }) }).zoneWidth).toBeGreaterThan(tapOf({ player: attrs({ speed: 40 }) }).zoneWidth);
    expect(swipeOf({ player: attrs({ speed: 70 }) }).windowMs).toBeGreaterThan(swipeOf({ player: attrs({ speed: 40 }) }).windowMs);
    expect(swipeOf({ player: attrs({ fightIQ: 60 }) }).tellMs).toBeGreaterThan(swipeOf({ player: attrs({ fightIQ: 40 }) }).tellMs);
  });
  it('swipe formula and clamps', () => {
    const s = swipeOf({ player: attrs({ speed: 60, fightIQ: 60 }) });
    expect(s.windowMs).toBeCloseTo(650 + 40 + 20);
    expect(s.tellMs).toBeCloseTo(150);
    const lo = swipeOf({ player: attrs({ speed: 0, fightIQ: 0 }) });
    expect(lo.windowMs).toBe(450);
    expect(lo.tellMs).toBe(0);
    const hi = swipeOf({ player: attrs({ speed: 100, fightIQ: 100 }) });
    expect(hi.windowMs).toBe(900);
    expect(hi.tellMs).toBe(300);
  });
  it('hold uses power, grappling max or chin, and clamps', () => {
    expect(holdOf({ player: attrs({ power: 70 }) }).sweetWidth).toBeCloseTo(0.22);
    expect(holdOf({ player: attrs({ wrestling: 30, groundControl: 80 }) }, 'grappling').sweetWidth).toBeCloseTo(0.16 + 30 * 0.003);
    expect(holdOf({ player: attrs({ chin: 40 }) }, 'durability').sweetWidth).toBeCloseTo(0.13);
    expect(holdOf({ player: attrs({ power: 0 }) }).sweetWidth).toBeCloseTo(0.10);
    expect(holdOf({ player: attrs({ power: 100 }) }).sweetWidth).toBeCloseTo(0.30);
    expect(holdOf().chargeMs).toBe(1200);
    const h = holdOf();
    expect(h.sweetStart).toBeGreaterThanOrEqual(0.45);
    expect(h.sweetStart + h.sweetWidth).toBeLessThanOrEqual(0.9 + 1e-9);
  });
  it('mash formula and clamps', () => {
    expect(mashOf().tapsNeeded).toBe(12);
    expect(mashOf().timeMs).toBeCloseTo(2500);
    expect(mashOf({ opponent: attrs({ chin: 100 }), player: attrs({ power: 50 }) }).tapsNeeded).toBe(18);
    expect(mashOf({ opponent: attrs({ wrestling: 100 }), player: attrs({ wrestling: 0 }) }, 'grappling').tapsNeeded).toBe(20);
    expect(mashOf({ opponent: attrs({ wrestling: 0 }), player: attrs({ wrestling: 100 }) }, 'grappling').tapsNeeded).toBe(6);
    expect(mashOf({ opponent: attrs({ chin: 0 }), player: attrs({ power: 100 }) }).tapsNeeded).toBe(6);
    expect(mashOf({ self: { stamina: 0, hurt: false, cut: 0 } }).timeMs).toBeCloseTo(1500 * 0.8);
  });
  it('state multiplier applies before clamping', () => {
    const base = swipeOf().windowMs;
    expect(swipeOf({ self: { stamina: 20, hurt: false, cut: 0 } }).windowMs).toBeCloseTo(base * 0.8);
    expect(swipeOf({ self: { stamina: 100, hurt: true, cut: 0 } }).windowMs).toBeCloseTo(base * 0.8);
    expect(swipeOf({ self: { stamina: 100, hurt: false, cut: 2 } }).windowMs).toBeCloseTo(base * 0.84);
    expect(swipeOf({ firstTime: true }).windowMs).toBe(900); // 650 * 1.5 = 975, clamped after
    expect(swipeOf({ player: attrs({ speed: 30, fightIQ: 40 }), firstTime: true }).windowMs).toBeCloseTo((650 - 80 - 20) * 1.5);
    expect(tapOf({ firstTime: true }).zoneWidth).toBeCloseTo(0.27);
    expect(tapOf({ self: { stamina: 29, hurt: true, cut: 1 } }).zoneWidth).toBeCloseTo(0.18 * 0.8 * 0.8 * 0.92);
    // clamp after multiplier: 0.8 * 0.8 shrinks 0.12 below the floor
    expect(tapOf({ player: attrs({ technique: 0, speed: 0 }) }).zoneWidth).toBeCloseTo(0.10);
    expect(holdOf({ firstTime: true }).sweetWidth).toBeCloseTo(0.24);
  });
  it('is seeded', () => {
    expect(qteSpec(input('tap', { seed: 'a' }))).toEqual(qteSpec(input('tap', { seed: 'a' })));
    const starts = new Set(['a', 'b', 'c', 'd', 'e'].map((seed) => tapOf({ seed }).zoneStart));
    expect(starts.size).toBeGreaterThan(1);
  });
  it('sprawl cues down, getUp cues up, others draw all directions', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      expect(swipeOf({ seed }, 'sprawl').direction).toBe('down');
      expect(swipeOf({ seed }, 'getUp').direction).toBe('up');
    }
    const dirs = new Set(Array.from({ length: 60 }, (_, i) => swipeOf({ seed: `s${i}` }).direction));
    expect(dirs.size).toBe(4);
  });
  it('reads constants from balance', () => {
    expect(balance.qte.tap.periodMs).toBe(1300);
  });
});

describe('scoring', () => {
  const t: TapSpec = { gesture: 'tap', zoneStart: 0.4, zoneWidth: 0.2, periodMs: 1300 };
  const s: SwipeSpec = { gesture: 'swipe', direction: 'right', windowMs: 600, tellMs: 100 };
  const h: HoldSpec = { gesture: 'hold', sweetStart: 0.5, sweetWidth: 0.2, chargeMs: 1200 };
  const m: MashSpec = { gesture: 'mash', tapsNeeded: 12, timeMs: 2500 };

  it('tap', () => {
    expect(scoreTap(t.zoneStart + t.zoneWidth / 2, t)).toBe(1);
    expect(scoreTap(t.zoneStart, t)).toBeCloseTo(0.5);
    expect(scoreTap(t.zoneStart + t.zoneWidth, t)).toBeCloseTo(0.5);
    expect(scoreTap(null, t)).toBe(-1);
    expect(scoreTap(0.4 - 0.125, t)).toBeCloseTo(-0.5);
    expect(scoreTap(0, t)).toBe(-1);
    expect(scoreTap(1, t)).toBe(-1);
  });
  it('swipe', () => {
    // The window is tellMs + windowMs = 700 from the cue.
    expect(scoreSwipe('right', 0, s)).toBe(1);
    expect(scoreSwipe('right', 350, s)).toBeCloseTo(0.75);
    expect(scoreSwipe('right', 700, s)).toBeCloseTo(0.5);
    expect(scoreSwipe('left', 100, { ...s, direction: 'right' })).toBe(-1);
    expect(scoreSwipe('right', 701, s)).toBe(-1);
    expect(scoreSwipe('right', -5, s)).toBe(-1);
    expect(scoreSwipe(null, 100, s)).toBe(-1);
  });
  it('hold', () => {
    expect(scoreHold(0.6, h)).toBe(1);
    expect(scoreHold(0.5, h)).toBeCloseTo(0.5);
    expect(scoreHold(0.7, h)).toBeCloseTo(0.5);
    expect(scoreHold(0.25, h)).toBeCloseTo(-0.5);
    expect(scoreHold(0, h)).toBe(-1);
    expect(scoreHold(1, h)).toBe(-1);
    expect(scoreHold(null, h)).toBe(-1);
    const late = scoreHold(0.85, h);
    expect(late).toBeLessThan(0);
    expect(late).toBeGreaterThan(-1);
  });
  it('mash', () => {
    expect(scoreMash(0, m)).toBe(-1);
    expect(scoreMash(m.tapsNeeded / 2, m)).toBeCloseTo(0);
    expect(scoreMash(m.tapsNeeded, m)).toBe(1);
    expect(scoreMash(m.tapsNeeded * 3, m)).toBe(1);
  });
});
