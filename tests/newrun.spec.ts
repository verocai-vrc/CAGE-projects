// newrun.spec.ts — Loop 8.3's verify, all three clauses:
//
//   "all three paths produce a valid `Origin` and a playable career; the daily
//    stamp appears on hub/camp/life/offers/card in a daily run and nowhere in a
//    normal one; no new token or palette was introduced (grep the diff)."
//
// The first clause is a fact about two functions and is tested directly. The
// second is the interesting one, and the reason this loop chose derivation over
// a stored flag: because daily-ness is a function of the seed, "does the stamp
// appear" reduces to `isDailySeed`, which is decidable without rendering
// anything — and the ONE place that calls it is the one component every File
// screen roots in, so covering that one call site covers all five screens and
// every screen M8 has left to build. The third is a source check, in the style
// of tests/tokens.spec.ts, because "no new token" is a claim about the files.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { amateurMoments, lifeEvents } from '../src/content';
import { buildDailySetup, isDailySeed, todayDateString } from '../src/career/daily';
import { rollRandomOrigin } from '../src/career/origin';
import { originRng, rollCareerSeed } from '../src/career/seed';
import { startCareer } from '../src/career/progression';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { OriginSchema, CareerStateSchema } from '../src/state/schema';
import { NEW_RUN_ROUTE, KNOWN_ROUTES } from '../src/routes';

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf-8');
}

/**
 * The same file with its comments removed, for the assertions that mean "does
 * not CALL this" rather than "does not mention this".
 *
 * `[^\r\n]` rather than `.*$`: every file in this repo has CRLF endings, and a
 * `.*$` line-comment stripper silently matches nothing on those — the bug this
 * loop found sitting in tests/record.spec.ts since Loop 7.4, where it had been
 * reporting comments as code for eight loops. tests/seed.spec.ts's
 * `stripComments` is the form that got it right and is the one copied here.
 */
function readCode(rel: string): string {
  return read(rel).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\r\n]*/g, '');
}

/** The two folds `NewRunScreen` runs, transcribed exactly as it runs them. If
 *  these drift from the screen, the structural test at the bottom of this file
 *  is what notices. */
function skipPathCareer(seed: string) {
  const rng = originRng(seed);
  const origin = rollRandomOrigin(amateurMoments, rng);
  const face = serializeFaceCode(faceFromSeed(rng));
  return { origin, career: startCareer(origin, seed, 'player-1', 'Your Fighter', { face }) };
}

function dailyCareer(seed: string) {
  const { origin } = buildDailySetup(seed, amateurMoments, lifeEvents);
  const face = serializeFaceCode(faceFromSeed(originRng(seed)));
  return { origin, career: startCareer(origin, seed, 'player-1', 'Your Fighter', { face }) };
}

// §9.3: "Because the wrapper already outputs a self-contained `Origin`, the skip
// path is nearly free: generate a valid `Origin` from the RNG and hand it to the
// same pro-debut entry point." Both non-wrapper paths are that sentence, so what
// has to hold is that the Origin really is valid and the career really is
// playable — not merely that the functions returned something.
describe("§9.3 — all three entry paths produce a valid Origin and a playable career", () => {
  // The third path is chargen, which builds its Origin from the player's six
  // choices rather than from a roll. It has its own coverage (tests/origin.spec.ts
  // and the driver's chargen walk); what belongs here is the shape it shares
  // with the other two, asserted through the same `startCareer` fold.
  const paths = [
    ['skip: random prospect', () => skipPathCareer(rollCareerSeed())],
    ["today's prospect", () => dailyCareer(todayDateString())],
    // A fixed date rather than today's, so the daily half of this suite cannot
    // pass or fail depending on the day it is run.
    ["a daily on a fixed date", () => dailyCareer('2026-08-26')],
  ] as const;

  it.each(paths)('%s produces a schema-valid Origin', (_what, build) => {
    expect(OriginSchema.safeParse(build().origin).success).toBe(true);
  });

  it.each(paths)('%s produces a schema-valid career', (_what, build) => {
    expect(CareerStateSchema.safeParse(build().career).success).toBe(true);
  });

  // "Playable" is more than "parses". A career the hub can render needs the
  // fields every screen from here to retirement reads, and a career that starts
  // retired or mid-bout is not a start.
  it.each(paths)('%s produces a career that is actually startable', (_what, build) => {
    const { career } = build();
    expect(career.player).not.toBeNull();
    expect(career.player!.record).toEqual({ wins: 0, losses: 0, draws: 0, noContests: 0 });
    expect(career.origin).not.toBeNull();
    expect(career.coach).not.toBeNull();
    expect(career.gymId).not.toBe('');
    expect(career.seed).not.toBe('');
    expect(career.activeBout).toBeNull();
    expect(career.retired).toBe(false);
    expect(career.fightHistory).toEqual([]);
  });

  // The re-parenting claim this loop rests on: moving the two folds from
  // TitleScreen to NewRunScreen changed the file they live in and nothing else.
  // A daily career built here must be the same career §16.2's determinism tests
  // pin, or the move quietly broke the shared daily.
  it('a daily career is still a pure function of its date', () => {
    expect(dailyCareer('2026-08-26').career).toEqual(dailyCareer('2026-08-26').career);
    expect(dailyCareer('2026-08-27').career).not.toEqual(dailyCareer('2026-08-26').career);
  });

  it('a skip-path career is still a pure function of its seed', () => {
    expect(skipPathCareer('FIXEDSEED1').career).toEqual(skipPathCareer('FIXEDSEED1').career);
  });
});

