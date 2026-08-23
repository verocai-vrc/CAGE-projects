// CareerScreen.tsx — Loop 3.5: the career hub that closes the M3 loop
// (camp -> fight -> aftermath -> retire).
//
// Loop 7.16 deleted `findFightAndResolve`, which simulated a bout headlessly
// here and printed one sentence about it. The hub accepts an offer and hands
// the player to fight night; fight night runs the bout and applies the
// aftermath. The career and the fight viewer are one thing now, and the M2
// playback the player never reached is on the path every fight takes. Loop 4.4
// replaced the Loop 3.5 stub Origin with the real §9.3 skip path: an
// RNG-rolled Origin through the same buildOriginFromChoices fold the
// amateur wrapper uses, so this entry point and #/chargen's are identical
// from startCareer's point of view. Loop 6.7 rebuilds the hub on the
// component kit — Sheet/FormRow for the filed readings, Stamp for the
// retirement verdict.

import { amateurMoments, balance, lifeEvents } from '../../content';
import { offerQuality } from '../../career/matchmaking';
import { classifyCut } from '../../career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../portrait/faceCode';
import { startCareer } from '../../career/progression';
import { rollRandomOrigin } from '../../career/origin';
import { originRng, rollCareerSeed } from '../../career/seed';
import { buildDailySetup, todayDateString } from '../../career/daily';
import { sponsorPurseMultiplier } from '../../career/life';
import { newActiveBout } from '../../career/bout';
import { deriveRival, ledgerOf } from '../../career/ledger';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { Button } from '../components/Button';
import { FighterIdentity } from '../components/FighterIdentity';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';
import { Ledger } from '../components/Ledger';

