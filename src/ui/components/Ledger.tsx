// Ledger.tsx — Loop 7.17: the career, read back (DESIGN.md §16.5, §8.5).
//
// "Opponents from fight 3 should be recognisable at fight 20 — face, nickname,
// and the sentence that fired." Those three, in that order of prominence: the
// face is pre-attentive, the nickname is the mnemonic handle, and the headline
// is the actual memory, because it is the sentence the player read on the night.
//
// Fixed node count per row and no per-entry state: a 20-fight career renders 20
// rows and nothing else, and the component is the same on the hub and on the
// career card. §15.9's node ceiling is 1200 and this is the only list in the
// game that grows with play, so `limit` exists to keep the hub's copy short —
// the career card passes none and shows the lot.

import { t, type MessageKey } from '../../i18n';
import { methodName } from '../../i18n/content';
import { Portrait } from '../portrait/Portrait';
import type { LedgerEntry } from '../../career/ledger';
import styles from './Ledger.module.css';

const OUTCOME_LABEL: Record<LedgerEntry['outcome'], MessageKey> = {
  win: 'app.ledger.win',
  loss: 'app.ledger.loss',
  draw: 'app.ledger.draw',
};

interface LedgerProps {
  entries: readonly LedgerEntry[];
  /** Show only the most recent N. Omit for the whole career. */
  limit?: number;
}

export function Ledger({ entries, limit }: LedgerProps) {
  if (entries.length === 0) {
    return <p class={styles.empty}>{t('app.ledger.empty')}</p>;
  }

  // Newest first — a player reading their own file starts at the last thing
  // that happened to them.
  const shown = [...entries].reverse().slice(0, limit ?? entries.length);

  return (
    <ol class={styles.root}>
      {shown.map(({ summary, index, outcome }) => (
        <li key={index} class={styles.row}>
          <span class={[styles.result, styles[outcome]].filter(Boolean).join(' ')}>
            {t(OUTCOME_LABEL[outcome])}
          </span>
          <span class={styles.face}>
            {/* The opponent's face as it was, from the stored FaceCode. No wear
                is applied: wear is derived from a career's own history (§15.4)
                and this is somebody else's career. */}
            <Portrait face={summary.opponentFaceCode} size="32px" />
          </span>
          <span class={styles.who}>
            <span class={styles.name}>{summary.opponentName}</span>
            {summary.opponentNickname && (
              <span class={styles.nickname}>“{summary.opponentNickname}”</span>
            )}
            <span class={styles.method}>
              {methodName(summary.method)} · {t('app.ledger.round', { n: summary.endRound })}
            </span>
          </span>
          {summary.headline && <span class={styles.headline}>{summary.headline}</span>}
        </li>
      ))}
    </ol>
  );
}