// §16.3: "A daily career renders in The File exactly like any other, with a
// `DAILY · <date>` rubber stamp in the corner of the sheet on every File screen
// and the seed printed in the mono voice."
describe('§16.3 — the daily stamp is derived from the seed, not stored', () => {
  it('a date-shaped seed is a daily run', () => {
    for (const seed of ['2026-08-26', '2024-01-01', '1999-12-31']) {
      expect(isDailySeed(seed)).toBe(true);
    }
  });

  it("today's seed is a daily run", () => {
    expect(isDailySeed(todayDateString())).toBe(true);
  });

  // The property the whole approach rests on, asserted against the REAL
  // generator rather than against a description of its alphabet. If someone ever
  // adds `-` to `rollCareerSeed`'s character set, this fails here rather than
  // showing a DAILY stamp on a normal career months later.
  it('a rolled career seed is never mistaken for a daily', () => {
    for (let i = 0; i < 2000; i++) {
      expect(isDailySeed(rollCareerSeed())).toBe(false);
    }
  });

  it('an empty seed — the career that has not started — is not a daily', () => {
    expect(isDailySeed('')).toBe(false);
  });

  // Anchored and shape-checked, not merely "contains a hyphen". The string goes
  // on screen under a `DAILY ·` mark, so something that is not a date must not
  // be presented as one.
  it('rejects a seed that is hyphenated but not a date', () => {
    for (const seed of ['2026-8-26', '26-08-2026', 'ABCD-EF-GH', '2026-08-26-01', 'x2026-08-26', '2026-08-2']) {
      expect(isDailySeed(seed)).toBe(false);
    }
  });
});

// The five screens §16.3 names, plus the structural reason one call site covers
// all of them. A per-screen assertion would be five copies of the same fact and
// would say nothing about the sixth screen M8 adds next.
describe('§16.3 — every File screen wears the stamp, and no Broadcast screen does', () => {
  const screen = read('src/ui/components/Screen.tsx');

  // hub, camp, life, offers, card — the loop's list. Each roots in `Screen`,
  // which is what makes them stamped; a screen that did NOT would be a screen
  // that had stopped using the layout primitive, which is the thing to catch.
  const FILE_SCREENS = [
    'src/ui/screens/CareerScreen.tsx',
    'src/ui/screens/CampScreen.tsx',
    // Loop 8.4: `#/life` moved from the not-built list below into this one, which
    // is exactly the hand-off 8.3 wrote that tripwire for.
    'src/ui/screens/LifeScreen.tsx',
    // Loop 8.5: `#/offers` and `#/scout/:i` make the same trip, off the
    // not-built tripwire below and into the stamped list.
    'src/ui/screens/OffersScreen.tsx',
    'src/ui/screens/ScoutScreen.tsx',
    // Loop 8.6: `#/ladder`, off the tripwire and into the stamped list. The
    // fourth screen to make this trip and the fourth time the tripwire below
    // did its job.
    'src/ui/screens/LadderScreen.tsx',
    'src/ui/screens/CareerCardScreen.tsx',
    'src/ui/screens/NewRunScreen.tsx',
    'src/ui/screens/TitleScreen.tsx',
  ];

  it.each(FILE_SCREENS)('%s roots in Screen, so it inherits the stamp', (file) => {
    expect(read(file)).toMatch(/<Screen[\s>]/);
    expect(read(file)).toMatch(/register="file"/);
  });

  // `#/settings` is 8.8's — the last row of §16.3 with no screen behind it. It
  // is asserted still absent, so when it arrives this fails and whoever adds it
  // moves it into the list above rather than forgetting the stamp. `#/life`
  // made exactly that trip in Loop 8.4, `#/offers` in 8.5, and `#/ladder` in
  // 8.6.
  it.each(['/settings'])('%s is not built yet, so its stamp is later work', (route) => {
    expect(KNOWN_ROUTES).not.toContain(route);
  });

  // And the other half of that hand-off, asserted rather than assumed: the
  // routes the tripwires used to guard are in the table, with screens behind
  // them.
  it.each(['/life', '/offers', '/ladder'])('§16.3: %s is built, and stamped like every other File screen', (route) => {
    expect(KNOWN_ROUTES).toContain(route);
  });

  it('the stamp is decided in exactly one place', () => {
    expect(screen).toContain('isDailySeed');
    // Nowhere else. A second call site is a second answer to "is this a daily",
    // which is the drift this loop avoided by not storing a flag.
    for (const file of [...FILE_SCREENS, 'src/ui/screens/ChargenWrapper.tsx', 'src/app.tsx']) {
      expect(readCode(file)).not.toContain('isDailySeed');
    }
  });

  it('never stamps the Broadcast — fight night is not paperwork', () => {
    expect(screen).toMatch(/register !== 'file'/);
    expect(readCode('src/ui/screens/FightScreen.tsx')).not.toContain('isDailySeed');
  });

  it('prints the date in the mono voice, as §16.3 asks', () => {
    // `flat` is Stamp's mono, unrotated variant — Stamp.module.css has carried it
    // since Loop 6.2 with a comment naming this loop as its user.
    expect(screen).toMatch(/<Stamp flat>/);
    expect(screen).toContain('DAILY');
  });

  // The gallery is the one File screen that must NOT stamp: it renders against
  // whatever career is in the store and is not part of a run.
  it('the component kit opts out', () => {
    expect(read('src/ui/screens/KitScreen.tsx')).toMatch(/\bnoStamp\b/);
  });
});

