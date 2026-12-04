// NewRunScreen.tsx — Loop 8.3: §16.3 row 2, and §9.3's three entry paths as one
// screen.
//
// These three controls have moved twice and this is where they stop. Loop 4.4
// put them on the career hub, because the hub's no-career branch was the only
// screen that existed. Loop 8.2 moved them to the title, because deleting that
// branch left them homeless — and handed forward that the move was temporary:
// "§9.3's three paths render on `#/` because that is where they had to go when
// the hub's branch was removed. 8.3 moves them to `#/new` and the title links to
// it instead."
//
// This is a re-parenting, not a rewrite. The `startCareer` folds and both seeds
// are byte-for-byte what `TitleScreen` ran, which is what makes it safe: every
// determinism property tests/seed.spec.ts pins about a skip-path or daily career
// is a property of these two functions, and they did not change when the file
// they live in did.
//
// Why the paths deserve a screen rather than a row of buttons. On the title they
// were three bare verbs competing with a career in progress for the same
// attention, and none of them said what it cost. §9.3 describes the skip path as
// "a harder/faster variant" and §11 describes the daily as a shared seed, and a
// player choosing between them cannot know that from three words. Each path is a
// `Sheet` with a sentence now — the same information the buttons always implied
// and never printed.
//
// Register is File, like the title it comes from: this is still the cover of the
// document, one page in.

import { amateurMoments } from '../../content';
import { rollRandomOrigin } from '../../career/origin';
import { originRng, rollCareerSeed } from '../../career/seed';
import { dailyOrigin, todayDateString } from '../../career/daily';
import { faceFromSeed, serializeFaceCode } from '../portrait/faceCode';
import { startCareer } from '../../career/progression';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { HUB_ROUTE, TITLE_ROUTE } from '../../routes';
import { Button } from '../components/Button';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';

// §16.3 row 2: "← title". The only exit, and the only one it needs — every path
// out of this screen that is not "back" starts a career.
const NEW_BACK = { href: TITLE_ROUTE, label: 'Title' };

export function NewRunScreen() {
  const setCareer = useCageStore((s) => s.setCareer);

  // §9.3's skip path, unchanged from TitleScreen: "generate a valid `Origin`
  // from the RNG and hand it to the same pro-debut entry point." One seed rolled
  // once, threaded through the origin and the face in that fixed order, so the
  // whole prospect is a function of the seed alone (§16.2).
  function skipToRandomProspect() {
    const seed = rollCareerSeed();
    const rng = originRng(seed);
    const origin = rollRandomOrigin(amateurMoments, rng);
    const face = serializeFaceCode(faceFromSeed(rng));
    setCareer(startCareer(origin, seed, 'player-1', 'Your Fighter', { face }));
    navigate(HUB_ROUTE);
  }

  // §11's daily: "seed = today's date string; everyone gets the same prospect +
  // event deck." The seed IS the date, which is what Loop 8.3's stamp reads to
  // know a run is a daily — see career/daily.ts's `isDailySeed`. Nothing is
  // recorded on the career to say so, because the seed already says it.
  function startTodaysProspect() {
    const seed = todayDateString();
    // `dailyOrigin`, not `buildDailySetup`: the origin is the first draw on the
    // date's stream, so it needs no event deck — and the deck is a deferred chunk
    // (content/lifeDeck.ts) this screen must not pull into first paint.
    const origin = dailyOrigin(seed, amateurMoments);
    const face = serializeFaceCode(faceFromSeed(originRng(seed)));
    setCareer(startCareer(origin, seed, 'player-1', 'Your Fighter', { face }));
    navigate(HUB_ROUTE);
  }

  const today = todayDateString();

  return (
    <Screen register="file" id="new-run-screen" eyebrow="New file" title="Start a career" back={NEW_BACK}>
      {/* The full wrapper first, and marked `primary`, because §9.3 makes the
          skip path "a second-playthrough option" — the montage is the intended
          first run, and the ordering says so without a paragraph explaining it. */}
      <Sheet title="The full wrapper">
        <p>
          The mirror, then six moments from the amateur years. They decide what kind of
          fighter walks into the pro debut — and they are the only place you choose.
        </p>
        <a href="#/chargen">
          <Button variant="primary">Create your fighter</Button>
        </a>
      </Sheet>

      <Sheet title="Skip the wrapper">
        <p>
          A prospect rolled from a fresh seed and dropped straight into a pro debut.
          Faster, and harder — you take whoever the roll hands you.
        </p>
        <Button variant="ghost" onClick={skipToRandomProspect}>
          Skip: random prospect
        </Button>
      </Sheet>

      {/* §16.3's daily treatment starts here: the date is shown before the run
          begins, in the mono voice, so the stamp the player then sees on every
          File screen is a mark they recognise rather than one that appeared. */}
      <Sheet variant="carbon" title="Today's prospect">
        <p>
          The same prospect, the same event deck, and the same opponents for everyone
          who plays today. The date is the seed, so a result is comparable.
        </p>
        <FormRow label="Seed" value={today} />
        <Button variant="ghost" onClick={startTodaysProspect}>
          Today's prospect
        </Button>
      </Sheet>
    </Screen>
  );
}
