// settings.spec.ts — Loop 8.8 (§16.3 row 15). The verify, clause by clause:
//
//   1. forcing reduced motion in-app produces the same result as the OS
//      media feature (test both)
//   2. commentary off leaves a fully playable fight on the tape alone
//   3. wipe save returns to the title's no-save branch
//   4. every control is reachable and operable by keyboard
//
// (1) and (3) are behaviour and are tested as behaviour. (2) and (4) are
// asserted here at source — the branch taken and the keys bound — and in the
// driver in a browser, which is where "playable" and "operable" are measured.

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  MOTION_OPTIONS,
  reducedMotionFor,
  saveSettings,
  SPEED_FACTOR,
  TEXT_SCALE,
  type Settings,
} from '../src/state/settings';
import { resetSessionForTests, sessionLoadStatus, startSession, wipeSave } from '../src/state/session';
import { saveCareerImmediate } from '../src/state/persist';
import { initialCareerState, useCageStore, type CareerState } from '../src/state/store';
import { startCareer } from '../src/career/progression';
import { rollRandomOrigin } from '../src/career/origin';
import { originRng } from '../src/career/seed';
import { amateurMoments } from '../src/content';
import { applyDocumentSettings, prefersReducedMotion } from '../src/ui/prefs';
import { titleBranch } from '../src/ui/screens/TitleScreen';
import { t, type MessageKey } from '../src/i18n';
import { KEY_MAP } from '../src/ui/components/KeyMap';

const SAVE_KEY = 'cage:save';
const SETTINGS_KEY = 'cage:settings';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    clear: () => data.clear(),
    key: (i) => Array.from(data.keys())[i] ?? null,
    get length() {
      return data.size;
    },
  };
}

function career(seed = 'SETTINGS1'): CareerState {
  return startCareer(rollRandomOrigin(amateurMoments, originRng(seed)), seed, 'player-1', 'Your Fighter');
}

const read = (path: string) => readFileSync(path, 'utf8');

beforeEach(() => {
  resetSessionForTests();
  useCageStore.setState({ career: initialCareerState, lastAftermath: null, settings: DEFAULT_SETTINGS });
  vi.unstubAllGlobals();
});

// --- 1. reduced motion: one function, two inputs ------------------------------

