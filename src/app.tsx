import { useEffect, useState } from 'preact/hooks';
import type { ComponentType } from 'preact';
import { currentRoute, navigate, useHashRoute } from './router';
import { HUB_ROUTE, LIFE_ROUTE, NEW_RUN_ROUTE, SETTINGS_ROUTE, OFFERS_ROUTE, resolveRoute, SCOUT_ROUTE, TITLE_ROUTE } from './routes';
import { useCageStore } from './state/store';
import { bookingBlock } from './career/offers';
import { FightScreen } from './ui/screens/FightScreen';
import { CampScreen } from './ui/screens/CampScreen';
import { LifeScreen } from './ui/screens/LifeScreen';
import { OffersScreen } from './ui/screens/OffersScreen';
import { AftermathScreen } from './ui/screens/AftermathScreen';
import { CareerScreen } from './ui/screens/CareerScreen';
import { ChargenWrapper } from './ui/screens/ChargenWrapper';
import { TitleScreen } from './ui/screens/TitleScreen';
import { NewRunScreen } from './ui/screens/NewRunScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { KeyMapDialog } from './ui/components/KeyMap';
import { Sprite } from './ui/sprite/Sprite';
// Aliased: `DeferredScreen`'s own local is called `Screen` (the component it
// loaded), and the layout primitive needs a name that does not collide with it.
import { Screen as Screens } from './ui/components/Screen';
import { Sheet } from './ui/components/Sheet';
import { Button } from './ui/components/Button';

// Loop 6.12: `#/lab` and `#/kit` are not on any player's path — one is the
// balance lab (DESIGN.md §10, a developer deliverable) and the other is the
// component gallery built as Loop 6.2's verification surface. Both were riding
// in the initial chunk, costing 8.7KB raw that no player ever executes, against
// a §15.9 JS-delta ceiling of 20KB. A dynamic import moves them into their own
// chunks: still reachable at their routes, no longer part of what a player
// downloads to reach fight night. See scripts/check-budgets.mjs for the numbers.
//
// Loop 7.17 adds `#/card`, and it is a PLAYER route rather than a developer one,
// so the reasoning has to be its own. §16.9: "A route-split chunk is strictly
// better than a larger download for a screen the player may not reach for a
// minute." The retirement card is exactly that screen — most sessions never
// reach it, and the ones that do arrive after twenty minutes at a static
// summary, which is the cheapest possible place in the game to spend a chunk
// fetch. It is also now the heaviest screen in the build: §16.5's ledger renders
// a row and a portrait per fight, up to the 25-fight cap.
//
// This is the trade §15.9 refused for character creation at Loop 6.12 — "a
// loading state on the first thing every new career does" — and the difference
// is which end of the run it sits at.
const DEFERRED_SCREENS: Record<string, () => Promise<{ default: ComponentType }>> = {
  '/lab': () => import('./lab/LabScreen').then((m) => ({ default: m.LabScreen })),
  '/kit': () => import('./ui/screens/KitScreen').then((m) => ({ default: m.KitScreen })),
  '/card': () => import('./ui/screens/CareerCardScreen').then((m) => ({ default: m.CareerCardScreen })),
  // Loop 8.6 adds `#/ladder` on §16.9's own criterion — "a route-split chunk is
  // strictly better than a larger download for a screen the player may not
  // reach for a minute". The ladder is that screen twice over: it is a
  // reference the player consults, never a step the loop passes through, and
  // most sessions look at it once if at all. It is also the heaviest thing this
  // loop adds, because it renders fifteen `FighterIdentity` blocks and so pulls
  // fifteen procedural portraits' worth of the same graph `#/card` already
  // defers.
  //
  // This is a cut rather than an amendment on purpose. Loop 8.5 amended the M8
  // JS ceiling 12 -> 16KB and gave a reason that was specific to it: M7's
  // `identity.ts` bill arriving late. Nothing about the ladder is somebody
  // else's bill, so the honest answer to "17.39 against 16" is to move bytes no
  // player downloads on the path to fight night.
  '/ladder': () => import('./ui/screens/LadderScreen').then((m) => ({ default: m.LadderScreen })),
  // Loop 8.6 adds `#/scout/:i` on §16.9's criterion — "a route-split chunk is
  // strictly better than a larger download for a screen the player may not
  // reach for a minute". Scouting is optional by construction: `#/offers`
  // carries "Take the fight" beside every "Scout", so a player can run a whole
  // career without opening this screen once. It is also the app's heaviest
  // non-fight screen, because §16.5's fidelity model (`identity.ts`) and the
  // full `ScoutCard` live behind it and nothing else uses either.
  //
  // The fetch lands where a fetch should: the player has stopped to READ, on
  // the one screen in the game whose whole purpose is deliberation.
  '/scout': () => import('./ui/screens/ScoutScreen').then((m) => ({ default: m.ScoutScreen })),
};

/**
 * Loads a deferred screen's chunk on first navigation to its route.
 *
 * Five routes sit behind this now and three of them are on a player's path
 * (`#/card`, `#/scout/:i`, `#/ladder`), so the loading and failure states are
 * real screens in the File register with real back paths — not the bare status
 * line this rendered while the only split routes were `#/lab` and `#/kit`.
 */
