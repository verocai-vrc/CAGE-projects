// FightSheet.tsx — Loop 9.14: layout A (the bottom sheet). Every fight-night
// decision slides up from the bottom while the commentary and the corners stay
// readable above it; the gesture then takes the same place.
//
// Not a modal: the fight behind it is information the player is deciding on, so
// nothing is trapped or hidden from assistive tech. Focus moves to the sheet when
// it opens, so Tab reaches its first control and Space no longer drives playback.

import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { Button } from './Button';
import styles from './FightSheet.module.css';

export type SheetKind = 'plan' | 'prompt' | 'gesture' | 'corner';

interface FightSheetProps {
  kind: SheetKind;
  /** Accessible name of the region. */
  label: string;
  eyebrow: string;
  title: string;
  /** For the driver and tests: which prompt or which round this is. */
  promptIndex?: number;
  round?: number;
  children: ComponentChildren;
}

export function FightSheet({ kind, label, eyebrow, title, promptIndex, round, children }: FightSheetProps) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // The gesture pad takes focus itself (GesturePad autoFocus).
    if (kind !== 'gesture') ref.current?.focus({ preventScroll: true });
  }, [kind]);

  return (
    <section
      ref={ref}
      tabIndex={-1}
      class={`corner-red ${styles.sheet} ${kind === 'gesture' ? styles.gesture : ''}`}
      aria-label={label}
      data-sheet={kind}
      data-prompt-index={promptIndex}
      data-round={round}
    >
      <div class={styles.inner}>
        <p class={styles.eyebrow}>{eyebrow}</p>
        <h2 class={styles.title}>{title}</h2>
        {children}
      </div>
    </section>
  );
}

interface SheetFooterProps {
  /** What "Automático" will do. Omitted on the gesture, which has no auto. */
  autoHint?: string;
  onAuto?: () => void;
  onSkip: () => void;
}

/** "Automático" and "Pular para o fim", the two ways out every panel offers. */
export function SheetFooter({ autoHint, onAuto, onSkip }: SheetFooterProps) {
  return (
    <div class={styles.footer}>
      {onAuto && (
        <Button block onClick={onAuto} data-auto>
          <span class={styles.auto}>
            <span>{t('prompts.auto')}</span>
            {autoHint && <span class={styles.hint}>{autoHint}</span>}
          </span>
        </Button>
      )}
      <Button variant="ghost" onClick={onSkip} data-skip>{t('fight.skip')}</Button>
    </div>
  );
}
