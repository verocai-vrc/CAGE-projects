// CareerCardScreen.tsx — Loop 3.5 built the retirement payoff (DESIGN.md
// §8.5): record/finishes/grade from real accumulated career state. Loop 5.2
// added the shareable-text half — computeCareerCardData (career/shareCard.ts)
// is the single source for these numbers, and a copy button turns them into
// Wordle-style text via formatShareText. Loop 6.11 rebuilds the screen on
// the component kit and adds the debut/retirement face pair §15.4 promises:
// the same FaceCode rendered with NO_WEAR beside itself rendered through
// faceWear(player, record, fightHistory) — the only difference is the wear
// layers, so side by side they read as the same person, older.

import { useState } from 'preact/hooks';
import { balance } from '../../content';
import { computeCareerCardData, formatShareText } from '../../career/shareCard';
import { retirementBeat, retirementReason } from '../../career/retirement';
import { t, tn, formatMoney, formatNumber } from '../../i18n';
import { archetypeName, rankingText, recordText } from '../../i18n/content';
import { useCageStore } from '../../state/store';
import { faceWear, type WearLayers } from '../portrait/wear';
import { Portrait } from '../portrait/Portrait';
import { Button } from '../components/Button';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Ledger } from '../components/Ledger';
import { deriveRival, highlightsOf, ledgerOf } from '../../career/ledger';
import { Stamp } from '../components/Stamp';
import { HUB_ROUTE, TITLE_ROUTE } from '../../routes';
import styles from './CareerCardScreen.module.css';

// §16.3 row 14: "← hub; → title". The card is reachable mid-career as a progress
// report and at the end as the artifact, so the hub is the back path in both
// cases — a retired career's hub is the one that offers the card again.
//
// Loop 8.2 delivers the "→ title" half, which 8.1 had to defer: until
// `TitleScreen` existed, `#/` rendered the career file and the control would
// have been a second route to the screen the back path already reached. It is
// the forward path rather than the back one because it is where a run ENDS —
// the card is the last thing a career produces, and the title is where the next
// one starts.
const cardBack = () => ({ href: HUB_ROUTE, label: t('app.back.career') });

/**
 * Loop 8.7: what the career left on the face, in words.
 *
 * §15.4's claim is that "a fighter's face is their record", and the pair of
 * portraits above this line is the whole argument for it — the same `FaceCode`
 * rendered twice, differing only in the wear layers `faceWear` derives from
 * fights that actually happened. At 7rem a player reads that as "he looks
 * older" and cannot say why, which is exactly one sentence short of the point.
 *
 * So the wear is NAMED. Not as a second source of truth — every clause below is
 * read off the same `WearLayers` object the right-hand portrait is drawn from,
 * so a caption that says "nose" is a caption on a face with a broken nose. A
 * debut face has none of them and gets no line at all, which is the honest
 * empty state for a fighter nothing has happened to yet.
 */
function formatList(items: string[]): string {
  if (items.length < 2) return items.join('');
  return t('card.list.and', { head: items.slice(0, -1).join(', '), last: items[items.length - 1] });
}

function wearNotes(wear: WearLayers): string[] {
  const notes: string[] = [];
  if (wear.cauliflowerEar > 0) notes.push(t(wear.cauliflowerEar > 1 ? 'card.wear.bothEars' : 'card.wear.oneEar'));
  if (wear.browScarring > 0) notes.push(t(wear.browScarring > 2 ? 'card.wear.browBoth' : 'card.wear.browOne'));
  if (wear.noseBreak) notes.push(t('card.wear.nose'));
  if (wear.weathering > 1) notes.push(t('card.wear.years'));
  return notes;
}