function DeferredScreen({ route }: { route: string }) {
  const [Screen, setScreen] = useState<ComponentType | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setScreen(null);
    setFailed(false);
    DEFERRED_SCREENS[route]().then(
      (m) => { if (live) setScreen(() => m.default); },
      // THE DEAD END THIS CLOSES. The import had no rejection handler, so a
      // chunk that failed to fetch left a bare unstyled `<p>Loading…</p>` — no
      // register, no back path, ZERO controls on the page — plus an unhandled
      // `TypeError: Failed to fetch dynamically imported module`. Measured by
      // aborting the request in a browser.
      //
      // That was survivable while the only split routes were the two developer
      // surfaces. Loop 8.6 put `#/scout/:i` and `#/ladder` behind this, both on
      // a player's path, and §16.3's hard requirement is that EVERY screen has
      // a named back path. A screen that fails to load is still a screen.
      () => { if (live) setFailed(true); },
    );
    return () => {
      live = false;
    };
  }, [route]);

  // One wrapper, two states. Both are real screens in the File register — the
  // loading line used to render outside any `Screen` at all, which is why a
  // failed fetch looked like a broken page rather than a screen with a problem.
  // One wrapper, two states, and the back path comes from `Screen` itself —
  // the same `back` prop every other screen in the game uses. The loading line
  // used to render outside any `Screen` at all, which is why a failed fetch
  // looked like a broken page rather than a screen with a problem.
  if (failed || !Screen) {
    return (
      <Screens
        register="file"
        id={failed ? 'deferred-error' : 'deferred-loading'}
        title={failed ? "That screen didn't load" : 'Loading'}
        back={{ href: HUB_ROUTE, label: 'Career file' }}
      >
        {failed ? (
          <Sheet>
            <p>
              This part of the game is fetched when you first open it, and the request
              failed. Your career is safe — it is saved on this device, not in that file.
            </p>
            {/* A RELOAD, not a re-import, and the difference is measurable.
                The first version bumped a counter in the effect's deps to call
                `import()` again — and the browser never re-requested the file:
                a failed module fetch is cached in the module map, so every
                retry returned the same rejected promise. That made "Try again"
                a control whose advice cannot work, which is the exact bug 8.5
                found in "rest in camp" and 8.6 found in the ladder's empty
                state. Reloading clears the module map, and the route rides in
                the hash, so the player lands back where they were. */}
            <Button variant="primary" onClick={() => window.location.reload()}>Try again</Button>
          </Sheet>
        ) : (
          <p aria-live="polite">Loading…</p>
        )}
      </Screens>
    );
  }
  return <Screen />;
}

/**
 * Loop 8.1 (§16.3): "the route is derived, never trusted."
 *
 * Every screen used to carry its own precondition as a `useEffect` that
 * redirected AFTER it had rendered — and four screens carried none at all. The
 * hash is now run through `resolveRoute` before anything mounts, so an illegal
 * route never renders even once, and the hash is corrected to match what is on
 * screen (with `replace`, because a redirect is a state and not a place the
 * player visited).
 *
 * The correction runs in an effect rather than during render because writing to
 * `location` is a side effect; the render itself uses the resolved route
 * immediately, so there is no frame where the illegal screen is visible.
 */
function useResolvedRoute(): string {
  const stale = useHashRoute();
  const career = useCageStore((s) => s.career);
  const hasAftermath = useCageStore((s) => s.lastAftermath !== null);
  // §16.3 row 9's two empty states, as a route precondition. Computed here
  // rather than in routes.ts because it reads `balance` and routes.ts is a pure
  // table over CareerState — the same reason `hasAftermath` is passed in.
  const canBook = useCageStore((s) => bookingBlock(s.career) === null);

  // The race Loop 7.16 documented inside `FightScreen`, inherited here along
  // with the answer to it. `finishBout` clears `activeBout` and navigates to
  // `#/aftermath` in one handler: the store write re-renders this tree BEFORE
  // the browser delivers `hashchange`, so `useHashRoute`'s state still says
  // `/fight` while the bout it needs is already gone — and the resolver would
  // "correct" that to the hub, over the top of the result the player is on their
  // way to.
  //
  // `location.hash` is already `#/aftermath` at that moment; it is the EVENT
  // that lags, not the value. Reading it directly during render is what makes a
  // navigation in flight win over a state change that races it, and it costs
  // nothing: `useHashRoute` still drives the re-render, this just reads the
  // fresher of the two sources it is choosing between.
  const requested = currentRoute() || stale;

  const resolved = resolveRoute(career, requested, { hasAftermath, canBook });

  useEffect(() => {
    if (resolved === requested) return;
    // Loop 8.6: re-read the hash INSIDE the effect before correcting it.
    //
    // The effect closes over the `requested` of the render that scheduled it. A
    // hash that changes between that render and this flush — a `location.hash`
    // write, a link click, a `page.goto` to another hash on the same document —
    // leaves this holding a correction for a route the app has already left,
    // and writing it CLOBBERS the newer navigation with an older one.
    //
    // That is a real bug, not a test artefact: Loop 8.6 route-split
    // `#/scout/:i`, which put a chunk fetch between the resolve and the render,
    // and the driver started failing about one run in three on a sequence of
    // fast hash changes ending in `#/scout/3` — landing back on `#/offers`,
    // with the hash rewritten to match. The window was always there; splitting
    // the screen only widened it enough to hit.
    //
    // Comparing against the live hash is what makes the correction conditional
    // on still being needed. The one-frame guarantee above is untouched — the
    // render already used `resolved`, so nothing illegal was ever on screen;
    // this only decides whether the URL still needs the same fix.
    if (currentRoute() !== requested) return;
    navigate(resolved, { replace: true });
  }, [resolved, requested]);

  return resolved;
}

