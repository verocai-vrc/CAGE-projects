// OffersScreen.tsx — Loop 8.5 (§16.3 row 9): the player chooses an opponent.
//
// Until this screen, "accept the offer" was a single button on the hub, and the
// opponent behind it was whoever `careerRng(seed, 'opponent', index)` happened
// to draw. There was no choice, and `generateMatchSlate` — written and tested
// in Loop 3.3 — had never been called by application code, exactly as
// `tendenciesFor` had not since Loop 7.5.
//
// What the screen owes, per §16.3 row 9:
//
//   entry       hub
//   back        the hub
//   empty       no offers (retired/injured) -> why, and what fixes it
//   reload      offers regenerate from the seed
//
// The last line is the constraint that shaped `career/offers.ts`: the slate is
// derived on every render and stored nowhere. Only the accepted slot persists.

import { balance } from '../../content';
import { t, tn, formatMoney, formatNumber } from '../../i18n';
import { bodyPartName, rankingText, TIER_KEYS } from '../../i18n/content';
import { classifyCut, cutLabel } from '../../career/weightcut';
import { sponsorPurseMultiplier } from '../../career/life';
import { bookingBlock, slateFor, SLATE_SIZE, type Offer } from '../../career/offers';
import { newActiveBout } from '../../career/bout';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { HUB_ROUTE, SCOUT_ROUTE } from '../../routes';
import { Button } from '../components/Button';
import { FighterIdentity } from '../components/FighterIdentity';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';

const offersBack = () => ({ href: HUB_ROUTE, label: t('app.back.career') });

/**
 * §16.3 row 9's "no offers (retired/injured) -> why, and what fixes it".
 *
 * BOTH HALVES ARE BUILT, and neither rule is written here.
 *
 * The injury half has a history worth keeping. Loop 8.5 built it and then
 * REMOVED it: `Injury.weeksRemaining` was written once by `rollInjury` and
 * decremented by nothing, so an injured fighter told to "rest in camp" sat at
 * six weeks forever — a dead end, which is the one failure this column exists
 * to prevent. Loop 8.6 added the weekly tick to `resolveCampWeek`, so the
 * advice works and the gate came back with it.
 *
 * The review after 8.6 then found the gate was in the WRONG PLACE. It lived in
 * this render and nowhere else, and `ScoutScreen` derives the same slate
 * independently with its own "Take this fight" — so `#/scout/3` booked a bout
 * this screen had just refused, including a 26th fight past `maxCareerFights`.
 * Both rules now live in `bookingBlock` (career/offers.ts), `resolveRoute`
 * consumes it so the scouting screen cannot mount while it is set, and this
 * screen only renders the reason. Two screens asking the same question two
 * ways is how the bypass happened.
 */
export function OffersScreen() {
  const career = useCageStore((s) => s.career);
  const updateCareer = useCageStore((s) => s.updateCareer);

  // `resolveRoute` makes `#/offers` illegal without a live career, so this is
  // the one-frame guard Loop 8.1 documented rather than an empty state.
  if (!career.player) return null;

  // The one decision, read rather than re-derived.
  const block = bookingBlock(career);

  const slate: Offer[] = block ? [] : slateFor({
    careerSeed: career.seed,
    boutIndex: career.fightHistory.length,
    weightClass: career.player.weightClass,
    playerRanking: career.ranking,
    hype: career.hype,
    sponsorMultiplier: sponsorPurseMultiplier(career.lifeBars),
  });

  /**
   * Take the fight. The slot is the whole decision, and the only part of it a
   * save has to hold — everything else about this offer regenerates.
   */
  function accept(slot: number, tier: Offer['tier']) {
    updateCareer({ activeBout: newActiveBout(career.fightHistory.length, slot, tier) });
    navigate('/fight');
  }

  return (
    <Screen
      register="file"
      id="offers-screen"
      eyebrow={t('offers.eyebrow')}
      title={t('offers.title')}
      plate="home"
      back={offersBack()}
    >
      <Sheet title={t('offers.going.title')} caption={t('offers.going.caption', { week: career.week })}>
        <FormRow label={t('offers.yourRanking')} value={rankingText(career.ranking)} />
        <FormRow label={t('hub.hype')} value={formatNumber(Math.round(career.hype))} />
        <FormRow label={t('hub.wouldGoIn')} value={cutLabel(classifyCut(career.weightCutProgress, balance))} prose />
      </Sheet>

      {block?.reason === 'fight-cap' && (
        <Sheet title={t('offers.none.title')}>
          <p>{t('offers.cap.body', { fights: tn('common.fights', block.fights) })}</p>
          <p>{t('offers.cap.retire')}</p>
          <a href="#/card">
            <Button variant="primary">{t('offers.careerCard')}</Button>
          </a>
        </Sheet>
      )}

      {block?.reason === 'injury' && (
        <Sheet title={t('offers.none.title')}>
          <p>
            {t('offers.injury.body', {
              part: bodyPartName(block.injury.bodyPart),
              weeks: tn('offers.weeks', block.injury.weeksRemaining),
            })}
          </p>
          <p>{t('offers.injury.advice')}</p>
          <a href="#/camp">
            <Button variant="primary">{t('offers.goCamp')}</Button>
          </a>
        </Sheet>
      )}

      {slate.map((offer) => (
        <Sheet key={offer.slot} variant={offer.slot % 2 === 1 ? 'carbon' : 'white'}>
          <FighterIdentity fighter={offer.opponent} />
          <FormRow label={t('hub.ranking')} value={rankingText(offer.ranking)} />
          <FormRow label={t('offers.tier')} value={t(TIER_KEYS[offer.tier])} />
          <FormRow label={t('hub.purse')} value={formatMoney(offer.purse)} />
          <FormRow label={t('hub.hypeOnWin')} value={`+${formatNumber(offer.hypeReward)}`} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
            {/* Scouting is the deliberate step, so it is the link and the fight
                is the commitment behind it. §16.5's fidelity only pays off if
                the player is shown a reason to look before they choose. */}
            <a href={`#${SCOUT_ROUTE}/${offer.slot}`}>
              <Button variant="primary">{t('offers.scout')}</Button>
            </a>
            <Button variant="ghost" onClick={() => accept(offer.slot, offer.tier)}>
              {t('offers.accept')}
            </Button>
          </div>
        </Sheet>
      ))}

      {slate.length > 0 && (
        <Sheet variant="carbon">
          <p>{t('offers.footer', { n: SLATE_SIZE })}</p>
        </Sheet>
      )}
    </Screen>
  );
}
