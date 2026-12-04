// routes.ts — Loop 8.1: DESIGN.md §16.3's one navigation rule.
//
// "The route is derived, never trusted." Before this loop the app had seventeen
// answers to "what happens on reload here", because every screen carried its own
// precondition as a `useEffect` that redirected after it had already rendered:
// FightScreen's guard, AftermathScreen's guard, CareerScreen's no-career branch,
// and — for CampScreen, CareerCardScreen, RevealScreen and LabScreen — no answer
// at all. `resolveRoute` is the single pure function that replaces all of them.
//
// It returns the requested route if that route is legal for the career state,
// and the nearest legal ancestor otherwise. Reload, deep link, typo and stale
// bookmark all go through the same rule.
//
// PURE. No store read, no `location`, no clock. The career comes in as an
// argument so the whole table is testable as data — which is exactly what
// tests/routes.spec.ts does.

import type { CareerState } from './state/store';

/**
 * The title. §16.3 row 1: "always legal", and it *is* the empty state, so a
 * career that does not exist has somewhere to land that is not an error.
 */
export const TITLE_ROUTE = '/';

/**
 * The new-run screen. §16.3 row 2 — where §9.3's three entry paths live, and the
 * only way into chargen that is not a typed hash (Loop 8.3).
 */
export const NEW_RUN_ROUTE = '/new';

/** The career hub. §16.3 row 6: legal iff a career exists. */
export const HUB_ROUTE = '/hub';

/**
 * The life screen. §16.3 row 8 — where §12's event deck reaches a player, and
 * where §8.3's bars stop being decoration on the hub (Loop 8.4).
 */
export const LIFE_ROUTE = '/life';

/**
 * The offer slate. §16.3 row 9 — where §16.5's scouting becomes a decision the
 * player makes rather than one the hub made for them (Loop 8.5).
 */
export const OFFERS_ROUTE = '/offers';

/** §16.3 row 10's `#/scout/:i`, without the parameter. */
export const SCOUT_ROUTE = '/scout';

/**
 * The ladder. §16.3 row 13 — where §4's "~#15 to the title" stops being an
 * integer on `CareerState` and becomes fifteen rungs the player can look at
 * (Loop 8.6).
 */
export const LADDER_ROUTE = '/ladder';

/** Loop 8.8 (§16.3 row 15): always legal — preferences need no career. */
export const SETTINGS_ROUTE = '/settings';

/** How many offers a slate holds. Duplicated from `career/offers.ts`'s
 *  `SLATE_SIZE` rather than imported, because routes.ts is deliberately free of
 *  content and career imports — it is a pure table over `CareerState` and that
 *  is what makes it testable as data. `tests/routes.spec.ts` asserts the two
 *  agree, so the duplication cannot drift silently. */
const SLATE_SIZE = 6;

/**
 * Every route the app can render today, with the predicate that makes it legal
 * and the route to fall back to when it is not.
 *
 * This is §16.3's table, complete as of Loop 8.8. A screen added later is added
 * here and nowhere else:
 * adding a screen to the app means adding a row to this table, which is the
 * property that stops the next dead end from being introduced by accident.
 */
interface RouteRule {
  /** Legal for this career state? */
  legal: (career: CareerState, ctx: RouteContext) => boolean;
  /** Where an illegal request goes — §16.3's "nearest legal ancestor". */
  fallback: (career: CareerState) => string;
}

/**
 * The parts of the session that are not career state but do decide legality.
 *
 * Only one so far: the aftermath report, which lives in the store outside
 * `career` because §16.2 makes it session state — the deltas across one
 * `applyAftermath` call, unrecoverable once the career has moved on. A reload on
 * `#/aftermath` therefore has nothing to show, and the rule says so here rather
 * than in a `useEffect` inside the screen.
 */
export interface RouteContext {
  hasAftermath: boolean;
  /**
   * Can a bout be accepted at all? (`career/offers.ts`'s `bookingBlock`.)
   *
   * Passed in rather than computed here for the same reason `SLATE_SIZE` is
   * duplicated above: this module is a pure table over `CareerState` and stays
   * free of content and career imports, and the answer depends on
   * `balance.maxCareerFights`. `app.tsx` computes it and hands it in, exactly
   * as it does `hasAftermath`.
   *
   * It gates `#/scout/:i` and NOT `#/offers`, which is the whole point:
   * `#/offers` must stay reachable to say WHY there are no offers (§16.3 row
   * 9's empty-state column), and the scouting screen must not, because its
   * "Take this fight" button books a bout the slate has refused.
   *
   * Defaults to `true` so every existing caller — and every test that does not
   * care — behaves exactly as before.
   */
  canBook: boolean;
}

export const emptyRouteContext: RouteContext = { hasAftermath: false, canBook: true };

/** A career exists once chargen (or a skip/daily roll) has committed a fighter. */
function hasCareer(career: CareerState): boolean {
  return career.player !== null;
}

