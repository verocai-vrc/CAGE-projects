// routes.spec.ts — Loop 8.1's verify: "a table of (career state × requested
// route) pairs resolves as §16.3 specifies, including `#/fight` with no active
// bout and `#/camp` with no player", and "`#/garbage` resolves to the title".
//
// The point of `resolveRoute` being pure is that the whole navigation model can
// be asserted as data instead of driven through a browser. This file is that
// assertion; the driver's job is only to prove the screens actually wire to it.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  emptyRouteContext,
  HUB_ROUTE,
  KNOWN_ROUTES,
  NEW_RUN_ROUTE,
  resolveRoute,
  TITLE_ROUTE,
  type RouteContext,
} from '../src/routes';
import { initialCareerState, type CareerState } from '../src/state/store';
import type { Fighter } from '../src/engine/types';
import type { ActiveBout } from '../src/career/bout';

/** A fighter is a precondition, not the subject — only its existence matters to
 *  the route table, so this is the smallest thing that satisfies the type. */
const player = { id: 'player-1', name: 'Test Fighter' } as unknown as Fighter;
const bout = { index: 0, tactics: {}, momentOverrides: {}, roundsRevealed: 0 } as unknown as ActiveBout;

const noCareer: CareerState = initialCareerState;
const active: CareerState = { ...initialCareerState, seed: 's', player };
const inBout: CareerState = { ...active, activeBout: bout };
const retired: CareerState = { ...active, retired: true };

const withAftermath: RouteContext = { hasAftermath: true, canBook: true };
// Loop 8.6 review: a career that cannot take a fight — at the cap, or carrying
// an unhealed injury. `#/offers` stays legal to say why; `#/scout/:i` must not,
// because its "Take this fight" books the bout the slate has refused.
const cannotBook: RouteContext = { hasAftermath: false, canBook: false };

interface Case {
  what: string;
  career: CareerState;
  ctx?: RouteContext;
  requested: string;
  expected: string;
}

