// CareerScreen.tsx — Loop 3.5: the career hub that closes the M3 loop
// (camp -> fight -> aftermath -> retire).
//
// Loop 7.16 deleted `findFightAndResolve`, which simulated a bout headlessly
// here and printed one sentence about it. The hub accepts an offer and hands
// the player to fight night; fight night runs the bout and applies the
// aftermath. The career and the fight viewer are one thing now, and the M2
// playback the player never reached is on the path every fight takes. Loop 6.7
// rebuilds the hub on the component kit — Sheet/FormRow for the filed readings,
// Stamp for the retirement verdict.
//
// Loop 8.2 takes two things off this screen. The §9.3 entry paths that Loop 4.4
// put here — create, skip, today's prospect — move to `TitleScreen`, which is
// where a run now begins; and with them goes the no-career branch that was
// standing in for a title screen. `#/hub` is legal only with a career (§16.3
// row 6), so this component no longer has an empty state to render at all. What
// it gains is the exit 8.1 could not give it: a back path to the title, which
// was pointless while the title and the hub were the same screen.

import { formatMoney, t, tn } from '../../i18n';
import { balance } from '../../content';
import { offerQuality } from '../../career/matchmaking';
import { classifyCut, cutLabel } from '../../career/weightcut';
import { sponsorPurseMultiplier } from '../../career/life';
import { deriveRival, ledgerOf } from '../../career/ledger';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { HUB_ROUTE, TITLE_ROUTE } from '../../routes';
import { settingsLinkProps } from './SettingsScreen';
import { Button } from '../components/Button';
import { FighterIdentity } from '../components/FighterIdentity';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';
import { Ledger } from '../components/Ledger';

// §16.3 row 6. The hub is where a career lives, so its exit is out of the career
// rather than up a level — 8.1 left it without one because `#/` rendered this
// same component and the control would have pointed at the screen it was on.
// 8.2's title screen is a different screen, so it is a real exit now.
//
// It is a link and not a "delete save" button: the save is untouched, and the
// title's `in-progress` branch is waiting on the other side with the record and
// the week on it. Quitting to the title is putting the file down, not shredding it.
const HUB_BACK = { href: TITLE_ROUTE, label: t('hub.back') };