/** Where a career-bearing player belongs when the route they asked for is not
 *  available to them: the hub if they have a career, the title if they do not. */
function homeFor(career: CareerState): string {
  return hasCareer(career) ? HUB_ROUTE : TITLE_ROUTE;
}

const ROUTES: Record<string, RouteRule> = {
  /**
   * §16.3 row 1: the title is always legal.
   *
   * Loop 8.1 held this stricter than the table on purpose — a career-bearing
   * player at `#/` was sent on to `#/hub`, because `#/` and `#/hub` rendered the
   * same component and the table's load-bearing promise ("an unknown route
   * resolves to the title rather than silently rendering the hub") is only a
   * claim about anything if the two are distinguishable. Loop 8.2 builds
   * `TitleScreen`, so they are, and the rule is the table's again.
   *
   * The consequence is not cosmetic: `#/` is now the one route a player can
   * reach in EVERY career state, which is what lets the card and the hub carry a
   * "quit to title" that goes somewhere other than where the player already is.
   */
  [TITLE_ROUTE]: { legal: () => true, fallback: () => TITLE_ROUTE },

  /**
   * §16.3 row 2: "always legal", entry from the title, back to the title.
   *
   * Legal with a career as well as without one, and that is the table's word
   * rather than an oversight: starting a second run over the top of a finished
   * career is how a player plays again, and chargen (rows 3–4) has been legal
   * from anywhere on the same reasoning since Loop 8.1. Nothing here commits
   * anything — the career in the store is untouched until one of the three
   * paths calls `startCareer` — so a player who opens `#/new` and thinks better
   * of it walks back to a title that still offers to continue.
   */
  [NEW_RUN_ROUTE]: { legal: () => true, fallback: () => TITLE_ROUTE },

  [HUB_ROUTE]: { legal: hasCareer, fallback: () => TITLE_ROUTE },

  // §16.3 rows 3–4. Chargen abandons rather than resumes: no partial chargen is
  // saved, so it is legal from anywhere — including over the top of a finished
  // career, which is how a player starts a second run today. Loop 8.3's `#/new`
  // becomes its front door; the route itself does not change.
  '/chargen': { legal: () => true, fallback: () => TITLE_ROUTE },

  // §16.3 row 9. Offers take the same precondition as camp and life — plus one
  // more that belongs to this screen alone. A player with a bout already
  // accepted is not choosing an opponent; they are avoiding one they agreed to
  // fight, and the hub's "back to the bout" is the honest control for that.
  [OFFERS_ROUTE]: {
    legal: (career) => hasCareer(career) && !career.retired && career.activeBout === null,
    fallback: homeFor,
  },

  // §16.3 row 13. "hub if no career" is the whole precondition — and unlike
  // camp, life and offers, a RETIRED player may still look. The ladder is a
  // fact about the division rather than an action inside a career, and a
  // finished career's last position is part of what its card means.
  [LADDER_ROUTE]: { legal: hasCareer, fallback: () => TITLE_ROUTE },

  // §16.3 row 8. Life takes the same precondition as camp, and for the same
  // reason: an event moves the bars of a career that is still being run. A
  // retired player has no week to spend and no bars that matter, so the deck
  // has nothing to draw for.
  [LIFE_ROUTE]: {
    legal: (career) => hasCareer(career) && !career.retired,
    fallback: homeFor,
  },

  // §16.3 row 7. Camp needs a fighter to train and a career that has not ended.
  '/camp': {
    legal: (career) => hasCareer(career) && !career.retired,
    fallback: homeFor,
  },

  // §16.3 row 11. Fight night is the one screen whose precondition is an object
  // rather than a flag: the accepted bout. Without one there is nothing to
  // simulate, and re-deriving one would silently start a fight the player never
  // agreed to.
  '/fight': {
    legal: (career) => hasCareer(career) && career.activeBout !== null,
    fallback: homeFor,
  },

  // §16.3 row 12: "legal while an unacknowledged result exists". That is exactly
  // `lastAftermath`, and it is session state, so a reload here lands on the hub —
  // correct, because the aftermath is a moment in a run and not a place in it.
  '/aftermath': {
    legal: (career, ctx) => hasCareer(career) && ctx.hasAftermath,
    fallback: homeFor,
  },

  // §16.3 row 14: "always legal with a career". A retired player's card is the
  // end of their run; an active player's is a progress report.
  '/card': { legal: hasCareer, fallback: () => TITLE_ROUTE },

  // §16.3 row 16: hidden, typed, always legal. Same for the component kit, which
  // is not in §16.3's table because it is not a game screen — it is Loop 6.2's
  // verification surface and the driver's, and it must stay reachable.
  [SETTINGS_ROUTE]: { legal: () => true, fallback: () => TITLE_ROUTE },

  '/lab': { legal: () => true, fallback: () => TITLE_ROUTE },
  '/kit': { legal: () => true, fallback: () => TITLE_ROUTE },
};