describe('reduced motion — the in-app override and the OS feature are one rule', () => {
  it.each([
    ['system', false, false],
    ['system', true, true],
    ['reduce', false, true],
    ['reduce', true, true],
    ['full', false, false],
    ['full', true, false],
  ] as const)('setting %s with OS reduce=%s -> reduced=%s', (setting, os, expected) => {
    expect(reducedMotionFor(setting, os)).toBe(expected);
  });

  it('forcing it in-app is indistinguishable from the OS asking — JS gate and CSS attribute both', () => {
    // Two worlds: (a) OS says reduce, setting follows system; (b) OS says
    // nothing, setting forces reduce. Every observable must match.
    const observe = (osReduce: boolean, motion: Settings['motion']) => {
      vi.stubGlobal('window', { matchMedia: () => ({ matches: osReduce, addEventListener() {} }) });
      useCageStore.setState({ settings: { ...DEFAULT_SETTINGS, motion } });
      const attrs = new Set<string>();
      const root = {
        toggleAttribute: (name: string, on: boolean) => (on ? attrs.add(name) : attrs.delete(name)),
        style: { fontSize: '' },
      } as unknown as HTMLElement;
      applyDocumentSettings(useCageStore.getState().settings, root);
      const out = { js: prefersReducedMotion(), css: attrs.has('data-rm') };
      vi.unstubAllGlobals();
      return out;
    };
    const os = observe(true, 'system');
    const forced = observe(false, 'reduce');
    expect(forced).toEqual(os);
    expect(os).toEqual({ js: true, css: true });
    // and forcing it OFF beats an OS that asks for it
    expect(observe(true, 'full')).toEqual({ js: false, css: false });
  });

  it('the CSS keys on the attribute alone — no media query left to disagree with it', () => {
    const css = read('src/index.css');
    expect(css).not.toMatch(/@media\s*\(prefers-reduced-motion/);
    expect(css).toMatch(/\[data-rm\] \*/);
    expect(css).toMatch(/\[data-rm\] \{[^}]*--dur-base: 0\.01ms/);
  });

  it('every JS motion gate goes through the one helper', () => {
    for (const file of ['src/ui/components/Walkout.tsx', 'src/ui/components/CountUp.tsx', 'src/ui/screens/FightScreen.tsx', 'src/ui/screens/AftermathScreen.tsx']) {
      expect(read(file), file).not.toMatch(/matchMedia\(/);
    }
    expect(read('src/ui/prefs.ts')).toMatch(/reducedMotionFor\(/);
  });
});

// --- text size and playback speed ---------------------------------------------

describe('text size and playback speed', () => {
  it('the type scale is in rem, so the root size reaches every step', () => {
    const steps = [...read('src/ui/styles/tokens.css').matchAll(/--t-\d: ([^;]+);/g)].map((m) => m[1]);
    expect(steps).toHaveLength(8);
    for (const step of steps) expect(step).toMatch(/rem$/);
  });

  it('text size sets the root font size, and normal clears it back to the browser default', () => {
    const root = { toggleAttribute() {}, style: { fontSize: '' } } as unknown as HTMLElement;
    applyDocumentSettings({ ...DEFAULT_SETTINGS, textSize: 'larger' }, root);
    expect(root.style.fontSize).toBe(TEXT_SCALE.larger);
    applyDocumentSettings(DEFAULT_SETTINGS, root);
    expect(root.style.fontSize).toBe('');
  });

  it('playback speed orders slow > normal > fast and normal changes nothing', () => {
    expect(SPEED_FACTOR.normal).toBe(1);
    expect(SPEED_FACTOR.slow).toBeGreaterThan(1);
    expect(SPEED_FACTOR.fast).toBeLessThan(1);
    expect(read('src/ui/screens/FightScreen.tsx')).toMatch(/beatIntervalFor\([^)]*\)\s*\*\s*speedFactor/);
  });
});

// --- 2. commentary off is the tape-only path ----------------------------------

describe('commentary off — "commentary off, tape on" (§16.6), chosen rather than suffered', () => {
  const fight = read('src/ui/screens/FightScreen.tsx');

  it('takes the degraded branch from the first render: no fetch, beat clock not held, tape open', () => {
    expect(fight).toMatch(/useState\(!commentaryOn\)/); // tape open
    expect(fight).toMatch(/useState<'loading' \| 'ready' \| 'failed'>\(commentaryOn \? 'loading' : 'failed'\)/);
    expect(fight).toMatch(/if \(!commentaryOn\) return;\s*let live = true;\s*loadNarration\(\)/);
  });
});

// --- persistence --------------------------------------------------------------

describe('settings persist under their own key', () => {
  it('round-trips', () => {
    const storage = memoryStorage();
    const s: Settings = { motion: 'reduce', speed: 'slow', commentary: false, textSize: 'large', seenTips: ['tap'] };
    saveSettings(s, storage);
    expect(loadSettings(storage)).toEqual(s);
  });

  it('missing, unparseable, or wrong-shaped input falls back to the defaults', () => {
    const storage = memoryStorage();
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    storage.setItem(SETTINGS_KEY, '{not json');
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    storage.setItem(SETTINGS_KEY, '42');
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
  });

  it('one bad field falls back on its own and keeps the rest', () => {
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ motion: 'sideways', speed: 'fast', commentary: false, textSize: 'larger' }));
    expect(loadSettings(storage)).toEqual({
      motion: 'system', speed: 'fast', commentary: false, textSize: 'larger', seenTips: [],
    });
  });

  it('startSession hydrates them and writes changes back', () => {
    const storage = memoryStorage();
    saveSettings({ ...DEFAULT_SETTINGS, textSize: 'large' }, storage);
    startSession(storage);
    expect(useCageStore.getState().settings.textSize).toBe('large');
    useCageStore.getState().updateSettings({ speed: 'slow' });
    expect(loadSettings(storage).speed).toBe('slow');
  });

  it('every option has a label on the screen', () => {
    const screen = read('src/ui/screens/SettingsScreen.tsx');
    for (const option of MOTION_OPTIONS) {
      expect(screen).toContain(`${option}: 'settings.opt.${option}'`);
    }
  });
});

// --- first-fight gesture tips (Loop 9.16) ------------------------------------

