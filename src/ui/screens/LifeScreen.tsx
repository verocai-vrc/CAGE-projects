// LifeScreen.tsx — Loop 8.4 (§16.3 row 8): §8.3's life layer stops being four
// bars bolted to the hub.
//
// The bars were the whole layer until now. They decayed weekly, they modulated
// camp, and the player could watch them fall and do nothing about them except
// spend energy on "life" as an abstraction. §12's 60 authored events — the
// concrete things that move those bars, with a choice attached — reached a
// player exactly zero times, because nothing between `drawLifeEvent` and this
// screen existed.
//
// What the screen owes, per §16.3 row 8:
//
//   entry       hub; auto after each camp week
//   back        the hub
//   empty       deck exhausted -> "nothing this week"
//
// The choice itself is a `ChoiceCard` (§16.3's kit addition) rather than a bare
// button row, so a life choice reads the way a corner choice does: a labelled
// option carrying an honest consequence chip. That the two screens share the
// component is the point — the player learns to read a chip once.

import { useEffect, useState } from 'preact/hooks';
import { resolveLifeEventChoice } from '../../career/events';
import { drawWeekEvent, optionChip } from '../../career/weekEvent';
import { buildDailySetup } from '../../career/daily';
import { amateurMoments } from '../../content';
import { useCageStore } from '../../state/store';
import { HUB_ROUTE } from '../../routes';
import { navigate } from '../../router';
import { Button } from '../components/Button';
import { ChoiceCard } from '../components/ChoiceCard';
import { Meter } from '../components/Meter';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import type { LifeEvent, LifeEventOption } from '../../state/schema';

// §16.3 row 8: the exit is the hub, and it is a link like every other back path
// so `Screen` renders it in the one voice the whole File register uses.
const LIFE_BACK = { href: HUB_ROUTE, label: 'Career file' };

// DESIGN.md §15.9's structural cut. The deck is ~40KB of authored text and is
// fetched, not bundled: a dynamic import of content/lifeDeck.ts, which nothing
// eager imports statically (tests/daily.spec.ts asserts it). The SCREEN stays
// eager — splitting the route hoists a shared-component chunk with its own
// stylesheet and blows §15.9's CSS gzip line, measured at 7.16/7KB.
//
// One promise per page. A failed fetch stays failed — the module map caches the
// rejection, which is why the retry below is a reload (post-8.6 review, #4).
type Deck = readonly LifeEvent[];
let deckRequest: Promise<Deck> | null = null;
export function preloadLifeDeck(): Promise<Deck> {
  return (deckRequest ??= import('../../content/lifeDeck').then((m) => m.lifeEvents));
}

function useLifeDeck(): Deck | null | 'failed' {
  const [deck, setDeck] = useState<Deck | null | 'failed'>(null);
  useEffect(() => {
    let live = true;
    preloadLifeDeck().then(
      (d) => { if (live) setDeck(d); },
      () => { if (live) setDeck('failed'); },
    );
    return () => {
      live = false;
    };
  }, []);
  return deck;
}

export function LifeScreen() {
  const career = useCageStore((s) => s.career);
  const setCareer = useCageStore((s) => s.setCareer);

  // The option the player has just taken, held so its outcome text can be read
  // before the screen hands them back. Answering an event and being bounced
  // straight to the hub would show the consequence chip and never the prose the
  // event was written for.
  const [answered, setAnswered] = useState<LifeEventOption | null>(null);
  const lifeEvents = useLifeDeck();

  // Loop 8.1: `resolveRoute` sends a player with no career to the title before
  // this screen mounts, so this branch is unreachable through the router. It
  // stays as a type narrowing and as the honest answer if the screen is rendered
  // directly — §16.3 gives every screen an empty state, not a crash.
  if (!career.player) {
    return (
      <Screen register="file" id="life-screen" title="Life" back={LIFE_BACK}>
        <Sheet>
          <p>No active career — start one first.</p>
        </Sheet>
      </Screen>
    );
  }

  // A daily run replays the order `buildDailySetup` laid out from the date, so
  // every player on that date answers the same events in the same sequence.
  // `drawWeekEvent` ignores this for a normal run — the seed is what decides
  // which branch it takes, not the caller.
  const deck = Array.isArray(lifeEvents) ? lifeEvents : null;
  const deckOrder = deck ? buildDailySetup(career.seed, amateurMoments, deck).eventDeckOrder : [];
  const event = deck ? drawWeekEvent(career, career.week, deck, deckOrder) : null;

  function choose(option: LifeEventOption) {
    if (!event) return;
    // One write, both facts: the fold's effects AND the seen-list this event
    // joins. Two writes would let a reload between them re-ask an event the
    // player had already answered, with its effects already applied.
    setCareer({
      ...resolveLifeEventChoice(career, option),
      seenEventIds: [...career.seenEventIds, event.id],
    });
    setAnswered(option);
  }

  return (
    <Screen
      register="file"
      id="life-screen"
      eyebrow={`Week ${career.week + 1} · ${career.player.name}`}
      title="Life"
      plate="home"
      back={LIFE_BACK}
    >
      <Sheet title="Standing">
        <Meter label="Training partners" value={career.lifeBars.trainingPartners} />
        <Meter label="Personal life" value={career.lifeBars.partner} />
        <Meter label="Sponsors" value={career.lifeBars.sponsors} />
      </Sheet>

      {lifeEvents === 'failed' ? (
        // The deck is fetched on first visit; a failed fetch is still a screen
        // with a way out (Screen's back link) and a control that works.
        <Sheet title="This week">
          <p>This week's news didn't load. Your career is safe — it is saved on this device.</p>
          <Button variant="primary" onClick={() => window.location.reload()}>Try again</Button>
        </Sheet>
      ) : !deck ? (
        <Sheet title="This week">
          <p aria-live="polite">Loading…</p>
        </Sheet>
      ) : answered ? (
        // The outcome. The chip said what the choice would cost; this says what
        // happened, which is the half the events were actually written for.
        <Sheet title="How it went">
          <p>{answered.text}</p>
          <Button variant="primary" block onClick={() => navigate(HUB_ROUTE)}>
            Back to the career file
          </Button>
        </Sheet>
      ) : event ? (
        <Sheet title="This week">
          <p style={{ marginBottom: 'var(--sp-4)' }}>{event.prompt}</p>
          {/* A wrapping ROW, not a column, and that is `ChoiceCard`'s doing rather
              than a taste call: its `flex: 1 1 220px` names 220px as a BASIS,
              which is a width in a row and a height in a column. Stacked
              vertically the cards grow to fill the sheet and each option gets a
              tall empty box under its chip. Fight night has always laid them out
              this way (`CornerChoice`), so matching it is also the register
              staying consistent — a choice card looks like a choice card
              wherever the player meets one. */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
            {event.options.map((option) => (
              <ChoiceCard
                key={option.id}
                label={option.label}
                consequence={optionChip(option)}
                onChoose={() => choose(option)}
              />
            ))}
          </div>
        </Sheet>
      ) : (
        // §16.3 row 8's empty state, in its own words: "deck exhausted ->
        // nothing this week". A quiet week is a real outcome, not a failure, so
        // it says so plainly and still offers the way out.
        <Sheet title="This week">
          <p>Nothing this week. A quiet one — no calls, no favours asked.</p>
          <Button variant="primary" block onClick={() => navigate(HUB_ROUTE)}>
            Back to the career file
          </Button>
        </Sheet>
      )}
    </Screen>
  );
}