// §16.3's table, transcribed. Each row is one cell of it.
const CASES: Case[] = [
  // Row 1 — the title, "always legal". Loop 8.1 held these three rows stricter
  // than the table because `#/` and `#/hub` rendered the same component and the
  // difference was unobservable; Loop 8.2 builds `TitleScreen`, so the table
  // gets its own rule back. A career-bearing player asking for `#/` now GETS
  // `#/`, which is what makes "quit to title" a control that goes somewhere.
  { what: 'title, no career', career: noCareer, requested: TITLE_ROUTE, expected: TITLE_ROUTE },
  { what: 'title, active career', career: active, requested: TITLE_ROUTE, expected: TITLE_ROUTE },
  { what: 'title, retired career', career: retired, requested: TITLE_ROUTE, expected: TITLE_ROUTE },
  { what: 'title, mid-bout — the title never steals a live bout', career: inBout, requested: TITLE_ROUTE, expected: TITLE_ROUTE },

  // Row 2 — the new-run screen, built in Loop 8.3. "Always legal", like the
  // title it hangs off: it commits nothing, so a player with a live career can
  // open it, read the three paths, and walk back to a career still waiting.
  // Until 8.3 these rows lived in the unknown-route list below, which is what
  // kept `#/new` unlinkable while it was only a heading in §16.3.
  { what: 'new run, no career', career: noCareer, requested: NEW_RUN_ROUTE, expected: NEW_RUN_ROUTE },
  { what: 'new run over a live career — nothing is committed by looking', career: active, requested: NEW_RUN_ROUTE, expected: NEW_RUN_ROUTE },
  { what: 'new run after retirement is how a second run starts', career: retired, requested: NEW_RUN_ROUTE, expected: NEW_RUN_ROUTE },

  // Row 6 — the hub is legal iff a career exists.
  { what: 'hub with a career', career: active, requested: HUB_ROUTE, expected: HUB_ROUTE },
  { what: 'hub with no career -> title', career: noCareer, requested: HUB_ROUTE, expected: TITLE_ROUTE },
  { what: 'hub while retired is still the hub', career: retired, requested: HUB_ROUTE, expected: HUB_ROUTE },

  // Rows 3–4 — chargen abandons rather than resumes, so it is legal from
  // anywhere. It is how a second run starts today.
  { what: 'chargen, no career', career: noCareer, requested: '/chargen', expected: '/chargen' },
  { what: 'chargen over a live career', career: active, requested: '/chargen', expected: '/chargen' },

  // Row 7 — the loop's named case: "`#/camp` with no player".
  { what: 'camp with no player -> title', career: noCareer, requested: '/camp', expected: TITLE_ROUTE },
  { what: 'camp with a career', career: active, requested: '/camp', expected: '/camp' },
  { what: 'camp once retired -> hub', career: retired, requested: '/camp', expected: HUB_ROUTE },

  // §16.3 row 8 (Loop 8.4). Life takes camp's precondition — a career that is
  // still being run — so it takes camp's three answers too. Asserted as its own
  // rows rather than folded into camp's: two routes that happen to agree today
  // are not one route, and a future change to either must fail here.
  { what: 'life with no player -> title', career: noCareer, requested: '/life', expected: TITLE_ROUTE },
  { what: 'life with a career', career: active, requested: '/life', expected: '/life' },
  { what: 'life once retired -> hub', career: retired, requested: '/life', expected: HUB_ROUTE },

  // Row 11 — the loop's other named case: "`#/fight` with no active bout".
  { what: 'fight with no bout -> hub', career: active, requested: '/fight', expected: HUB_ROUTE },
  { what: 'fight with no career -> title', career: noCareer, requested: '/fight', expected: TITLE_ROUTE },
  { what: 'fight with an accepted bout', career: inBout, requested: '/fight', expected: '/fight' },

  // Row 12 — "legal while an unacknowledged result exists". That result is
  // session state, so a reload here has nothing to show and lands on the hub.
  { what: 'aftermath with a report', career: active, ctx: withAftermath, requested: '/aftermath', expected: '/aftermath' },
  { what: 'aftermath after a reload -> hub', career: active, requested: '/aftermath', expected: HUB_ROUTE },
  { what: 'aftermath with no career -> title', career: noCareer, ctx: withAftermath, requested: '/aftermath', expected: TITLE_ROUTE },

  // Row 14 — "always legal with a career"; "no career → title".
  { what: 'card with an active career', career: active, requested: '/card', expected: '/card' },
  { what: 'card when retired', career: retired, requested: '/card', expected: '/card' },
  { what: 'card with no career -> title', career: noCareer, requested: '/card', expected: TITLE_ROUTE },

  // Row 16 and the component kit — hidden, typed, always legal.
  // Row 15 — settings, "always legal" (Loop 8.8). Preferences need no career,
  // and a bout in progress does not make them illegal — only unreachable by
  // link, because fight night has no back path.
  { what: 'settings, no career', career: noCareer, requested: '/settings', expected: '/settings' },
  { what: 'settings, live career', career: active, requested: '/settings', expected: '/settings' },
  { what: 'settings, retired', career: retired, requested: '/settings', expected: '/settings' },
  { what: 'settings, in a bout', career: inBout, requested: '/settings', expected: '/settings' },
  { what: 'lab, no career', career: noCareer, requested: '/lab', expected: '/lab' },
  { what: 'lab, live career', career: active, requested: '/lab', expected: '/lab' },
  { what: 'kit, no career', career: noCareer, requested: '/kit', expected: '/kit' },
];

describe('resolveRoute — §16.3 route table', () => {
  it.each(CASES)('$what', ({ career, ctx, requested, expected }) => {
    expect(resolveRoute(career, requested, ctx ?? emptyRouteContext)).toBe(expected);
  });

  // §16.3: "An unknown route resolves to the title rather than silently
  // rendering the hub, which is what happens today." The `hub` case is the one
  // that matters — before this loop, `#/garbage` rendered the career file and
  // looked like a successful navigation.
  //
  // Loop 8.2 sharpens this: an unknown route now resolves to the TITLE in every
  // career state, not to `homeFor`. 8.1 could not do that — `#/` was illegal for
  // a career-bearing player, so a title fallback would have bounced on to the
  // hub and the resolver would not have been a fixed point. It is the literal
  // reading of §16.3 now.
  it.each([
    ['/garbage', noCareer, TITLE_ROUTE],
    ['/garbage', active, TITLE_ROUTE],
    ['/garbage', retired, TITLE_ROUTE],
    // §16.3 routes used to sit here until built — `/life` (8.4), `/offers` and
    // `/scout/:i` (8.5), `/ladder` (8.6), `/settings` (8.8). All have real rows
    // above now; the table has no unbuilt row left.
    ['/settings/extra', active, TITLE_ROUTE],
    ['/camp/extra', active, TITLE_ROUTE],
    ['/life/extra', active, TITLE_ROUTE],
  ] as const)('unknown route %s resolves to the title, never to the hub by accident', (requested, career, expected) => {
    expect(resolveRoute(career, requested)).toBe(expected);
  });

  it('normalises an empty hash and a trailing slash — to the title in every state', () => {
    for (const hash of ['', '/', '//']) {
      expect(resolveRoute(noCareer, hash)).toBe(TITLE_ROUTE);
      expect(resolveRoute(active, hash)).toBe(TITLE_ROUTE);
      expect(resolveRoute(retired, hash)).toBe(TITLE_ROUTE);
    }
  });

  it('normalises a trailing slash on a real route', () => {
    expect(resolveRoute(active, '/camp/')).toBe('/camp');
  });
});

