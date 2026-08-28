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
 * Both halves are required by the row, and the second is the one that is easy
 * to drop: a screen that says "no offers" and stops has told the player they
 * are stuck without telling them they are not. An injury heals in camp, and
 * saying so is the difference between an empty state and a dead end.
 *
 * NOTE, because it is a real change to how a career plays: this is the first
 * time an injury has GATED anything. Injuries have been carried on the fighter
 * since M4 and modelled in the engine, but the hub handed out a fight whatever
 * state the player was in — so "hurt" was a stat that made you worse rather
 * than a thing that stopped you. A run now has weeks in it where the answer is
 * to heal, which is what §8.3's life layer was always for. The driver found
 * this by stalling five fights into a career, and it was the game being right.
 */
function unavailableReason(injuryWeeks: number): { why: string; fix: string } | null {
  if (injuryWeeks > 0) {
    return {
      why: `You are hurt. No matchmaker books a fighter who cannot pass a medical, and you are ${injuryWeeks} ${injuryWeeks === 1 ? 'week' : 'weeks'} from clearing one.`,
      fix: 'Rest in camp. Injuries heal a week at a time, and the slate comes back when they do.',
    };
  }
  return null;
}

export function OffersScreen() {
  const career = useCageStore((s) => s.career);
  const updateCareer = useCageStore((s) => s.updateCareer);

  // `resolveRoute` makes `#/offers` illegal without a live career, so this is
  // the one-frame guard Loop 8.1 documented rather than an empty state.
  if (!career.player) return null;

  const totalFights =
    career.player.record.wins + career.player.record.losses + career.player.record.draws;
  const injuryWeeks = career.player.condition.injuries.reduce(
    (worst, injury) => Math.max(worst, injury.weeksRemaining), 0,
  );
  const blocked = unavailableReason(injuryWeeks);
  const atCap = totalFights >= balance.maxCareerFights;

  const slate: Offer[] = blocked || atCap ? [] : slateFor({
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

      {blocked && (
        <Sheet title="No offers">
          <p>{blocked.why}</p>
          <p>{blocked.fix}</p>
          <a href="#/camp">
            <Button variant="primary">Go to camp</Button>
          </a>
        </Sheet>
      )}

      {!blocked && atCap && (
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
