// AftermathScreen.tsx — Loop 8.6 (§16.3 row 12): what the fight cost and what
// it bought, given the full treatment Loop 7.16 deferred.
//
// 7.16 built the minimum that closed the loop — hub -> offer -> fight night ->
// aftermath -> hub, by clicking — and said so in its own header: "Loop 8.6 is
// the loop that gives it the full treatment: §15.7's counting numbers, the
// ledger entry, and any gym-move offer." This is that loop, and all three are
// here.
//
// ---------------------------------------------------------------------------
// "No recomputation, no drift"
// ---------------------------------------------------------------------------
//
// Loop 8.6's verify is that "every value on the aftermath screen matches the
// store after `applyAftermath`". The way this screen keeps that is by computing
// NOTHING. Every number below is read straight off `lastAftermath`, which
// `finishBout` filled from the career `applyAftermath` returned, in the same
// handler, before the career moved on. The ledger row is `after.fightHistory`'s
// last entry rather than a second rendering of the same fight; the purse is the
// difference the store actually took; the ranking pair is the before and after
// the store actually held.
//
// The alternative — deriving these here from `career` — is the drift bug the
// verify is named for: `career.hype` is the hype AFTER, and there is no memory
// anywhere of what it was before, so a screen that recomputed would have to
// invent the delta it was supposed to be reporting.
//
// ---------------------------------------------------------------------------
// The register hand-back
// ---------------------------------------------------------------------------
//
// §16.3 row 12 is the only row in the table with an ARROW in its register
// column: `[Broadcast -> File]`. The bout ends in the arena and the
// consequences are filed. Until this loop the screen simply rendered as File —
// a cut, with the boundary §15.7's walkout exists to dramatise crossed
// invisibly on the way back. It now mounts in Broadcast and moves to File after
// a beat, and `Screen`'s root carries the transition that makes that legible.
//
// Reduced motion cuts to the end state on both halves: the numbers render final
// (CountUp) and the register transition collapses to ~0 through index.css's
// global rule. Nothing here is a slowed-down version of itself.

import { useEffect, useState } from 'preact/hooks';
import { balance } from '../../content';
import { acceptGymMove } from '../../career/gym';
import { retirementBeat, retirementReason } from '../../career/retirement';
import { t, formatMoney, formatNumber, type MessageKey } from '../../i18n';
import { bodyPartName, methodName } from '../../i18n/content';
import { useCageStore } from '../../state/store';
import { HUB_ROUTE, LADDER_ROUTE } from '../../routes';
import { Button } from '../components/Button';
import { CountUp } from '../components/CountUp';
import { FormRow } from '../components/FormRow';
import { Ledger } from '../components/Ledger';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';
import { prefersReducedMotion } from '../components/Walkout';

const OUTCOME_LABEL: Record<'win' | 'loss' | 'draw', MessageKey> = {
  win: 'aftermath.outcome.win',
  loss: 'aftermath.outcome.loss',
  draw: 'aftermath.outcome.draw',
};

/** How long the screen stays in the Broadcast register before filing itself.
 *  Short enough to read as a hand-off rather than a pause. */
const HANDBACK_MS = 600;

const money = (value: number) => formatMoney(Math.round(value));

/**
 * The ranking row, as a player reads it — 1 is the top, so "up" is a smaller
 * number and the words have to say so or the arrow lies.
 *
 * Loop 8.6 adds the fourth case, and it is the one the ladder screen found:
 * `nextRanking` now returns null for a fighter who loses off the bottom rung,
 * so "fell out of the rankings" is a real outcome rather than an impossible
 * one. Before this loop that fighter silently became #17 on a fifteen-rung
 * ladder and this row printed it without blinking.
 */
function rankingLine(before: number | null, after: number | null): string {
  if (before === null && after === null) return t('aftermath.ranking.unranked');
  if (before === null) return t('aftermath.ranking.entered', { after: formatNumber(after as number) });
  if (after === null) return t('aftermath.ranking.out', { before: formatNumber(before) });
  if (after === before) return t('aftermath.ranking.same', { after: formatNumber(after) });
  return t('aftermath.ranking.moved', { before: formatNumber(before), after: formatNumber(after) });
}