export function CareerScreen() {
  const career = useCageStore((s) => s.career);

  /**
   * Accept the offer and go and fight it.
   *
   * The hub's whole job at this point is to say WHICH bout: its index in the
   * career, which §16.2's streams turn into the opponent, the seed and the
   * narration. Everything else — the corner calls, the moments, the result and
   * the aftermath — belongs to fight night, because that is where the player is
   * making the decisions that produce them.
   *
   * Resuming is the same act. A career with an active bout has one waiting, and
   * the button says so rather than starting a second one over the top of it.
   */
  // Loop 8.5: the hub no longer creates a bout. Accepting an offer means
  // choosing WHICH offer, and that decision belongs to `#/offers` (§16.3 row 9)
  // — the hub picking one silently is the exact thing this loop removes. What
  // is left here is the resume path, which is not a choice: a career with an
  // active bout has one waiting, and the control says so.
  function resumeBout() {
    navigate('/fight');
  }

  // Loop 8.2: the hub's no-career branch is gone, and with it the three entry
  // buttons it carried. `#/hub` is legal only with a career (§16.3 row 6), so
  // `resolveRoute` sends a player without one to `#/`, where `TitleScreen` now
  // offers the same three ways in with the branch it was missing — a discarded
  // save reads as a discarded save instead of as a first run.
  //
  // The narrowing below is what is left of that branch: `career.player` is
  // non-null by the route rule, and this says so to the type checker without
  // rendering a second front door behind it.
  //
  // It renders nothing rather than throwing. `resolveRoute` should make this
  // unreachable — but Loop 8.1 documented a real one-render race in the other
  // direction (`finishBout` clears `activeBout` and navigates in one handler, so
  // a component can render for one frame against a store that has already moved
  // and a hash event that has not arrived). A throw turns a one-frame
  // inconsistency into a blank page with a stack trace on it; returning null
  // lets the redirect that is already in flight land. This is a guard against a
  // frame, not an error path — if it ever renders for longer than one, the route
  // table is what is wrong, and `tests/routes.spec.ts` is where that is caught.
  if (!career.player) return null;

  const record = career.player.record;
  const totalFights = record.wins + record.losses + record.draws;
  const offer = offerQuality(
    career.ranking, career.hype, balance, sponsorPurseMultiplier(career.lifeBars),
  );
  const ledger = ledgerOf(career.fightHistory, career.player.id);
  const rival = deriveRival(career.fightHistory, career.player.id);

  return (
    <Screen
      register="file"
      id="career-screen"
      eyebrow={t('hub.eyebrow')}
      title={career.player.name}
      plate="home"
      back={HUB_BACK}
    >
      {/* Loop 7.4: the record rides on the fighter now, so FighterIdentity reads
          it off `fighter` and needs no second prop — the player and an opponent
          render through the identical path. */}
      <FighterIdentity fighter={career.player} corner="red" />

      <Sheet title={t('hub.standing.title')} caption={t('common.week', { n: career.week })}>
        <FormRow
          label={t('hub.ranking')}
          value={career.ranking === null ? t('hub.unranked') : `#${career.ranking}`}
        />
        <FormRow label={t('hub.purse')} value={formatMoney(career.purse)} />
        <FormRow label={t('hub.hype')} value={Math.round(career.hype)} />
        {/* Loop 8.7 handed this forward: condition was readable in camp and on the
            aftermath only, so the screen a player checks between fights never
            said how close the wear ending was. */}
        <FormRow label={t('hub.condition')} value={`${Math.round(career.player.condition.health)}/100`} />
        <FormRow
          label={t('hub.cutDiscipline')}
          value={`${Math.round(career.weightCutProgress)}/100`}
        />
        <FormRow label={t('hub.wouldGoIn')} value={cutLabel(classifyCut(career.weightCutProgress, balance))} prose />
      </Sheet>

      {career.retired ? (
        <Sheet>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-4)', flexWrap: 'wrap' }}>
            <Stamp>{t('hub.over')}</Stamp>
            <a href="#/card">
              <Button variant="primary">{t('hub.viewCard')}</Button>
            </a>
            {/* Loop 8.6: the ladder is legal for a finished career and named
                here, because a retired fighter's last position is part of what
                their card means. The "Elsewhere" sheet below is gated on an
                active career, so without this the one screen a retired player
                could reach would be the card. */}
            <a href="#/ladder">
              <Button variant="ghost">{t('hub.ladder')}</Button>
            </a>
            {/* Loop 8.8 (§16.3 rows 6 and 15). */}
            <a {...settingsLinkProps(HUB_ROUTE)}>
              <Button variant="ghost">{t('hub.settings')}</Button>
            </a>
          </div>
        </Sheet>
      ) : (
        <Sheet>
          <div style={{ display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap' }}>
            <a href="#/camp">
              <Button variant="primary">{t('hub.camp')}</Button>
            </a>
            {career.activeBout ? (
              <Button variant="ghost" onClick={resumeBout}>
                {t('hub.backToBout')}
              </Button>
            ) : (
              <a href="#/offers">
                <Button variant="ghost" disabled={totalFights >= balance.maxCareerFights}>
                  {t('hub.slate')}
                </Button>
              </a>
            )}
          </div>
          {/* Loop 8.5: what the hub shows is now the SHAPE of the offers rather
              than one offer, because which opponent — and so which purse — is
              the player's decision from here on. `offerQuality` at the player's
              own ranking is the floor of the slate: fighting up pays more. */}
          <FormRow label={t('hub.purseFrom')} value={formatMoney(offer.purse)} />
          <FormRow label={t('hub.hypeOnWin')} value={`+${offer.hypeReward}`} />
          <FormRow
            label={t('hub.bout')}
            value={t('hub.boutNumber', { n: career.fightHistory.length + 1 })}
          />
        </Sheet>
      )}

      {/* Loop 8.1 (§16.3 row 6): the hub is where a run branches, so it is the
          screen that has to name the branches. One is missing and it is the
          reason the driver typed a hash to reach the card mid-career: §16.3
          lists the card's entry as "retirement; hub (active career)", and only
          the retired half was ever built.
          Loop 8.4's `#/life`, 8.5's `#/offers`, 8.6's `#/ladder` and 8.8's
          `#/settings` have joined it. A "quit to title" belongs
          here too and is deliberately absent: `#/` still renders this screen
          until Loop 8.2 builds `TitleScreen`, so the control would be a link
          back to where the player already is. */}
      {!career.retired && (
        <Sheet title={t('hub.elsewhere')}>
          {/* §16.3 row 8 gives life two entries — "hub; auto after each camp
              week". Camp navigates here on resolve; this is the other half, so
              a player can look in on the week without spending one first. */}
          <a href="#/life">
            <Button variant="ghost">{t('hub.life')}</Button>
          </a>
          <a href="#/offers">
            <Button variant="ghost">{t('hub.offers')}</Button>
          </a>
          {/* Loop 8.6 (§16.3 rows 6 and 13). */}
          <a href="#/ladder">
            <Button variant="ghost">{t('hub.ladder')}</Button>
          </a>
          <a href="#/card">
            <Button variant="ghost">{t('hub.card')}</Button>
          </a>
          {/* Loop 8.8 (§16.3 row 15): opened from here, settings comes back here. */}
          <a {...settingsLinkProps(HUB_ROUTE)}>
            <Button variant="ghost">{t('hub.settings')}</Button>
          </a>
        </Sheet>
      )}

      {/* §16.5's ledger. Five on the hub — enough to recognise the run without
          turning the career file into a scrolling feed; the career card shows
          the whole thing. */}
      {ledger.length > 0 && (
        <Sheet variant="carbon" title={t('hub.recent')}>
          <Ledger entries={ledger} limit={5} />
        </Sheet>
      )}

      {/* §8.5's "rival you never beat", promised since M3 and derived here from
          the ledger rather than tracked. */}
      {rival && (
        <Sheet title={t('hub.unfinished')}>
          <FormRow
            label={t('hub.rival')}
            value={rival.nickname ? `${rival.name} “${rival.nickname}”` : rival.name}
          />
          {/* Loop 8.7: W-L-D, because `meetings - losses` counted a draw as a
              win — the same arithmetic `deriveRival` was excluding rivals on. */}
          <FormRow
            label={t('hub.against')}
            value={tn('hub.meetings', rival.meetings, {
              wins: rival.wins,
              losses: rival.losses,
              draws: rival.draws,
            })}
          />
          {rival.headline && <p>{rival.headline}</p>}
        </Sheet>
      )}
    </Screen>
  );
}
