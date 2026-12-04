// Screen.tsx — Loop 6.1: the layout primitive every screen roots in.
//
// DESIGN.md §15.1 splits the game into two registers with opposite emotional
// treatments. §15.2 makes register selection a class on the screen root —
// never a media query, never a per-component prop. This component is the only
// place that class is applied, which is what makes the rule enforceable: a
// component deep inside the tree reads `var(--text)` and gets ink on paper or
// bone on black depending on which screen it happens to be rendered under, with
// no branch of its own.

import type { ComponentChildren } from 'preact';
import { ScenePlate } from './ScenePlate';
import { Stamp } from './Stamp';
import type { ScenePlateName } from '../sprite/scenePlates';
import { formatDate, t } from '../../i18n';
import { isDailySeed } from '../../career/daily';
import { useCageStore } from '../../state/store';
import styles from './Screen.module.css';

/** The File is paperwork; The Broadcast is fight night. §15.1. */
export type Register = 'file' | 'broadcast';

interface ScreenProps {
  register: Register;
  /** Kept for the existing `#screen-id` hooks the Playwright driver selects on. */
  id?: string;
  /** Small administrative caption above the title — mono, tracked, uppercase. */
  eyebrow?: string;
  /** Rendered as the screen's `h1` in the display face. */
  title?: string;
  /** Opt out of the max-width column. The lab report is the only intended user. */
  wide?: boolean;
  /**
   * A location backdrop, low-opacity, behind the header only (§15.6) — never
   * behind the body content below it, so it can never sit under dense data.
   */
  plate?: ScenePlateName;
  /**
   * Loop 8.1 (§16.3): the named back path. "Every screen below has a named back
   * path; that is a hard requirement of this section, not a nicety."
   *
   * It lives here rather than in each screen for the same reason the register
   * class does — every screen roots in `Screen`, so putting it here is what
   * makes the requirement structural instead of a promise four screens already
   * broke. Fight night is the one screen that omits it, by design (§16.3: "the
   * one irreversible screen in the game").
   *
   * An `href` renders a real `<a>`, because a route change must middle-click,
   * focus, and read to a screen reader as a link. An `onClick` renders a
   * `<button>` instead, for a screen whose "back" is a step within itself rather
   * than a route — chargen's six moments are one route with several steps, and a
   * link to the route it is already on would be a lie (§16.3 rows 3–5).
   */
  back?: { label: string; href: string; onClick?: never } | { label: string; href?: never; onClick: () => void };
  /**
   * Loop 8.3 (§16.3): suppress the `DAILY · <date>` stamp on a screen that is
   * not part of a run.
   *
   * Only the component kit passes it. `KitScreen` is a gallery rendered against
   * whatever career happens to be in the store, so without this a developer who
   * opened `#/kit` during a daily run would see a stamp that belongs to the run
   * rather than to the gallery — and the loop's verify ("nowhere in a normal
   * one") would be measuring the wrong thing on the one screen that is not a
   * screen. It is an opt-out rather than an opt-in for the same reason the back
   * path is: the requirement is "every File screen", and a default of ON is what
   * makes forgetting impossible.
   */
  noStamp?: boolean;
  children: ComponentChildren;
}

const REGISTER_CLASS: Record<Register, string> = {
  file: 'reg-file',
  broadcast: 'reg-broadcast',
};

/**
 * The `DAILY · <date>` mark, or null (§16.3: "the daily run is a stamp, not a
 * skin").
 *
 * This is the one kit component that reads the store, and it is worth naming
 * why, because every other one takes props and every screen is what reads state.
 * §16.3 requires the stamp "in the corner of the sheet on EVERY File screen" —
 * five today, and every File screen M8 has left to build. Threading a prop
 * through each of them would make the requirement a promise that each new screen
 * has to remember to keep, which is precisely the failure mode §16.3's back-path
 * paragraph exists to describe: five screens had no way out because nothing made
 * having one structural.
 *
 * So it lives where the register class and the back path live — in the one
 * component every screen roots in — and the read is kept to exactly one field.
 * The Broadcast never stamps: §16.3 puts the mark on the File's sheets, and
 * fight night is not paperwork.
 */
function useDailyStamp(register: Register, noStamp: boolean | undefined): string | null {
  const seed = useCageStore((s) => s.career.seed);
  if (noStamp || register !== 'file') return null;
  return isDailySeed(seed) ? seed : null;
}

export function Screen({ register, id, eyebrow, title, wide, plate, back, noStamp, children }: ScreenProps) {
  const dailyDate = useDailyStamp(register, noStamp);

  const classes = [
    styles.root,
    REGISTER_CLASS[register],
    // §15.1: The File is a light document on a dark desk. The Broadcast is lit
    // figures on arena black — no document, the ground goes edge to edge.
    register === 'file' ? styles.document : '',
    wide ? styles.wide : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div id={id} class={classes}>
      <div class={styles.column}>
        {(title || eyebrow || back || dailyDate) && (
          <header class={styles.header}>
            {plate && <ScenePlate plate={plate} />}
            {/* §16.3: "a `DAILY · <date>` rubber stamp in the corner of the
                sheet on every File screen and the seed printed in the mono
                voice." Both halves are one mark here rather than two, because
                for a daily run the date IS the seed (career/seed.ts's
                `originRng` is handed the date string) — printing them
                separately would be printing the same string twice and inviting
                the reader to look for a difference. `flat` is the variant
                Stamp.module.css has carried since Loop 6.2 for exactly this,
                unrotated and in the mono voice, so the mark costs no new CSS. */}
            {dailyDate && (
              <span class={styles.stamp}>
                <Stamp flat>{t('app.daily', { date: formatDate(dailyDate) })}</Stamp>
              </span>
            )}
            {/* Above the eyebrow, in the mono administrative voice: on a filed
                document the route back is a marginal annotation, not a control
                competing with the title. */}
            {back &&
              (back.href !== undefined ? (
                <a class={styles.back} href={`#${back.href}`}>
                  <span aria-hidden="true">←</span> {back.label}
                </a>
              ) : (
                <button type="button" class={styles.back} onClick={back.onClick}>
                  <span aria-hidden="true">←</span> {back.label}
                </button>
              ))}
            {eyebrow && <span class={styles.eyebrow}>{eyebrow}</span>}
            {title && <h1 class={styles.title}>{title}</h1>}
          </header>
        )}
        {children}
      </div>
    </div>
  );
}