export function AftermathScreen() {
  const report = useCageStore((state) => state.lastAftermath);
  const career = useCageStore((state) => state.career);
  const setCareer = useCageStore((state) => state.setCareer);
  const retired = career.retired;

  // The hand-back. Starts in Broadcast unless the player has asked for reduced
  // motion, in which case the end state IS the first frame (§15.7).
  const [filed, setFiled] = useState(() => prefersReducedMotion());
  const [gymRefusal, setGymRefusal] = useState<string | null>(null);

  useEffect(() => {
    if (filed) return;
    const timer = setTimeout(() => setFiled(true), HANDBACK_MS);
    return () => clearTimeout(timer);
  }, [filed]);

  // Loop 8.1: the redirect that used to live here is gone. `resolveRoute` reads
  // `hasAftermath` and never routes here without one, so the screen no longer
  // renders once and then corrects itself.
  //
  // The branch below stays as the empty state §16.3 asks every screen for: it is
  // what a direct render shows, not a navigation.
  if (!report) {
    return (
      <Screen register="file" id="aftermath-screen" title={t('aftermath.title')}>
        <Sheet>
          <p>{t('aftermath.empty')}</p>
          <a href={`#${HUB_ROUTE}`}><Button variant="primary">{t('common.backToFile')}</Button></a>
        </Sheet>
      </Screen>
    );
  }

  const opponent = report.opponentNickname
    ? `${report.opponentName} “${report.opponentNickname}”`
    : report.opponentName;

  const offer = report.gymOffer;

  /**
   * Has the move already been taken?
   *
   * DERIVED from the career, not held in component state, and the difference is
   * a bug the review caught. `gymTaken` was a `useState(false)`, so leaving for
   * `#/ladder` and pressing Back remounted the screen with it reset — and the
   * same gym was pitched again, at the same sign-on fee, with an "In the bank"
   * figure already reduced by the fee it was asking for. Clicking then produced
   * "You already train there." (Measured: bank 58,525 -> 55,951, re-pitched,
   * refused.)
   *
   * `career.gymId` is the fact, it survives the remount because it is career
   * state, and `acceptGymMove` refuses on exactly this comparison — so reading
   * it here is the same question the accept path asks, rather than a second
   * answer that can fall out of step with it.
   */
  const gymTaken = offer !== null && career.gymId === offer.gym.id;

  /**
   * Loop 8.7: why the run ended, derived from the career the bout just wrote.
   *
   * Not carried on `AftermathReport`, though everything else on this screen is.
   * The report exists for values that are UNRECOVERABLE once the career has
   * moved on — the hype it used to be, the ranking it used to be. The reason is
   * not one of those: the record and `condition.health` that produced it are
   * still sitting on the retired fighter and will never change again. Putting a
   * derivable fact in session state is the `gymTaken` bug the post-8.6 review
   * removed from this very file.
   */
  const retirement = retired ? retirementReason(career, balance) : null;
  const record = career.player?.record;
  const fightsOnRecord = record ? record.wins + record.losses + record.draws : 0;

  /**
   * Take the move. `acceptGymMove` is pure and returns a refusal rather than
   * throwing, and §16.8 asks for "a reason surfaced rather than a dead button" —
   * so the button stays live and says why when it cannot be taken, which is the
   * only way a player learns that the fee is the thing standing in their way.
   */
  function takeGymOffer() {
    if (!offer) return;
    const result = acceptGymMove(career, offer);
    if (!result.ok) {
      setGymRefusal(result.message);
      return;
    }
    setCareer(result.career);
  }

  return (
    <Screen
      register={filed ? 'file' : 'broadcast'}
      id="aftermath-screen"
      eyebrow={t('aftermath.eyebrow')}
      title={t(OUTCOME_LABEL[report.outcome])}
      plate="medical"
    >
      <Sheet title={t('aftermath.result.title')}>
        <FormRow label={t('aftermath.opponent')} value={opponent} prose />
        <FormRow
          label={t('aftermath.method')}
          value={t('aftermath.methodValue', { method: methodName(report.method), n: report.endRound })}
          prose
        />
        {/* §15.7: "numbers count up on aftermath". The purse counts from zero
            because it is an amount earned rather than a value that moved; hype
            and the bank count from where they were, because those are moves. */}
        <FormRow label={t('hub.purse')} value={<CountUp from={0} to={report.purseEarned} format={money} />} />
        <FormRow
          label={t('hub.hype')}
          value={<CountUp from={report.hypeBefore} to={report.hypeAfter} format={formatNumber} />}
        />
        <FormRow label={t('hub.ranking')} value={rankingLine(report.rankingBefore, report.rankingAfter)} prose />
        <FormRow
          label={t('aftermath.injuries')}
          prose
          value={
            report.injuries.length === 0
              ? t('common.none')
              : report.injuries
                  .map((injury) =>
                    t('aftermath.injury', { part: bodyPartName(injury.bodyPart), severity: injury.severity }),
                  )
                  .join(', ')
          }
        />
        {/* Loop 8.7 (§8.3): what the night took out of the fighter, counting
            DOWN — the one number on this screen that is worse than it was, and
            the one the retirement floor reads. It counts from the value before
            rather than from zero for the same reason hype does: this is a move,
            not an amount earned. */}
        <FormRow
          label={t('hub.condition')}
          value={<CountUp from={report.healthBefore} to={report.healthAfter} format={formatNumber} />}
        />
      </Sheet>

      {/* §16.3 row 12's "the ledger entry" — the row that was just filed, in the
          same component the hub and the career card render it in, from the same
          `LedgerEntry` the store holds. One fight, so no `limit` is needed. */}
      <Sheet variant="carbon" title={t('aftermath.filed.title')}>
        <Ledger entries={[report.ledgerEntry]} />
      </Sheet>

      {/* §16.3 row 12's "any gym-move offer", and §16.8's move made at the one
          moment in a career it fits: just paid, no camp under way. `gymMoveOffer`
          has existed since Loop 7.9 and nothing had ever called it. */}
      {offer && !retired && !gymTaken && (
        <Sheet title={t('aftermath.gym.title')}>
          <p>{t('aftermath.gym.pitch', { gym: offer.gym.name, coach: offer.coach.name })}</p>
          <FormRow label={t('aftermath.gym.reputation')} value={formatNumber(offer.gym.reputation)} />
          <FormRow label={t('aftermath.gym.dues')} value={money(offer.gym.dues)} />
          <FormRow label={t('aftermath.gym.fee')} value={money(offer.cost)} />
          <FormRow label={t('aftermath.gym.bank')} value={money(career.purse)} />
          {gymRefusal && <p>{gymRefusal}</p>}
          <Button variant="primary" onClick={takeGymOffer}>{t('aftermath.gym.take')}</Button>
        </Sheet>
      )}

      {gymTaken && (
        <Sheet title={t('aftermath.gym.title')}>
          <p>{t('aftermath.gym.taken', { gym: offer?.gym.name ?? '' })}</p>
        </Sheet>
      )}

      {/* Loop 8.7: THE RETIREMENT BEAT (§8.5).
          §16.3's table has no `#/retire` row and this loop does not add one — the
          beat belongs to the moment the career ended rather than to a screen of
          its own, and row 12 already names the destination ("-> card if
          retired"). So the last thing the Broadcast says before it files the
          career is why there will not be another one, in `career/retirement.ts`'s
          words rather than this screen's: the card reads the same sentence off
          the same function, so what the player is told at the end of the run and
          what the artifact says about it cannot drift apart.
          Before this, a career ended on one hard-coded sentence that was true of
          every career and an account of none of them. */}
      {retired && retirement && (
        <Sheet title={t('aftermath.career.title')}>
          <Stamp>{t('aftermath.retired')}</Stamp>
          <p id="retirement-beat">{retirementBeat(retirement, fightsOnRecord)}</p>
          <a href="#/card"><Button variant="primary">{t('aftermath.viewCard')}</Button></a>{' '}
          {/* Row 12's "-> hub" holds for a retired career too. The card is the
              primary because it is what the run was for, but a finished career
              still has a file, a ladder position and a ledger on the hub, and
              leaving the card as the only exit made the end of a run narrower
              than the game behind it. */}
          <a href={`#${HUB_ROUTE}`}><Button variant="ghost">{t('common.backToFile')}</Button></a>
        </Sheet>
      )}

      {!retired && (
        <div style={{ display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap' }}>
          <a href={`#${HUB_ROUTE}`}><Button variant="primary">{t('common.backToFile')}</Button></a>
          {/* The ranking moved on this screen; the ladder is where that move has
              a scale. Named here rather than only on the hub because this is the
              moment the player cares where they stand. */}
          <a href={`#${LADDER_ROUTE}`}><Button variant="ghost">{t('ladder.title')}</Button></a>
        </div>
      )}
    </Screen>
  );
}