/** Every route the app knows how to render. Exported for the driver and for
 *  tests that want to assert the table is complete rather than sampled. */
export const KNOWN_ROUTES: readonly string[] = Object.keys(ROUTES);

/**
 * Normalise a raw hash into a route key.
 *
 * Trailing slashes and an empty hash both mean the title. Everything else is
 * matched exactly — a route that is not in the table is not a route, which is
 * what makes `#/garbage` resolve to the title instead of silently rendering the
 * hub (§16.3).
 */
function normalise(requested: string): string {
  const trimmed = requested.replace(/\/+$/, '');
  return trimmed === '' ? TITLE_ROUTE : trimmed;
}

/**
 * §16.3 row 10's `bad :i -> offers`, as a parse rather than a guard inside the
 * screen.
 *
 * `#/scout/:i` is the first parameterised route in the app, and the parameter
 * is the whole reason the row carries an "invalid" column that no other row
 * has. Deciding it here keeps §16.3's promise literally true — "the route is
 * derived, never trusted" — instead of letting a screen mount against `NaN`
 * and redirect after the fact, which is the pattern Loop 8.1 removed
 * everywhere else.
 *
 * Returns the slot for a well-formed, in-range index, and null for everything
 * else: a non-number, a negative, a float, a slot past the end of the slate.
 */
export function parseScoutSlot(requested: string): number | null {
  const trimmed = normalise(requested);
  if (!trimmed.startsWith(`${SCOUT_ROUTE}/`)) return null;
  const raw = trimmed.slice(SCOUT_ROUTE.length + 1);
  // `Number` rather than `parseInt`: `parseInt('2x')` is 2, and a route that
  // accepted `#/scout/2x` as slot 2 would be trusting the hash.
  const slot = Number(raw);
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLATE_SIZE) return null;
  return slot;
}

/**
 * §16.3's whole navigation model.
 *
 * @param career   the career state the route has to be legal for
 * @param requested the route the player asked for — from the hash, a link, a
 *                  bookmark, or a typo
 * @param ctx      session state that decides legality but is not persisted
 * @returns the route to actually render
 */
export function resolveRoute(
  career: CareerState,
  requested: string,
  ctx: RouteContext = emptyRouteContext,
): string {
  const route = normalise(requested);

  // §16.3 row 10. Scouting is legal exactly where the slate it reads from is,
  // and a malformed or out-of-range `:i` resolves to `#/offers` rather than to
  // the title — the row says so, and it is the better answer: the player asked
  // for a fighter on this slate and the slate is what they get back.
  // `startsWith` on the bare route as well as the slashed form: `#/scout/`
  // normalises its trailing slash away to `/scout`, and a bare `/scout` is a
  // scouting request with no index — which row 10 calls a bad `:i` and sends to
  // the slate, not an unknown route bound for the title.
  if (route === SCOUT_ROUTE || route.startsWith(`${SCOUT_ROUTE}/`)) {
    const offers = ROUTES[OFFERS_ROUTE];
    if (!offers.legal(career, ctx)) return offers.fallback(career);
    // A career that cannot be booked has nothing to scout, and the scouting
    // screen's "Take this fight" would book the bout `#/offers` just refused.
    // Sending it to the slate rather than to the hub is the same answer row 10
    // gives a bad `:i`, for the same reason: the player asked about this
    // slate, and the slate is where the explanation lives.
    if (!ctx.canBook) return OFFERS_ROUTE;
    return parseScoutSlot(route) === null ? OFFERS_ROUTE : route;
  }

  const rule = ROUTES[route];

  // §16.3: "An unknown route resolves to the title rather than silently
  // rendering the hub, which is what happens today." A typo in the hash used to
  // look exactly like a successful navigation, because every unmatched route
  // fell through to the career file.
  //
  // Loop 8.2 makes this the unconditional title it was always meant to be.
  // Loop 8.1 had to route a career-bearing player home instead, because `#/`
  // was not legal for them and a fallback that is not a fixed point is a
  // two-hop redirect rather than a resolution. Now that the title is legal in
  // every state, a typo lands on the front door — which is where a player who
  // typed something the game does not understand can actually see what the game
  // is, rather than being deposited in the middle of a career they may not have.
  if (!rule) return TITLE_ROUTE;

  if (rule.legal(career, ctx)) return route;

  const fallback = rule.fallback(career);
  // One hop, then a guaranteed terminal. A fallback chain that could loop is a
  // hang rather than a redirect, so a fallback that is not itself legal ends at
  // `homeFor`, whose two outcomes are each legal by construction: the hub needs
  // a career and is only chosen when there is one, and since Loop 8.2 the title
  // is legal unconditionally. That second half used to be the delicate one — it
  // held only because `#/` was the no-career state — and it is now the reason
  // this function cannot fail to terminate at all.
  const fallbackRule = ROUTES[fallback];
  if (fallbackRule && fallbackRule.legal(career, ctx)) return fallback;
  return homeFor(career);
}