function Routed() {
  const route = useResolvedRoute();

  if (route in DEFERRED_SCREENS) return <DeferredScreen route={route} />;
  if (route === '/fight') return <FightScreen />;
  // Loop 7.16: the career's own loop runs hub -> #/fight -> #/aftermath -> hub.
  //
  // Loop 8.6 tried to route-split this and reverted it, which is worth
  // recording because the numbers looked good: it took the M8 JS delta from
  // 16.24 to 13.51KB. What it also did was pull a 3.5KB shared stylesheet out
  // of index.css into a chunk of its own — no raw CSS change at all, and +500
  // BYTES of gzip, because each stylesheet re-primes its own dictionary and
  // §15.9's gzip line is a sum over files rather than over their concatenation.
  //
  // Trading 2.7KB of raw JS for 500 bytes of gzipped CSS is a worse download,
  // and gzip is what a player actually waits for. This is the CSS form of the
  // `manualChunks` trap Loop 8.5 documented: a split that improves the number
  // being watched and the total it is a proxy for in opposite directions.
  if (route === '/aftermath') return <AftermathScreen />;
  if (route === '/camp') return <CampScreen />;
  // Loop 8.4 (§16.3 row 8): §12's event deck, and §8.3's bars with a choice on
  // them. The SCREEN is eager and its DECK is not (content/lifeDeck.ts, fetched
  // by the screen): route-splitting the screen itself was measured and hoisted
  // a third eager chunk with its own stylesheet, CSS gzip 6.81 -> 7.16KB — the
  // trap §15.9 documents for `#/aftermath` and `#/chargen`, on a third route.
  if (route === LIFE_ROUTE) return <LifeScreen />;
  // Loop 8.5 (§16.3 rows 9-10): the slate, and one opponent read at the
  // player's own fidelity. `#/scout/:i` is the app's only parameterised route,
  // and its parameter is validated in `resolveRoute` rather than in the screen.
  if (route === OFFERS_ROUTE) return <OffersScreen />;
  // `#/scout/:i` is the app's one parameterised route, so it cannot key
  // `DEFERRED_SCREENS` by the resolved route the way every other split does —
  // the map holds `/scout` and the hash holds `/scout/3`. The screen reads its
  // own slot from the hash (`parseScoutSlot`), which `resolveRoute` has already
  // validated, so the parameter is not lost by being dropped here.
  if (route.startsWith(`${SCOUT_ROUTE}/`)) return <DeferredScreen route={SCOUT_ROUTE} />;
  if (route === '/chargen') return <ChargenWrapper />;
  // Loop 8.3 (§16.3 row 2): §9.3's three entry paths, off the title and onto
  // their own screen. `#/chargen` is still its own route — the wrapper is six
  // steps and a reveal, not a panel on this one — but this is now the only way
  // a player reaches it without typing a hash.
  if (route === NEW_RUN_ROUTE) return <NewRunScreen />;
  // Loop 8.8 (§16.3 row 15): the last row of the table.
  if (route === SETTINGS_ROUTE) return <SettingsScreen />;

  // Loop 8.2: `#/` and `#/hub` are two screens now, which is the whole point of
  // the loop. Until this line they were one — the career file's no-career branch
  // was doing a title screen's job by accident, and a returning player, a
  // first-time player and a player whose save had just been discarded all landed
  // on the same four words with no way to tell which had happened.
  if (route === TITLE_ROUTE) return <TitleScreen />;
  if (route === HUB_ROUTE) return <CareerScreen />;

  // Unreachable: resolveRoute only ever returns a key from its own table, and
  // every key above is handled. The title is the safe terminal — and since 8.2
  // it is legal in every career state, so it is a terminal that can never itself
  // need resolving.
  return <TitleScreen />;
}

export function App() {
  // The sprite defs block mounts once here and never unmounts, so every <use> in
  // the tree — flags now, faces from Loop 6.4 — references geometry that is defined
  // exactly once for the life of the app (§15.4, §2's DOM-reuse rule).
  return (
    <>
      <Sprite />
      <Routed />
      {/* Loop 8.8: `?` opens the key map from any screen, fight night included. */}
      <KeyMapDialog />
    </>
  );
}