export function CareerCardScreen() {
  const career = useCageStore((s) => s.career);
  const [copied, setCopied] = useState(false);

  const card = computeCareerCardData(career);
  if (!card || !career.player) {
    return (
      <Screen register="file" id="career-card-screen" title={t('card.title')} back={cardBack()}>
        <Sheet>
          <p>{t('card.empty')}</p>
        </Sheet>
      </Screen>
    );
  }

  const { player, fightHistory } = career;
  const wear = faceWear(player, player.record, fightHistory);
  const notes = wearNotes(wear);
  const ledger = ledgerOf(fightHistory, player.id);
  const rival = deriveRival(fightHistory, player.id);
  const highlights = highlightsOf(fightHistory, player.id);
  const retirement = card.retired ? retirementReason(career, balance) : null;
  const totalFights = card.wins + card.losses + card.draws;

  async function copyShareText() {
    const text = formatShareText(card!, player!.name);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied/unavailable — the text is still
      // visible on screen for the player to select and copy by hand.
      setCopied(false);
    }
  }

  return (
    <Screen
      register="file"
      id="career-card-screen"
      eyebrow={t('card.title')}
      title={player.name}
      plate="home"
      back={cardBack()}
    >
      <Sheet title={player.name} caption={archetypeName(card.archetype)}>
        <div class={styles.faces}>
          <div class={styles.face}>
            <Portrait face={player.face} stance={player.stance} size="7rem" />
            <span class={styles.faceLabel}>{t('card.debut')}</span>
          </div>
          <div class={styles.face}>
            <Portrait face={player.face} stance={player.stance} wear={wear} size="7rem" />
            <span class={styles.faceLabel}>{card.retired ? t('card.retirement') : t('card.current')}</span>
          </div>
        </div>

        {/* One `FaceCode`, two renders — see `wearNotes`. Same man, and the
            sentence says what the difference cost him. */}
        {notes.length > 0 && (
          <p class={styles.status}>{t('card.sameFace', { list: formatList(notes) })}</p>
        )}

        <p class={styles.status}>
          <Stamp tone={card.retired ? 'mark' : 'blue'} flat>
            {card.retired ? t('card.status.retired') : t('card.status.active')}
          </Stamp>
        </p>

        {/* Loop 8.7 (§8.5): the retirement beat, the same sentence `#/aftermath`
            ended the run on. The card is read long after that screen is gone —
            often in a session that reloaded since — so the artifact carries its
            own account of why there was no twenty-sixth fight rather than
            relying on the player having read one. */}
        {retirement && <p id="retirement-beat">{retirementBeat(retirement, totalFights)}</p>}

        <FormRow
          label={t('card.record')}
          value={recordText({
            wins: card.wins,
            losses: card.losses,
            draws: card.draws,
            noContests: card.noContests,
          })}
        />
        <FormRow
          label={t('card.finishes')}
          value={t('card.finishesValue', {
            n: formatNumber(card.finishes),
            pct: formatNumber(Math.round(card.finishRate * 100)),
          })}
        />
        <FormRow label={t('card.finalRanking')} value={rankingText(card.ranking)} />
        <FormRow label={t('card.purse')} value={formatMoney(card.purse)} />
        <FormRow label={t('card.grade')} value={card.grade} />
      </Sheet>

      {/* §8.5, finally: "three highlight fight-moments" and "the rival you never
          beat". Both derived from the ledger — nothing extra is persisted to
          produce either. */}
      {highlights.length > 0 && (
        <Sheet title={t('card.remember.title')}>
          {highlights.map((summary, i) => (
            <p key={i}>{summary.headline}</p>
          ))}
        </Sheet>
      )}

      {rival && (
        <Sheet title={t('card.rival.title')}>
          <p>
            {rival.nickname ? `${rival.name} “${rival.nickname}”` : rival.name} —{' '}
            {tn('hub.meetings', rival.meetings, {
              wins: rival.wins,
              losses: rival.losses,
              draws: rival.draws,
            })}
            .
          </p>
          {rival.headline && <p>{rival.headline}</p>}
        </Sheet>
      )}

      {ledger.length > 0 && (
        <Sheet title={t('card.log.title')} variant="carbon">
          <Ledger entries={ledger} />
        </Sheet>
      )}

      <Sheet title={t('card.share.title')} variant="carbon">
        <pre class={styles.shareText}>{formatShareText(card, player.name)}</pre>
        <Button variant="primary" block onClick={copyShareText}>
          {copied ? t('card.share.copied') : t('card.share.copy')}
        </Button>
      </Sheet>

      {/* §16.3 row 14's "→ title". Last on the screen on purpose: everything
          above is the career being read back, and this is the door out of it. */}
      {/* Inline rather than a class: 8.1 handed forward that CSS raw sits at
          27.65/28KB with four screens still to come, and `display:block` on one
          anchor is not worth 40 bytes of the remaining 350. */}
      <a href={`#${TITLE_ROUTE}`} style={{ display: 'block', marginTop: 'var(--sp-4)' }}>
        <Button variant="ghost" block>
          {t('card.quit')}
        </Button>
      </a>
    </Screen>
  );
}
