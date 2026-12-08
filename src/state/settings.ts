// settings.ts — Loop 8.8 (§16.3 row 15): the affordances §15 and §16 already
// require, as player choices instead of assumptions.
//
// Settings are NOT career state, and they are not in the save. They live under
// their own key for two reasons, each sufficient:
//
//   1. Wipe save (this loop) must return the player to the title's no-save
//      branch without also resetting the text size they needed to read the
//      button that did it.
//   2. `SAVE_VERSION` bumps discard careers wholesale. A preference has no
//      business being discarded with them.
//
// Every field parses independently with `.catch`, so one bad value (a hand-
// edited key, a future option this build has never heard of) falls back on its
// own instead of taking the others with it. Losing a preference is never
// worth a crash or a reset of the rest.

import { z } from 'zod';

export const MOTION_OPTIONS = ['system', 'reduce', 'full'] as const;
export const SPEED_OPTIONS = ['slow', 'normal', 'fast'] as const;
export const TEXT_SIZE_OPTIONS = ['normal', 'large', 'larger'] as const;

export type MotionSetting = (typeof MOTION_OPTIONS)[number];
export type SpeedSetting = (typeof SPEED_OPTIONS)[number];
export type TextSizeSetting = (typeof TEXT_SIZE_OPTIONS)[number];

export interface Settings {
  /** §15.7: follow the OS, or override it either way. */
  motion: MotionSetting;
  /** §16.6's beat interval, scaled. Pacing is readability, so it is a setting
   *  of its own and NOT folded into reduced motion. */
  speed: SpeedSetting;
  /** §16.6: off is "commentary off, tape on" — the degraded path fight night
   *  already has for a failed narration fetch, chosen deliberately. */
  commentary: boolean;
  /** Root font size. The type scale is in `rem` (tokens.css), so every
   *  `--t-*` step follows it. */
  textSize: TextSizeSetting;
  /** Loop 9.16: gestures whose first-fight tip this device has already seen. */
  seenTips: string[];
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  motion: 'system',
  speed: 'normal',
  commentary: true,
  textSize: 'normal',
  seenTips: [],
});

export const SettingsSchema = z.object({
  motion: z.enum(MOTION_OPTIONS).catch(DEFAULT_SETTINGS.motion),
  speed: z.enum(SPEED_OPTIONS).catch(DEFAULT_SETTINGS.speed),
  commentary: z.boolean().catch(DEFAULT_SETTINGS.commentary),
  textSize: z.enum(TEXT_SIZE_OPTIONS).catch(DEFAULT_SETTINGS.textSize),
  seenTips: z.array(z.string()).catch([]),
});

/** Multiplies §16.6's `beatIntervalFor`. Slow gives a line half as long again
 *  on screen; fast is still above the 700ms floor's reading of a short line. */
export const SPEED_FACTOR: Record<SpeedSetting, number> = { slow: 1.5, normal: 1, fast: 0.6 };

/** The root font size. 100% is the browser's own default, which a player may
 *  already have raised — these scale from it rather than replacing it. */
export const TEXT_SCALE: Record<TextSizeSetting, string> = { normal: '100%', large: '112.5%', larger: '125%' };

/**
 * The one answer to "is motion reduced right now". Forcing it in-app and the
 * OS media feature are not two mechanisms that must agree — they are two
 * inputs to this function, and everything downstream (the `data-rm` attribute
 * the CSS keys on, and every JS caller of `prefersReducedMotion`) reads its
 * output. That is what makes Loop 8.8's "same result as the OS" structural.
 */
export function reducedMotionFor(setting: MotionSetting, systemPrefersReduce: boolean): boolean {
  if (setting === 'reduce') return true;
  if (setting === 'full') return false;
  return systemPrefersReduce;
}

const SETTINGS_KEY = 'cage:settings';

export function loadSettings(storage: Storage): Settings {
  let raw: string | null;
  try {
    raw = storage.getItem(SETTINGS_KEY);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (raw === null) return DEFAULT_SETTINGS;
  try {
    const parsed = SettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Written immediately, not debounced: a preference changes a handful of times
 *  per lifetime, and a reload straight after changing one must keep it. */
export function saveSettings(settings: Settings, storage: Storage): void {
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // A full or blocked storage costs the preference, never the session.
  }
}
