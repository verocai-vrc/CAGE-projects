// title.spec.ts — Loop 8.2's verify: §16.3 row 1's four cold-open states.
//
// The loop's stated verify is "all four branches screenshot at three viewports;
// the discarded branch triggers from a hand-written version-2 envelope in
// `localStorage`; 'continue' resumes at the correct screen via `resolveRoute`."
// The screenshots are the driver's job — they need a browser. This file covers
// the part that is a fact about the code rather than about pixels, and it covers
// it at the seam that makes the screenshots meaningful in the first place:
// `titleBranch` is a pure function of (hasPlayer, retired, status), so WHICH
// cold open a player sees is decidable without rendering anything.
//
// That split is deliberate. A screenshot proves a branch LOOKS right; it cannot
// prove the branch was SELECTED right, because a screenshot of the wrong branch
// still looks like a screen. The interesting failure here — a discarded save
// silently reading as a first run — is invisible to a screenshot and obvious to
// this table.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { titleBranch, type TitleBranch } from '../src/ui/screens/TitleScreen';
import { t } from '../src/i18n';
import { HUB_ROUTE, resolveRoute, TITLE_ROUTE } from '../src/routes';
import { loadCareer, type LoadStatus } from '../src/state/persist';
import { initialCareerState, type CareerState } from '../src/state/store';
import type { Fighter } from '../src/engine/types';
import type { ActiveBout } from '../src/career/bout';

const STORAGE_KEY = 'cage:save';

const player = { id: 'player-1', name: 'Test Fighter' } as unknown as Fighter;
const bout = { index: 0, tactics: {}, momentOverrides: {}, roundsRevealed: 0 } as unknown as ActiveBout;

const noCareer: CareerState = initialCareerState;
const active: CareerState = { ...initialCareerState, seed: 's', player };
const inBout: CareerState = { ...active, activeBout: bout };
const retired: CareerState = { ...active, retired: true };

function makeMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  };
}

// §16.3 row 1's four states, as the (career × load status) pairs that produce
// them. Every combination that can actually occur is here: `status` has three
// values and the career two relevant flags, and the rows below are the reachable
// products of that — a career sitting in the store cannot itself have come from
// a discarded load, because a discarded load stores nothing.
interface Case {
  what: string;
  hasPlayer: boolean;
  retired: boolean;
  status: LoadStatus;
  expected: TitleBranch;
}

const CASES: Case[] = [
  {
    what: 'first run — nothing in storage',
    hasPlayer: false,
    retired: false,
    status: 'empty',
    expected: 'no-save',
  },
  {
    what: 'a save was restored and the run is live',
    hasPlayer: true,
    retired: false,
    status: 'loaded',
    expected: 'in-progress',
  },
  {
    what: 'a save was restored and the career has ended',
    hasPlayer: true,
    retired: true,
    status: 'loaded',
    expected: 'finished',
  },
  {
    what: 'a save existed and could not be read',
    hasPlayer: false,
    retired: false,
    status: 'discarded',
    expected: 'discarded',
  },
  // Not a load at all: a career started in this session, from the title's own
  // "new career" controls. The status is still whatever hydration reported —
  // 'empty' on a first run — and the branch has to follow the career rather than
  // the status, or starting a run would leave the player looking at the screen
  // that offers to start one.
  {
    what: 'career started this session over an empty load',
    hasPlayer: true,
    retired: false,
    status: 'empty',
    expected: 'in-progress',
  },
  // The same, after a discarded save: the replacement career is a real career,
  // not a lingering error state.
  {
    what: 'career started this session after a discarded save',
    hasPlayer: true,
    retired: false,
    status: 'discarded',
    expected: 'in-progress',
  },
];

describe('§16.3 row 1 — which cold open a player sees', () => {
  it.each(CASES)('$what -> $expected', ({ hasPlayer, retired: isRetired, status, expected }) => {
    expect(titleBranch(hasPlayer, isRetired, status)).toBe(expected);
  });

  // The ordering bug `titleBranch`'s comment exists to prevent, asserted rather
  // than described. Testing `discarded` before `no-save` is the whole reason the
  // two are distinguishable: both leave the store empty, so a hasPlayer-first
  // branch would collapse them, and the player who just lost a career would get
  // a first-run screen with no explanation. §16.2 singles out exactly this case
  // as the one owed a sentence.
  it('separates a discarded save from a first run, though both leave no career', () => {
    expect(titleBranch(false, false, 'discarded')).not.toBe(titleBranch(false, false, 'empty'));
  });

  // Stated as a property so a future branch cannot be added that offers
  // "continue" to someone with nothing to continue.
  it('never offers to continue a career that does not exist', () => {
    for (const status of ['empty', 'loaded', 'discarded'] as const) {
      expect(['no-save', 'discarded']).toContain(titleBranch(false, false, status));
      expect(['no-save', 'discarded']).toContain(titleBranch(false, true, status));
    }
  });
});

