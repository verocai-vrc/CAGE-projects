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
import { classifyCut } from '../../career/weightcut';
import { sponsorPurseMultiplier } from '../../career/life';
import { slateFor, SLATE_SIZE, type Offer } from '../../career/offers';
import { newActiveBout } from '../../career/bout';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { HUB_ROUTE, SCOUT_ROUTE } from '../../routes';
import { Button } from '../components/Button';
import { FighterIdentity } from '../components/FighterIdentity';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';

const OFFERS_BACK = { href: HUB_ROUTE, label: 'Career file' };

/**
 * §16.3 row 9's "no offers (retired/injured) -> why, and what fixes it".
 *
 * ONLY THE FIGHT CAP IS IMPLEMENTED, AND THE INJURY HALF IS DELIBERATELY NOT.
 *
 * The row names injury as a reason a slate can be empty, and Loop 8.5 built
 * exactly that: an injured fighter could not be booked, with an empty state
 * telling them to "rest in camp — injuries heal a week at a time". The driver
 * stalled on it, and the reason turned out to be that the advice was false.
 *
 * `Injury.weeksRemaining` is WRITTEN ONCE by `rollInjury` (career/progression.ts)
 * and decremented by nothing, anywhere. Nine camp weeks in a row leave a
 * six-week injury at six weeks. The field has been inert since M4 and this
 * screen was the first code ever to read it, which is why it took until now to
 * notice.
 *
 * So gating on it produced a DEAD END — the one failure §16.3's "what fixes it"
 * column exists to prevent — and shipping a screen that tells the player to do
 * something that cannot work is worse than not gating at all. The gate comes
 * out until something heals injuries; that is a progression change (a weekly
 * tick in `resolveCampWeek`), which is camp's territory and not this loop's.
 *
 * Handed to Loop 8.6 in DEVELOPMENT_LOOPS.md.
 */
export function OffersScreen() {
  const career = useCageStore((s) => s.career);
  const updateCareer = useCageStore((s) => s.updateCareer);

  // `resolveRoute` makes `#/offers` illegal without a live career, so this is
  // the one-frame guard Loop 8.1 documented rather than an empty state.
  if (!career.player) return null;

  const totalFights =
    career.player.record.wins + career.player.record.losses + career.player.record.draws;
  const atCap = totalFights >= balance.maxCareerFights;

  const slate: Offer[] = atCap ? [] : slateFor({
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
  function accept(slot: number) {
    updateCareer({ activeBout: newActiveBout(career.fightHistory.length, slot) });
    navigate('/fight');
  }

  return (
    <Screen
      register="file"
      id="offers-screen"
      eyebrow="Matchmaking"
      title="The slate"
      plate="home"
      back={OFFERS_BACK}
    >
      <Sheet title="Going in" caption={`Week ${career.week}`}>
        <FormRow label="Your ranking" value={career.ranking === null ? 'Unranked' : `#${career.ranking}`} />
        <FormRow label="Hype" value={Math.round(career.hype)} />
        <FormRow label="Would go in" value={classifyCut(career.weightCutProgress, balance)} prose />
      </Sheet>

      {atCap && (
        <Sheet title="No offers">
          <p>
            You have had {totalFights} professional fights. That is as many as a body takes;
            the matchmaker has stopped calling and will not start again.
          </p>
          <p>Retire, and the card is yours to keep.</p>
          <a href="#/card">
            <Button variant="primary">Career card</Button>
          </a>
        </Sheet>
      )}

      {slate.map((offer) => (
        <Sheet key={offer.slot} variant={offer.slot % 2 === 1 ? 'carbon' : 'white'}>
          <FighterIdentity fighter={offer.opponent} />
          <FormRow label="Ranked" value={offer.ranking === null ? 'Unranked' : `#${offer.ranking}`} />
          <FormRow label="Purse" value={`$${offer.purse.toLocaleString('en-US')}`} />
          <FormRow label="Hype on a win" value={`+${offer.hypeReward}`} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
            {/* Scouting is the deliberate step, so it is the link and the fight
                is the commitment behind it. §16.5's fidelity only pays off if
                the player is shown a reason to look before they choose. */}
            <a href={`#${SCOUT_ROUTE}/${offer.slot}`}>
              <Button variant="primary">Scout</Button>
            </a>
            <Button variant="ghost" onClick={() => accept(offer.slot)}>
              Take the fight
            </Button>
          </div>
        </Sheet>
      ))}

      {slate.length > 0 && (
        <Sheet variant="carbon">
          <p>
            {SLATE_SIZE} names, and the same seed always produces them. Fighting up the
            ladder pays more and costs more.
          </p>
        </Sheet>
      )}
    </Screen>
  );
}
