// ChoiceCard.tsx — Loop 7.14: §16.7's between-rounds card.
//
// "Each `TacticId` is presented as a `ChoiceCard`: the coach's instruction in
// their own voice, plus a consequence chip stating the trade honestly."
//
// Three things live on one button, and the order they are read in is the design:
//
//   1. the coach's words     — the loudest thing, because it is the only part
//                              written by a person the player knows
//   2. the tactic label      — what the button actually does
//   3. the consequence chip  — the cost, always present, never hidden
//
// The recommendation is marked and NOTHING ELSE about it changes. §16.7:
// "Following good advice is not a buff." A recommended card that also looked
// easier to press, or that hid its chip, would be the game telling the player
// what to do; the mark is information, and information is all `fightIQ` buys
// (§6.6).
//
// It is one <button>, not a div with a click handler, so the whole prompt is
// keyboard-operable with nothing added — the M6 gate's "full career by keyboard
// alone" has to keep passing through fight night.

import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import styles from './ChoiceCard.module.css';

interface ChoiceCardProps {
  label: string;
  /** The coach's own line. Null degrades to the label alone, never a placeholder. */
  instruction?: string | null;
  /** The trade this tactic makes, in the coach's telling of it. */
  consequence: string;
  recommended?: boolean;
  /** The word on a recommended card. Defaults to the corner's. */
  flag?: string;
  disabled?: boolean;
  onChoose: () => void;
  children?: ComponentChildren;
}

export function ChoiceCard({
  label,
  instruction,
  consequence,
  recommended,
  flag,
  disabled,
  onChoose,
  children,
}: ChoiceCardProps) {
  return (
    <button
      type="button"
      class={[styles.root, recommended ? styles.recommended : ''].filter(Boolean).join(' ')}
      disabled={disabled}
      onClick={onChoose}
    >
      {/* The mark is text, not colour alone — a colour-only recommendation is
          invisible to a third of the reasons §15.9 runs an axe pass. */}
      {recommended && <span class={styles.flag}>{flag ?? t('fight.cornerSays')}</span>}
      {instruction && <span class={styles.instruction}>{instruction}</span>}
      <span class={styles.label}>{label}</span>
      <span class={styles.chip}>{consequence}</span>
      {children}
    </button>
  );
}