// The loop's verify: "the discarded branch triggers from a hand-written
// version-2 envelope in `localStorage`." Hand-written rather than produced by
// `saveCareer`, because the failure being reproduced is a save THIS BUILD DID
// NOT WRITE — a player returning to an updated game.
describe('§16.2 — a save this build cannot read reaches the discarded branch', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = makeMemoryStorage();
  });

  // The loop spec says "a hand-written version-2 envelope". It is written by
  // hand exactly as specified — and version 2 is genuinely unreadable, because
  // `SAVE_VERSION` has since moved to 10. That is the realistic shape of this
  // failure: not a save from the future, but one from an older build a returning
  // player still has in their browser. The number is deliberately NOT imported
  // from persist.ts — a test that computed "some version that is not the current
  // one" would keep passing if version checking were removed entirely.
  it('a version-2 envelope loads as discarded, and the title says so', () => {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 2, career: { seed: 'from-an-older-build', player: null } }),
    );

    const result = loadCareer(storage);
    expect(result.status).toBe('discarded');
    // A save that cannot be read is REPLACED, not half-merged. The branch below
    // depends on that being true — a partially restored career would have a
    // player and would read as `in-progress`.
    expect(result.career).toEqual(initialCareerState);
    expect(titleBranch(result.career.player !== null, result.career.retired, result.status)).toBe(
      'discarded',
    );
  });

  it('malformed JSON reaches the same branch rather than throwing at boot', () => {
    storage.setItem(STORAGE_KEY, '{not json at all');
    const result = loadCareer(storage);
    expect(result.status).toBe('discarded');
    expect(titleBranch(false, false, result.status)).toBe('discarded');
  });

  it('an empty slot is a first run, not a discarded one', () => {
    const result = loadCareer(storage);
    expect(result.status).toBe('empty');
    expect(titleBranch(false, false, result.status)).toBe('no-save');
  });
});

// The loop's third verify: "'continue' resumes at the correct screen via
// `resolveRoute`." The screen's `resume()` asks the resolver for `/fight` when a
// bout is live and the hub otherwise. What is asserted here is that ASKING IS
// ENOUGH — that the resolver's answer is the correct destination in each case,
// so the title needs no second copy of §16.3's rule.
describe("§16.3 — 'continue' resumes through resolveRoute, not a rule of its own", () => {
  it('a career with no live bout resumes at the hub', () => {
    expect(resolveRoute(active, HUB_ROUTE)).toBe(HUB_ROUTE);
  });

  it('a career with a live bout resumes at fight night', () => {
    expect(resolveRoute(inBout, '/fight')).toBe('/fight');
  });

  // The safety half, and the reason delegating beats branching here: if the bout
  // were gone by the time the player pressed continue, asking for `/fight`
  // returns the hub rather than a screen with nothing to simulate. The title
  // cannot ask for something illegal and get it.
  it('asking for fight night without a bout lands on the hub, never a dead screen', () => {
    expect(resolveRoute(active, '/fight')).toBe(HUB_ROUTE);
  });

  // And the title stays legal in every one of the four states — the relaxation
  // this loop made in routes.ts. Without it, the "quit to title" controls added
  // to the hub and the card would bounce straight back.
  it.each([
    ['no career', noCareer],
    ['active', active],
    ['in a bout', inBout],
    ['retired', retired],
  ] as const)('the title is reachable from %s', (_what, career) => {
    expect(resolveRoute(career, TITLE_ROUTE)).toBe(TITLE_ROUTE);
  });
});

// Structural claims about the screen, in the style of tests/purity.spec.ts and
// routes.spec.ts's back-path check: what is guarded is the existence of an
// affordance, which is a fact about the file. The driver proves they work; this
// proves they were not quietly dropped.
describe('§16.3 row 1 — every branch offers a way forward', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../src/ui/screens/TitleScreen.tsx', import.meta.url)),
    'utf-8',
  );

  it('renders all four branches', () => {
    for (const branch of ['discarded', 'finished', 'in-progress', 'no-save'] as const) {
      expect(source).toContain(`'${branch}'`);
    }
  });

  // Loop 8.3 moved §9.3's three paths to `#/new`, so what the title owes a
  // player is a way TO them rather than the paths themselves. The inverse is
  // asserted too: leaving a copy behind on the title is the "two front doors
  // that drift" failure Loop 8.2 deleted the hub's branch to avoid, and it
  // would pass a test that only checked the link exists.
  it("offers a way to §9.3's three paths, on every branch", () => {
    expect(source).toContain('#${NEW_RUN_ROUTE}');
    // Rendered outside every `branch === ...` guard — a player mid-career can
    // start another run, because the control is now a link that commits nothing.
    expect(source).not.toMatch(/branch !== 'in-progress'/);
  });

  it('no longer starts a career itself', () => {
    for (const gone of ['skipToRandomProspect', 'startTodaysProspect', 'startCareer', '#/chargen']) {
      expect(source).not.toContain(gone);
    }
  });

  // The discarded branch's whole point (§16.2: "a plain explanation, not a stack
  // trace"). A screen that caught the error and said nothing would pass every
  // other test in this file.
  it('explains a discarded save in prose, with no error object in sight', () => {
    expect(source).toContain("t('title.discarded.body')");
    expect(t('title.discarded.body')).toMatch(/não pôde ser lida/);
    expect(source).not.toMatch(/\.stack\b|console\.error/);
  });

  // §15.2 reserves the pink sheet for bad news, and a lost career is the only
  // bad news the title can carry.
  it('files the discarded explanation on the medical sheet', () => {
    expect(source).toMatch(/variant="medical"/);
  });

  // The title is a File screen, not a Broadcast one — it is the cover of the
  // document (§15.1). A register slip here is the first thing a player ever
  // sees, so it is worth one line.
  it('is in the File register', () => {
    expect(source).toMatch(/register="file"/);
  });

  // Loop 8.1 handed forward 350 bytes of CSS raw headroom with four screens
  // still to come. This screen spends none of it: no module, no new token.
  it('introduces no CSS module of its own', () => {
    expect(source).not.toMatch(/\.module\.css/);
  });
});
