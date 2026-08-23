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
import type { ScenePlateName } from '../sprite/scenePlates';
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
  children: ComponentChildren;
}

const REGISTER_CLASS: Record<Register, string> = {
  file: 'reg-file',
  broadcast: 'reg-broadcast',
};

export function Screen({ register, id, eyebrow, title, wide, plate, back, children }: ScreenProps) {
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
        {(title || eyebrow || back) && (
          <header class={styles.header}>
            {plate && <ScenePlate plate={plate} />}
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