describe('first-fight gesture tips', () => {
  const state = () => useCageStore.getState();

  it('a gesture tip shows until marked seen, then never again on this device', () => {
    const storage = memoryStorage();
    startSession(storage);
    expect(state().settings.seenTips).not.toContain('tap');
    state().markTipSeen('tap');
    state().markTipSeen('tap');
    expect(state().settings.seenTips).toEqual(['tap']);
    expect(loadSettings(storage).seenTips).toEqual(['tap']);
  });

  it('resetTips clears seen tips; a wipe save keeps them', () => {
    const storage = memoryStorage();
    saveCareerImmediate(career(), storage);
    startSession(storage);
    state().markTipSeen('swipe');
    wipeSave(storage);
    expect(state().settings.seenTips).toEqual(['swipe']);
    expect(loadSettings(storage).seenTips).toEqual(['swipe']);
    state().resetTips();
    expect(state().settings.seenTips).toEqual([]);
    expect(loadSettings(storage).seenTips).toEqual([]);
  });

  it('a settings envelope with no seenTips, or a broken one, loads with []', () => {
    const storage = memoryStorage();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ motion: 'reduce' }));
    expect(loadSettings(storage).seenTips).toEqual([]);
    storage.setItem(SETTINGS_KEY, JSON.stringify({ motion: 'reduce', seenTips: 'all' }));
    expect(loadSettings(storage)).toMatchObject({ motion: 'reduce', seenTips: [] });
  });

  it('every gesture has a one-line tip in pt-BR', () => {
    for (const gesture of ['tap', 'swipe', 'hold', 'mash']) {
      const tip = t(`prompts.tips.${gesture}` as MessageKey);
      expect(tip, gesture).not.toContain('prompts.');
      expect(tip.length, gesture).toBeLessThanOrEqual(40);
    }
  });
});

// --- 3. wipe save -------------------------------------------------------------

describe('wipe save returns to the title’s no-save branch', () => {
  it('clears the career, its key, and the load status — and keeps the settings', () => {
    vi.useFakeTimers();
    try {
      const storage = memoryStorage();
      saveCareerImmediate(career(), storage);
      saveSettings({ ...DEFAULT_SETTINGS, textSize: 'larger' }, storage);
      expect(startSession(storage)).toBe('loaded');
      expect(useCageStore.getState().career.player).not.toBeNull();

      wipeSave(storage);
      // The reset scheduled a debounced save of the empty career; wipe must have
      // cancelled it, or an empty envelope reappears half a second later.
      vi.advanceTimersByTime(2000);

      expect(storage.getItem(SAVE_KEY)).toBeNull();
      expect(useCageStore.getState().career).toEqual(initialCareerState);
      expect(sessionLoadStatus()).toBe('empty');
      const { career: c } = useCageStore.getState();
      expect(titleBranch(c.player !== null, c.retired, sessionLoadStatus())).toBe('no-save');
      // NOT 'discarded' — that branch says "we couldn't read your last run".
      expect(loadSettings(storage).textSize).toBe('larger');
      expect(useCageStore.getState().settings.textSize).toBe('larger');
    } finally {
      vi.useRealTimers();
    }
  });

  it('is two presses: the first only arms it', () => {
    const screen = read('src/ui/screens/SettingsScreen.tsx');
    expect(screen).toMatch(/onClick=\{\(\) => setConfirming\(true\)\}/);
    expect(screen).toMatch(/onClick=\{wipe\}/);
    expect(screen).toContain("t('settings.save.warning')");
    expect(t('settings.save.warning')).toMatch(/Não pode ser desfeito/);
  });
});

// --- 4. keyboard --------------------------------------------------------------

describe('the key map lists every key the game binds', () => {
  const listed = KEY_MAP.map(([keys]) => keys).join(' ');

  it.each([
    ['src/ui/screens/FightScreen.tsx', "' '", 'Espaço'],
    ['src/ui/screens/FightScreen.tsx', "'ArrowRight'", '→'],
    ['src/ui/components/BudgetSplit.tsx', "'ArrowLeft'", '←'],
    ['src/ui/components/BudgetSplit.tsx', "'Home'", 'Home'],
    ['src/ui/components/BudgetSplit.tsx', "'End'", 'End'],
    ['src/ui/components/KeyMap.tsx', "'?'", '?'],
  ])('%s binds %s, and the map names it (%s)', (file, literal, label) => {
    expect(read(file)).toContain(literal);
    expect(listed).toContain(label);
  });

  it('settings choices are buttons with aria-pressed — keyboard-operable with nothing added', () => {
    const screen = read('src/ui/screens/SettingsScreen.tsx');
    expect(screen).toMatch(/aria-pressed=\{option === value\}/);
    expect(screen).not.toMatch(/onKeyDown|tabIndex=\{-1\}/);
  });

  it('the key map dialog is mounted once at the root, and ignores ? typed into a field', () => {
    expect(read('src/app.tsx')).toMatch(/<KeyMapDialog \/>/);
    expect(read('src/ui/components/KeyMap.tsx')).toMatch(/closest\('input, textarea, select, \[contenteditable\]'\)/);
  });
});