describe('resolveRoute — the properties, not the cells', () => {
  const states: Array<[string, CareerState, RouteContext]> = [
    ['no career', noCareer, emptyRouteContext],
    ['active', active, emptyRouteContext],
    ['in a bout', inBout, emptyRouteContext],
    ['retired', retired, emptyRouteContext],
    ['with an aftermath', active, withAftermath],
  ];

  // The property that makes the function safe to call from render: whatever it
  // returns must itself be legal, or the app would resolve to a route it then
  // has to resolve again — a redirect loop rather than a redirect.
  it.each(states)('resolves every known route to a fixed point (%s)', (_what, career, ctx) => {
    for (const route of KNOWN_ROUTES) {
      const once = resolveRoute(career, route, ctx);
      expect(resolveRoute(career, once, ctx)).toBe(once);
    }
  });

  it.each(states)('never returns a route outside its own table (%s)', (_what, career, ctx) => {
    for (const route of [...KNOWN_ROUTES, '/garbage', '', '/settings']) {
      expect(KNOWN_ROUTES).toContain(resolveRoute(career, route, ctx));
    }
  });

  // Purity, asserted rather than assumed — §16.3 calls this "one derived-route
  // rule", and a rule that reads a clock or a store is not derivable from its
  // arguments.
  it('is a pure function of its arguments', () => {
    for (const route of KNOWN_ROUTES) {
      expect(resolveRoute(inBout, route, withAftermath))
        .toBe(resolveRoute(inBout, route, withAftermath));
    }
  });

  // The one route §16.3 singles out as having no back path: it must never be
  // where an illegal request lands, or a player would be dropped into a bout
  // they cannot leave and did not accept.
  it('never falls back into fight night', () => {
    for (const [, career, ctx] of states) {
      for (const route of [...KNOWN_ROUTES, '/garbage']) {
        if (route === '/fight') continue;
        expect(resolveRoute(career, route, ctx)).not.toBe('/fight');
      }
    }
  });
});