export function CareerScreen() {
  const career = useCageStore((s) => s.career);
  const setCareer = useCageStore((s) => s.setCareer);
  const updateCareer = useCageStore((s) => s.updateCareer);

  function skipToRandomProspect() {
    // Loop 7.1: rolled once, here, and then stored — everything downstream
    // derives from it (§16.2). This used to be `skip-${Date.now()}`, which made
    // the prospect reproducible only within the same millisecond.
    const seed = rollCareerSeed();
    const rng = originRng(seed);
    const origin = rollRandomOrigin(amateurMoments, rng);
    // §9.3/§15.4: the skip path rolls a face from its own seed and shows no
    // editor — this is that roll, drawn after the origin from the same stream.
    const face = serializeFaceCode(faceFromSeed(rng));
    setCareer(startCareer(origin, seed, 'player-1', 'Your Fighter', { face }));
  }

  // DESIGN.md §8.5/§11: everyone who plays today's prospect gets the same
  // origin (and, once camp draws from the deck, the same event order) —
  // buildDailySetup derives both from today's date string alone.
  function startTodaysProspect() {
    // §16.2: a daily run's career seed IS the date string, so the whole run —
    // not just the origin — is shared. Before Loop 7.1 the date seeded the
    // prospect and the clock seeded the fights, which made the daily a shared
    // character with private bouts, and so not comparable at all.
    const seed = todayDateString();
    const { origin } = buildDailySetup(seed, amateurMoments, lifeEvents);
    // Same stream as the origin, so today's prospect has the same face for every
    // player — Loop 5.1's determinism contract extended to faces.
    const face = serializeFaceCode(faceFromSeed(originRng(seed)));
    setCareer(startCareer(origin, seed, 'player-1', 'Your Fighter', { face }));
  }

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
  function acceptOffer() {
    if (!career.player || career.activeBout) return navigate('/fight');
    updateCareer({ activeBout: newActiveBout(career.fightHistory.length) });
    navigate('/fight');
  }

  if (!career.player) {
    return (
      <Screen register="file" id="career-screen" title="CAGE" plate="home">
        <Sheet>
          <p>No active career.</p>
          <div style={{ display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap', marginTop: 'var(--sp-3)' }}>
            <a href="#/chargen">
              <Button variant="primary">Create your fighter</Button>
            </a>
            <Button variant="ghost" onClick={skipToRandomProspect}>
              Skip: random prospect
            </Button>
            <Button variant="ghost" onClick={startTodaysProspect}>
              Today's prospect
            </Button>
          </div>
        </Sheet>
      </Screen>
    );
  }

  const record = career.player.record;
  const totalFights = record.wins + record.losses + record.draws;
  const offer = offerQuality(
    career.ranking, career.hype, balance, sponsorPurseMultiplier(career.lifeBars),
  );
  const ledger = ledgerOf(career.fightHistory, career.player.id);
  const rival = deriveRival(career.fightHistory, career.player.id);

  return (
    <Screen register="file" id="career-screen" eyebrow="Career file" title={career.player.name} plate="home">
      {/* Loop 7.4: the record rides on the fighter now, so FighterIdentity reads
          it off `fighter` and needs no second prop — the player and an opponent
          render through the identical path. */}
      <FighterIdentity fighter={career.player} corner="red" />

      <Sheet title="Standing" caption={`Week ${career.week}`}>
        <FormRow label="Ranking" value={career.ranking === null ? 'Unranked' : `#${career.ranking}`} />
        <FormRow label="Purse" value={`$${career.purse.toLocaleString('en-US')}`} />
        <FormRow label="Hype" value={Math.round(career.hype)} />
        <FormRow
          label="Cut discipline"
          value={`${Math.round(career.weightCutProgress)}/100`}
        />
        <FormRow label="Would go in" value={classifyCut(career.weightCutProgress, balance)} prose />
      </Sheet>

      {career.retired ? (
        <Sheet>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-4)', flexWrap: 'wrap' }}>
            <Stamp>Career over</Stamp>
            <a href="#/card">
              <Button variant="primary">View career card</Button>
            </a>
          </div>
        </Sheet>
      ) : (
        <Sheet>
          <div style={{ display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap' }}>
            <a href="#/camp">
              <Button variant="primary">Camp</Button>
            </a>
            <Button
              variant="ghost"
              onClick={acceptOffer}
              disabled={totalFights >= balance.maxCareerFights}
            >
              {career.activeBout ? 'Back to the bout' : 'Accept the offer'}
            </Button>
          </div>
          {/* The offer itself, so "accept" is a decision rather than a verb.
              Loop 8.5 (§16.5) turns this into a slate of them with a scout card
              behind each — this is the one the hub has always silently used. */}
          <FormRow label="Purse" value={`$${offer.purse.toLocaleString('en-US')}`} />
          <FormRow label="Hype on a win" value={`+${offer.hypeReward}`} />
          <FormRow label="Bout" value={`#${career.fightHistory.length + 1} of your career`} />
        </Sheet>
      )}

      {/* Loop 8.1 (§16.3 row 6): the hub is where a run branches, so it is the
          screen that has to name the branches. One is missing and it is the
          reason the driver typed a hash to reach the card mid-career: §16.3
          lists the card's entry as "retirement; hub (active career)", and only
          the retired half was ever built.
          Loop 8.4's `#/life`, 8.5's `#/offers`, 8.6's `#/ladder` and 8.8's
          `#/settings` join this row as they are built. A "quit to title" belongs
          here too and is deliberately absent: `#/` still renders this screen
          until Loop 8.2 builds `TitleScreen`, so the control would be a link
          back to where the player already is. */}
      {!career.retired && (
        <Sheet title="Elsewhere">
          <a href="#/card">
            <Button variant="ghost">Career card</Button>
          </a>
        </Sheet>
      )}

      {/* §16.5's ledger. Five on the hub — enough to recognise the run without
          turning the career file into a scrolling feed; the career card shows
          the whole thing. */}
      {ledger.length > 0 && (
        <Sheet variant="carbon" title="Recent fights">
          <Ledger entries={ledger} limit={5} />
        </Sheet>
      )}

      {/* §8.5's "rival you never beat", promised since M3 and derived here from
          the ledger rather than tracked. */}
      {rival && (
        <Sheet title="Unfinished business">
          <FormRow
            label="Rival"
            value={rival.nickname ? `${rival.name} “${rival.nickname}”` : rival.name}
          />
          <FormRow
            label="Record against"
            value={`${rival.meetings - rival.losses}-${rival.losses} in ${rival.meetings} ${rival.meetings === 1 ? 'meeting' : 'meetings'}`}
          />
          {rival.headline && <p>{rival.headline}</p>}
        </Sheet>
      )}
    </Screen>
  );
}
