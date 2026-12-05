// ScoutScreen.tsx — Loop 8.5 (§16.3 row 10): one opponent, read at the
// player's own fidelity.
//
// This is where §6.6's "implement IQ as the fidelity of information surfaced to
// the player, not as a hidden +X on rolls" finally reaches a player. Everything
// behind it has existed since Loop 7.5 and been called by nothing.
//
// What the screen owes, per §16.3 row 10:
//
//   entry       offers
//   back        offers; forward: accept
//   invalid     bad `:i` -> offers
//   reload      offers regenerate from the seed
//
// The invalid case is NOT handled here. `resolveRoute`/`parseScoutSlot` decide
// it before this component mounts, which is what keeps §16.3's "the route is
// derived, never trusted" literally true — a screen that mounted against a bad
// index and redirected in an effect is the pattern Loop 8.1 removed.

import { fidelityFor, tendenciesFor } from '../../career/identity';
import { opponentStreamIndex, slateFor } from '../../career/offers';
import { sponsorPurseMultiplier } from '../../career/life';
import { newActiveBout } from '../../career/bout';
import { careerRng } from '../../career/seed';
import { t, formatMoney, formatNumber } from '../../i18n';
import { useCageStore } from '../../state/store';
import { OFFERS_ROUTE, parseScoutSlot } from '../../routes';
import { navigate, useHashRoute } from '../../router';
import { Button } from '../components/Button';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { ScoutCard } from '../components/ScoutCard';
import { Sheet } from '../components/Sheet';

const scoutBack = () => ({ href: OFFERS_ROUTE, label: t('offers.title') });

export function ScoutScreen() {
  const route = useHashRoute();
  const career = useCageStore((s) => s.career);
  const updateCareer = useCageStore((s) => s.updateCareer);

  const slot = parseScoutSlot(route);
  // Both are one-frame guards, not empty states: `resolveRoute` has already
  // sent a bad `:i` and a careerless player to `#/offers`.
  if (!career.player || slot === null) return null;

  const boutIndex = career.fightHistory.length;
  const offer = slateFor({
    careerSeed: career.seed,
    boutIndex,
    weightClass: career.player.weightClass,
    playerRanking: career.ranking,
    hype: career.hype,
    sponsorMultiplier: sponsorPurseMultiplier(career.lifeBars),
  })[slot];

  /**
   * §16.5's scouting draw, on the opponent's own stream.
   *
   * Seeded rather than `Math.random`, and this is not a formality: an unseeded
   * read would let a player re-roll a low-`fightIQ` card until the false
   * tendency landed somewhere they liked, which would hand a low-IQ fighter
   * perfect information and delete the mechanic. Re-reading the same card gives
   * the same read, every time, on every device.
   *
   * The purpose is `'opponent'`, at the same `(bout, slot)` index the fighter
   * themself was drawn from, but on a DERIVED seed (`${seed}:scout`) rather
   * than the career seed. That keeps §16.2's `SeedPurpose` list untouched while
   * guaranteeing the stream cannot collide with the one that generated the
   * opponent — a scouting read that consumed from the opponent's own stream
   * would be reading the values that decide who the next opponent is.
   */
  const tendencies = tendenciesFor(
    offer.opponent,
    career.player.attributes.fightIQ,
    careerRng(`${career.seed}:scout`, 'opponent', opponentStreamIndex(boutIndex, slot)),
  );

  function accept() {
    updateCareer({ activeBout: newActiveBout(boutIndex, slot as number, offer.tier) });
    navigate('/fight');
  }

  return (
    <Screen
      register="file"
      id="scout-screen"
      eyebrow={t('scout.eyebrow')}
      title={offer.opponent.name}
      plate="home"
      back={scoutBack()}
    >
      <Sheet>
        <ScoutCard
          opponent={offer.opponent}
          gymName={offer.gym.name}
          tendencies={tendencies}
          ranking={offer.ranking}
          tier={offer.tier}
        />
      </Sheet>

      <Sheet title={t('scout.offer.title')}>
        <FormRow label={t('hub.purse')} value={formatMoney(offer.purse)} />
        <FormRow label={t('hub.hypeOnWin')} value={`+${formatNumber(offer.hypeReward)}`} />
        <FormRow label={t('hub.bout')} value={t('hub.boutNumber', { n: boutIndex + 1 })} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
          <Button variant="primary" onClick={accept}>{t('scout.accept')}</Button>
          <a href={`#${OFFERS_ROUTE}`}>
            <Button variant="ghost">{t('scout.backToSlate')}</Button>
          </a>
        </div>
      </Sheet>

      {/* §6.6, said out loud once. The player is never told WHICH tendency is
          wrong — that would be the information their fightIQ did not buy — but
          they are entitled to know that fidelity is a thing their attributes
          decide, or the mechanic is invisible rather than subtle. */}
      <Sheet variant="carbon" title={t('scout.read.title')}>
        <FormRow label={t('scout.fightIQ')} value={formatNumber(Math.round(career.player.attributes.fightIQ))} />
        <p>
          {/* The tier boundary comes from identity.ts's FIDELITY_TIERS, which is
              §16.5's table as data — restating 70 here would be a second copy of
              a threshold that already exists. */}
          {fidelityFor(career.player.attributes.fightIQ).falseTendencies === 0
            ? t('scout.clear')
            : t('scout.unsure')}
        </p>
      </Sheet>
    </Screen>
  );
}