// "No new token or palette was introduced (grep the diff)" — the loop's third
// verify clause, as a test rather than a habit. tests/tokens.spec.ts owns the
// palette itself; what is checked here is that this loop's two new/changed
// style surfaces spend nothing new.
describe('§16.3 — the daily is a stamp, not a skin', () => {
  const screenCss = read('src/ui/components/Screen.module.css');
  const newRun = read('src/ui/screens/NewRunScreen.tsx');

  it('the new-run screen adds no CSS module of its own', () => {
    expect(newRun).not.toMatch(/\.module\.css/);
  });

  // §16.3 explicitly discards "a distinct accent colour for daily runs": "A
  // third palette is a third register wearing a different hat, and §15.1 forbids
  // it." So the stamp rule may position the mark and nothing else — every colour
  // it wears comes from `Stamp`, which was built in Loop 6.2.
  it('the stamp rule declares no colour of its own', () => {
    const rule = screenCss.slice(screenCss.indexOf('.stamp {'));
    const body = rule.slice(0, rule.indexOf('}'));
    expect(body).not.toMatch(/color|background|border|--stamp|--mark/);
  });

  it('defines no new custom property anywhere in this loop’s CSS', () => {
    // A `--foo:` declaration in a component module is a token defined outside
    // tokens.css, which §15.2 does not allow.
    expect(screenCss).not.toMatch(/^\s*--[\w-]+\s*:/m);
  });
});

// The re-parenting itself: §9.3's paths must exist in exactly one place. Two
// copies is the "two front doors that drift" failure Loop 8.2 named when it
// deleted the hub's no-career branch, and this loop performs the same move
// again — so it is worth the same assertion.
describe('§9.3 — the three entry paths live in exactly one place', () => {
  const newRun = read('src/ui/screens/NewRunScreen.tsx');
  const title = readCode('src/ui/screens/TitleScreen.tsx');
  const hub = readCode('src/ui/screens/CareerScreen.tsx');

  it('the new-run screen owns all three', () => {
    expect(newRun).toContain('#/chargen');
    expect(newRun).toContain('rollCareerSeed');
    expect(newRun).toContain('buildDailySetup');
    expect(newRun).toContain('startCareer');
  });

  it.each([
    ['the title', () => title],
    ['the hub', () => hub],
  ])('%s starts no career of its own', (_what, get) => {
    expect(get()).not.toContain('startCareer');
    expect(get()).not.toContain('rollCareerSeed');
    expect(get()).not.toContain('buildDailySetup');
  });

  it('the title links to the new-run route rather than duplicating it', () => {
    expect(title).toContain('NEW_RUN_ROUTE');
  });

  // §16.3 row 3: "← new run (abandons)". Leaving chargen returns to the screen
  // the player entered from, which is where the other two paths are.
  it('chargen abandons back to the new-run screen', () => {
    expect(readCode('src/ui/screens/ChargenWrapper.tsx')).toContain('NEW_RUN_ROUTE');
  });

  it('the route is in the table, which is what makes it linkable at all', () => {
    expect(KNOWN_ROUTES).toContain(NEW_RUN_ROUTE);
  });
});
