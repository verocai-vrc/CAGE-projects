// CommentaryFeed.tsx — Loop 7.15: narration on screen (DESIGN.md §16.6).
//
// §16.6: "CommentaryFeed becomes the focal element: a three-line window, the
// current line at full weight and the previous two at reduced opacity, with a
// FIXED NODE COUNT so §2's reuse rule holds."
//
// Fixed node count is the whole design of this file, and it is not decoration:
// §2's memory rules ban a mount/unmount storm, and a feed that appended a row
// per beat would add ~19 elements over a bout and churn every one of them. So
// there are always exactly three rows, always mounted, and a beat changes their
// TEXT. Preact updates three text nodes and nothing else — no keys, no list
// reconciliation, no growth.
//
// The per-character reveal lives here rather than in FightScreen for the same
// reason: it is a property of the line being read, and hoisting it would put a
// 26ms timer in the screen that owns the 700–2600ms beat clock. Only the
// current line ever reveals — the two above it are history and are always whole,
// which is also how §16.6's pre-emption rule ("the in-flight line snaps to
// complete and the feed takes the finish") comes out for free: a line that is
// still revealing when the next beat lands becomes history, and history is
// whole.

import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { Voice } from '../../narration/types';
import styles from './CommentaryFeed.module.css';

/** §16.6's reveal rate. The beat interval is built from the same constant. */
export const MS_PER_CHARACTER = 26;

/** One line the feed can show. A projection of NarratedLine, not the thing itself. */
export interface FeedLine {
  id: string;
  voice: Voice;
  text: string;
}

interface CommentaryFeedProps {
  /** Every line narrated so far, oldest first. The last one is the current one. */
  lines: readonly FeedLine[];
  /**
   * Reveal whole lines with no per-character animation.
   *
   * §16.6: "Under `prefers-reduced-motion: reduce`, lines appear whole with no
   * per-character reveal." Passed in rather than read from the media query here,
   * so one place in the app owns the decision and a settings override (Loop 8.8)
   * has somewhere to land.
   */
  reduceMotion?: boolean;
}

const WINDOW = 3;

export function CommentaryFeed({ lines, reduceMotion }: CommentaryFeedProps) {
  const current = lines.length > 0 ? lines[lines.length - 1] : null;
  const [revealedChars, setRevealedChars] = useState(current?.text.length ?? 0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!current) return;
    if (reduceMotion) {
      setRevealedChars(current.text.length);
      return;
    }
    setRevealedChars(0);
    const started = performance.now();
    const total = current.text.length;

    function tick(now: number) {
      const shown = Math.min(total, Math.floor((now - started) / MS_PER_CHARACTER));
      // Guarded so a frame that reveals no new character does not re-render.
      setRevealedChars((previous) => (previous === shown ? previous : shown));
      if (shown < total) frameRef.current = requestAnimationFrame(tick);
      else frameRef.current = null;
    }

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
    // Keyed on the line's identity, not on the array: a re-simulation that
    // rebuilds an identical prefix must not restart the reveal of a line the
    // player is already reading.
  }, [current?.id, current?.text, reduceMotion]);

  // Always three rows. `slice` on a short list pads at the top with nulls so the
  // row count never depends on how far into the bout we are.
  const window: (FeedLine | null)[] = [];
  for (let offset = WINDOW - 1; offset >= 0; offset--) {
    window.push(lines[lines.length - 1 - offset] ?? null);
  }

  return (
    <div class={styles.root} role="log" aria-live="polite" aria-label={t('fight.commentary')}>
      {window.map((line, row) => {
        const isCurrent = row === WINDOW - 1;
        const text = !line
          ? ''
          : isCurrent && !reduceMotion
            ? line.text.slice(0, revealedChars)
            : line.text;
        return (
          <p
            key={row}
            class={[
              styles.line,
              styles[`depth${row}`],
              line?.voice === 'colour' ? styles.colour : styles.pbp,
            ].join(' ')}
          >
            {text}
          </p>
        );
      })}
    </div>
  );
}
