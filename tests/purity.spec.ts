// Loop 7.18 — the M7 gate's purity clause, enforced rather than eyeballed.
//
// DESIGN.md Appendix B and §16.9 between them make three claims about what may
// appear in `src/`, and eslint.config.js already enforces two of them at the
// directory level: `/engine` imports nothing from `/ui`, `/state`, `/career` or
// `/narration`, and neither `/engine` nor `/narration` may reach for
// `Math.random`, `Date`, `window` or `document`.
//
// The third has never been enforced anywhere, and it is the one the M7 gate
// names: "zero `Math.random`/`Date` outside the daily-date helper." That is a
// claim about the WHOLE of `src/`, not about two directories, and lint rules
// scoped to those directories cannot see it. It found a real hole at the gate —
// see the RiskLadder note below.
//
// Source-text checks rather than runtime ones, because the failure being
// guarded against is a line of code existing, not a behaviour being observed.

/// <reference types="node" />

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

/** Source with comments stripped — a rule about code should not fail on prose. */
function code(path: string): string {
  return readFileSync(path, 'utf-8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const FILES = sourceFiles(SRC).map((path) => ({
  path,
  rel: relative(SRC, path).replace(/\\/g, '/'),
  code: code(path),
}));

describe('§16.9: zero clock, zero unseeded randomness, anywhere in src/', () => {
  /**
   * The one exception, named in the gate item itself.
   *
   * §16.2 removed the three `Date.now()` call sites in `CareerScreen` that made
   * a career's fights unreproducible. What is left is the helper that answers
   * "what day is it" for the daily challenge, which is the one question in the
   * game whose answer must come from the clock.
   */
  const DATE_ALLOWED = ['career/daily.ts'];

  it('reads the clock in exactly one place, and it is the daily-date helper', () => {
    const offenders = FILES.filter(
      (file) => /\bDate\.now\s*\(|\bnew\s+Date\s*\(/.test(file.code),
    ).map((file) => file.rel);
    expect(offenders.sort()).toEqual([...DATE_ALLOWED].sort());
  });

  it('calls Math.random nowhere at all', () => {
    // Loop 7.18 found the last one, in MomentBar's RiskLadder, and it was not
    // the harmless UI-local roll its comment claimed: a busted climb calls
    // `onResolve(-1)`, which becomes a PERSISTED `momentOverride` and
    // re-simulates the bout. An unseeded draw there is a clock-shaped hole in
    // §16.2's "the same career seed replays a whole career" and in §8.5's
    // daily, where two players making identical choices must get identical
    // results. It is seeded from the bout seed now.
    const offenders = FILES.filter((file) => /\bMath\.random\s*\(/.test(file.code))
      .map((file) => file.rel);
    expect(offenders).toEqual([]);
  });

  it('rolls a career seed from crypto, not from the clock', () => {
    // The one place the game legitimately needs entropy: a fresh career's seed.
    // §16.2 is explicit that it may not come from `Date.now()` — two careers
    // started in the same millisecond must not share a seed.
    const seedFile = FILES.find((file) => file.rel === 'career/seed.ts');
    expect(seedFile?.code).toMatch(/crypto\.getRandomValues/);
  });
});

describe('Appendix B: the directory rules, checked at source', () => {
  const under = (prefix: string) => FILES.filter((file) => file.rel.startsWith(prefix));

  it('/engine imports nothing from /ui, /state, /career or /narration', () => {
    for (const file of under('engine/')) {
      for (const forbidden of ['ui/', 'state/', 'career/', 'narration/']) {
        expect(file.code, `${file.rel} imports /${forbidden}`)
          .not.toMatch(new RegExp(`from '\\.\\./${forbidden}`));
      }
    }
  });

  /**
   * The globals, matched as globals.
   *
   * `\bwindow\b` is not this rule: `select.ts` calls its anti-repeat buffer
   * `state.window`, and a check that failed on a PROPERTY named window would be
   * legislating vocabulary rather than purity. eslint's `no-restricted-globals`
   * draws the same distinction; this is the source-text form of it.
   */
  const GLOBAL_DOM = /(?<![.\w$])(window|document)\s*[.[]/;
  const GLOBAL_DATE = /(?<![.\w$])Date\s*[.(]|new\s+Date\b/;
  const GLOBAL_RANDOM = /\bMath\.random\s*\(/;

  it('/engine touches no clock, no DOM and no global randomness', () => {
    for (const file of under('engine/')) {
      expect(file.code, `${file.rel}: DOM`).not.toMatch(GLOBAL_DOM);
      expect(file.code, `${file.rel}: clock`).not.toMatch(GLOBAL_DATE);
      expect(file.code, `${file.rel}: randomness`).not.toMatch(GLOBAL_RANDOM);
    }
  });

  it('/narration imports nothing from /ui or /state (§16.6)', () => {
    for (const file of under('narration/')) {
      expect(file.code, `${file.rel} imports /ui`).not.toMatch(/from '\.\.\/ui\//);
      expect(file.code, `${file.rel} imports /state`).not.toMatch(/from '\.\.\/state\//);
    }
  });

  it('/narration touches no clock, no DOM and no global randomness', () => {
    for (const file of under('narration/')) {
      expect(file.code, `${file.rel}: DOM`).not.toMatch(GLOBAL_DOM);
      expect(file.code, `${file.rel}: clock`).not.toMatch(GLOBAL_DATE);
      expect(file.code, `${file.rel}: randomness`).not.toMatch(GLOBAL_RANDOM);
    }
  });

  it('/fight imports nothing from /ui and touches no clock, no DOM and no global randomness', () => {
    for (const file of under('fight/')) {
      expect(file.code, `${file.rel} imports /ui`).not.toMatch(/from '\.\.\/ui\//);
      expect(file.code, `${file.rel}: DOM`).not.toMatch(GLOBAL_DOM);
      expect(file.code, `${file.rel}: clock`).not.toMatch(GLOBAL_DATE);
      expect(file.code, `${file.rel}: randomness`).not.toMatch(GLOBAL_RANDOM);
    }
  });

  it('beat extraction takes no rng, in the signature or anywhere else', () => {
    // §16.6's Stage 1 is "pure, NO RNG", and the contract is that the parameter
    // does not exist rather than that it is unused — an extractor that could
    // draw would make a corner call re-narrate the prefix it already showed.
    const beats = FILES.find((file) => file.rel === 'narration/beats.ts');
    expect(beats?.code).not.toMatch(/\brng\b/);
  });
});