// §16.3: "Every screen below has a named back path; that is a hard requirement
// of this section, not a nicety." A requirement that is only checked by a human
// reading five screens is how five screens came to have no way out in the first
// place — M6's gate handed `#/camp`'s missing back path forward to this loop
// rather than failing on it, because nothing was measuring for it.
//
// A source-text check, in the style of tests/purity.spec.ts, for the same
// reason: the failure being guarded against is a screen existing without an
// exit, which is a fact about the file rather than a behaviour at runtime.
describe('§16.3 — every screen has a way out', () => {
  /** Screens and the affordance each one is expected to carry. Adding a screen
   *  without adding it here does not fail; adding it here without an exit does.
   *  Loop 8.2 onwards extend this list as §16.3's remaining rows are built. */
  const SCREENS: Array<{ file: string; why: string }> = [
    { file: 'ui/screens/NewRunScreen.tsx', why: '§16.3 row 2 — ← title' },
    { file: 'ui/screens/CampScreen.tsx', why: '§16.3 row 7 — ← hub' },
    { file: 'ui/screens/LifeScreen.tsx', why: '§16.3 row 8 — ← hub' },
    { file: 'ui/screens/CareerCardScreen.tsx', why: '§16.3 row 14 — ← hub; → title' },
    { file: 'ui/screens/RevealScreen.tsx', why: '§16.3 row 5 — ← re-roll the montage' },
    { file: 'ui/screens/ChargenWrapper.tsx', why: '§16.3 rows 3–4 — ← previous moment' },
    { file: 'ui/screens/AftermathScreen.tsx', why: '§16.3 row 12 — → hub' },
    { file: 'ui/screens/CareerScreen.tsx', why: '§16.3 row 6 — ← title, and the hub branches out' },
    { file: 'ui/screens/SettingsScreen.tsx', why: '§16.3 row 15 — ← wherever it was opened from' },
    { file: 'lab/LabScreen.tsx', why: '§16.3 row 16 — ← title' },
    { file: 'ui/screens/KitScreen.tsx', why: 'not in §16.3, but a route is a route' },
  ];

  /** `back={...}`, an `href` to another route, or an explicit back handler. */
  const HAS_EXIT = /\bback=|href=\{?[`'"]#|onRedoMontage|onBeginCareer/;

  it.each(SCREENS)('$file has a back path ($why)', ({ file }) => {
    const source = readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf-8');
    expect(source).toMatch(HAS_EXIT);
  });

  // The exception, and the assertion that it stays the only one. §16.3: "Fight
  // night has no back path on purpose... it is the only exception to the
  // back-path rule and it must be the only one." The `Screen` primitive is where
  // a back path is declared, so the check is that fight night never declares one
  // — the `no bout` branch links out, but that branch is not a bout in progress.
  it('fight night declares no back path on the bout itself', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../src/ui/screens/FightScreen.tsx', import.meta.url)),
      'utf-8',
    );
    expect(source).not.toMatch(/\bback=\{/);
  });

  // The OTHER screen without a back path, and the reason it is not a second
  // exception: the title is the root. "Back" from the front door would have to
  // point at the front door. What §16.3 actually requires of it is the opposite
  // direction — that every state it can be in offers a way FORWARD — which is
  // what tests/title.spec.ts asserts branch by branch.
  it('the title declares no back path, because it is the root', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../src/ui/screens/TitleScreen.tsx', import.meta.url)),
      'utf-8',
    );
    expect(source).not.toMatch(/\bback=\{/);
  });

  // Loop 8.2's own structural claim: the hub and the card are the two screens
  // §16.3 gives a route to the title, and 8.1 had to defer both. They are here
  // rather than in the table above because what is being asserted is the
  // DESTINATION, not merely that some exit exists.
  it.each([
    ['ui/screens/CareerScreen.tsx', '§16.3 row 6 — ← title'],
    ['ui/screens/CareerCardScreen.tsx', '§16.3 row 14 — → title'],
  ])('%s routes to the title (%s)', (file) => {
    const source = readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf-8');
    expect(source).toMatch(/TITLE_ROUTE/);
  });
});

// --- Loop 8.6: the correction must not clobber a newer navigation -----------
//
// `useResolvedRoute` (app.tsx) corrects an illegal hash in an EFFECT, because
// writing to `location` is a side effect. The effect closes over the
// `requested` of the render that scheduled it, so a hash that changes before
// the effect flushes leaves it holding a correction for a route the app has
// already left — and writing that correction replaces the newer navigation with
// an older one.
//
// Loop 8.6 hit this for real. Route-splitting `#/scout/:i` put a chunk fetch
// between the resolve and the render, and the driver began failing about one
// run in three on a fast sequence of hash changes ending at `#/scout/3`,
// landing back on `#/offers`. The window predates the split; the split only
// widened it enough to catch.
//
// The fix is a live re-read of the hash inside the effect. That is app.tsx's to
// hold, not `resolveRoute`'s — this function is pure and was never wrong. What
// is asserted here is the PROPERTY the fix depends on: that a correction
// computed for one request says nothing about a different one, so applying it
// blind is unsound. If `resolveRoute` were idempotent across requests the guard
// would be unnecessary, and this test is what would notice that changing.
describe('a correction is about ONE request (Loop 8.6)', () => {
  it('resolves two illegal-then-legal requests to different answers', () => {
    // `/scout/x` is illegal and resolves to the slate; `/scout/3` is legal and
    // resolves to itself. An effect scheduled for the first and applied while
    // the hash reads the second would send the player to the slate — which is
    // exactly the observed failure.
    const withBout = { ...active, activeBout: null } as CareerState;
    expect(resolveRoute(withBout, '/scout/x')).toBe('/offers');
    expect(resolveRoute(withBout, '/scout/3')).toBe('/scout/3');
    expect(resolveRoute(withBout, '/scout/x')).not.toBe(resolveRoute(withBout, '/scout/3'));
  });

  it('app.tsx re-reads the live hash before applying a correction', () => {
    // The structural half. The two assertions above establish that a
    // correction is request-specific; only this one notices if the guard that
    // acts on that fact is deleted. A property test cannot see an effect body.
    const app = readFileSync(
      fileURLToPath(new URL('../src/app.tsx', import.meta.url)),
      'utf8',
    );
    const effect = app.slice(app.indexOf('if (resolved === requested) return;'));
    const body = effect.slice(0, effect.indexOf('navigate(resolved'));
    expect(body).toContain('currentRoute() !== requested');
  });

  it('resolves a legal route to itself, so a correction for it is a no-op', () => {
    // The other half: whenever the live hash and the closed-over request AGREE,
    // applying the correction is harmless — which is why the guard is a live
    // re-read rather than dropping the correction altogether.
    const withBout = { ...active, activeBout: null } as CareerState;
    for (const route of ['/offers', '/camp', '/ladder', '/life', '/hub', '/']) {
      expect(resolveRoute(withBout, route)).toBe(route);
    }
  });
});

// --- Review finding: `#/scout/:i` outlived the slate's own empty states ------
//
// `#/offers` refused to book an injured or capped fighter; `#/scout/:i`
// re-derived the slate and booked one anyway. Measured in a browser as a 26th
// fight past `maxCareerFights`. `canBook` is the precondition that closes it,
// and it is asymmetric ON PURPOSE — the slate stays reachable to explain, the
// scouting screen does not.
describe('a blocked slate closes scouting but not the slate (review fix)', () => {
  it('sends every scout route to the slate while booking is blocked', () => {
    for (const route of ['/scout/0', '/scout/3', '/scout/5']) {
      expect(resolveRoute(active, route, cannotBook)).toBe('/offers');
    }
  });

  it('keeps the slate itself legal, because that is where the reason is', () => {
    expect(resolveRoute(active, '/offers', cannotBook)).toBe('/offers');
  });

  it('reopens scouting the moment nothing blocks it', () => {
    expect(resolveRoute(active, '/scout/3', emptyRouteContext)).toBe('/scout/3');
  });

  it('still resolves to a fixed point while blocked', () => {
    // The property every route rule owes: whatever comes back must itself be
    // legal, or the app redirects in a loop instead of resolving.
    for (const route of KNOWN_ROUTES) {
      const once = resolveRoute(active, route, cannotBook);
      expect(resolveRoute(active, once, cannotBook)).toBe(once);
    }
  });

  it('defaults to bookable, so nothing that omits the flag changes behaviour', () => {
    expect(emptyRouteContext.canBook).toBe(true);
  });
});

// --- Review finding: a failed chunk fetch was a dead end ---------------------
//
// `DeferredScreen`'s dynamic import had no rejection handler. A chunk that
// failed to fetch left a bare unstyled `<p>Loading…</p>` — no register, no back
// path, ZERO controls on the page — plus an unhandled `TypeError: Failed to
// fetch dynamically imported module`. Measured by aborting the request in a
// browser.
//
// Survivable while the only split routes were `#/lab` and `#/kit`. Loop 8.6 put
// `#/scout/:i` and `#/ladder` behind it, both on a player's path, and §16.3's
// hard requirement is that every screen has a named back path. A screen that
// fails to load is still a screen.
describe('a screen that fails to load is still a screen', () => {
  const app = readFileSync(fileURLToPath(new URL('../src/app.tsx', import.meta.url)), 'utf8');

  it('handles the import rejection rather than leaving it unhandled', () => {
    // The whole defect in one assertion: there was no second argument.
    expect(app).toMatch(/setFailed\(true\)/);
  });

  it('gives the failure a back path and a retry, in the File register', () => {
    // Anchored to the whole component rather than to a branch's opening line:
    // the first version sliced between `if (failed)` and `if (!Screen)`, and
    // consolidating the two states into one wrapper made the second marker
    // vanish — so the slice was empty and the assertion passed on ''. A slice
    // that can silently match nothing is not an assertion about anything.
    const start = app.indexOf('function DeferredScreen');
    const component = app.slice(start, app.indexOf('\n}', start));
    expect(component).not.toBe('');
    expect(component).toContain('register="file"');
    // The back path, and the retry that makes a transient failure recoverable.
    expect(component).toContain('HUB_ROUTE');
    expect(component).toContain("t('app.error.retry')");
  });

  it('retries by RELOADING, because a failed import is cached', () => {
    // Measured, not assumed: the first version bumped a counter in the effect's
    // dependency list to call `import()` again, and the browser never
    // re-requested the file — a failed module fetch is cached in the module
    // map, so every retry returned the same rejected promise. "Try again" was
    // a control whose advice could not work, which is the same defect 8.5 found
    // in "rest in camp" and 8.6 found in the ladder's empty state.
    //
    // A reload clears the module map, and the route rides in the hash, so the
    // player lands back where they were.
    const start = app.indexOf('function DeferredScreen');
    const component = app.slice(start, app.indexOf('\n}', start));
    expect(component).toContain('window.location.reload()');
    expect(component).not.toMatch(/setAttempt|\[route, attempt\]/);
  });

  it('routes three PLAYER paths through it, which is why the above matters', () => {
    // If this list ever shrinks back to developer surfaces the requirement
    // relaxes — and if it grows, the failure state has to keep up.
    const map = app.slice(app.indexOf('DEFERRED_SCREENS'), app.indexOf('function DeferredScreen'));
    for (const route of ['/card', '/scout', '/ladder']) {
      expect(map).toContain(`'${route}':`);
    }
  });
});
