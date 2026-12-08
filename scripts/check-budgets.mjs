// check-budgets.mjs — Loop 6.12: DESIGN.md §15.9's budgets, enforced in CI
// against a real build rather than estimated from source.
//
//   node scripts/check-budgets.mjs        # requires dist/ from `npm run build`
//   npm run budget
//
// §15.9's table, and where each line is enforced:
//
//   | CSS                          | 40KB raw / 10KB gzip| here                  |
//   | Fonts                        | 60KB total woff2    | here                  |
//   | Inline SVG (faces+flags+     | 14KB                | tests/sprite.spec.ts  |
//   |   plates)                    |                     |                       |
//   | JS delta, M9 (since M8)      | 60KB raw            | here                  |
//   | Total transfer, gzipped      | 220KB               | here                  |
//   | Raster assets                | 200KB, favicon exc. | here                  |
//   | DOM nodes, busiest screen    | 1200                | driver.mjs            |
//
// The table above shows M9's ceilings, set at Loop 9.0 (the revamp spec, §4,
// replaces the M6-era figures). The history of the earlier ones stays below.
//
// Inline SVG lives in sprite.spec.ts because the geometry is JSX: it is
// measurable at source (where the per-family 1.5KB/6KB sub-budgets already
// are) and indistinguishable from surrounding component code once minified
// into the bundle. Everything a browser actually downloads is measured here.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, extname, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');

const KB = 1024;

// Milestone baselines for the JS-delta budgets. Both measured, not guessed —
// `npm install && npm run build` in a worktree at the named commit:
//
//   1e07e97  "Loop 5.2: shareable result — M5 done"   179,840 bytes
//            The last commit before Loop 6.1. It also emits the 90-byte
//            stylesheet DEVELOPMENT_LOOPS.md's M6 preamble describes, which
//            confirms it is the right pre-revamp baseline.
//   26f41c4  "Loop 6.12: ... — M6 done"                203,271 bytes
//
// Both comparisons are initial-chunk to initial-chunk: bytes a player downloads
// before the first screen paints. Lazily-loaded route chunks are excluded from
// every side — at M5 there were none, and since Loop 6.12 there are two
// developer routes (#/lab, #/kit) that no player path reaches.
const M5_BASELINE_JS_BYTES = 179_840;
const M6_BASELINE_JS_BYTES = 203_271;
//   162e487  "Loop 7.18: M7 gate — PASS"               241,671 bytes
//            Measured the same way at Loop 8.3, from a clean worktree build.
const M7_BASELINE_JS_BYTES = 241_671;
//   M8 close (Loop 8.9)                                 230,032 bytes
//            Measured at Loop 9.0 from a fresh `npm run build`: the sum of the
//            three chunks index.html references (95,769 + 78,562 + 55,701).
//            The M8 life-deck cut (Loop 8.8) left it below M7's.
const M8_BASELINE_JS_BYTES = 230_032;

// §15.9's "JS delta from the revamp" measured what M6 cost, and M6 is closed:
// it settled at 22.84KB against an amended 24KB ceiling. Loop 7.1 showed why it
// cannot also serve as the live ceiling — measured against the M5 baseline,
// every future loop's growth counts against a budget for work that already
// shipped, and the seed plus the session wiring alone left 70 bytes of it.
//
// §16.9 is explicit about what replaces it: "Two separate CI checks replace the
// one — initial transfer ≤ 150 KB gzip, narration chunk ≤ 13 KB gzip", and it
// sizes M7's own JS at "~25KB raw". So the M6 delta is reported as settled
// history and the live ceiling re-baselines at the M6 close.
const BUDGETS = {
  // M9 ceilings, set at Loop 9.0: the revamp (spec §4) is a presentation and
  // content milestone sequence, so CSS and total transfer get room M6-M8 never
  // had. Fonts stay at 60KB.
  cssRaw: 40 * KB,
  cssGzip: 10 * KB,
  fontsTotal: 60 * KB,
  // M9's own line, since the M8 close. Like M6-M8 it is settled and replaced
  // when M9 closes; 60KB is spec §4's figure for fight night and the language
  // layer.
  m9JsDeltaRaw: 60 * KB,
  // §15.9, amended at Loop 7.15: 25 -> 40KB raw.
  //
  // The 25KB was §16.9's estimate of "narration, beats, identity, gym, routing",
  // made before the corner card, the commentary feed and the advice model
  // existed as code. Measured at the close of 7.15 the entry chunk is 32.89KB
  // over the M6 baseline. Route-splitting `#/fight` would have bought it back
  // and was rejected: §16.9 endorses a route-split chunk "for a screen the
  // player may not reach for a minute", and fight night is where every career
  // goes. See DESIGN.md §15.9 for the full amendment.
  //
  // This is an early-warning proxy. The checks that bind are the two below it —
  // initial transfer 120.70/150KB gzip and the narration chunk 9.83/13KB at the
  // same build — so it is set to catch a runaway rather than the next component.
  //
  // Re-baselined at Loop 8.3 for M8. M7 closed at 37.50/40KB — it PASSED — and
  // the line above measured what M7 cost. Charging M8's screen inventory against
  // a finished milestone's ceiling is precisely the mistake Loop 7.1 corrected
  // when it re-baselined M6's line ("measured against the M5 baseline it would
  // charge every future loop for work that already shipped").
  //
  // Loops 8.1 and 8.2 spent 3.10KB over the M7 close without this being visible,
  // because the toolchain could not run in the sandbox they were written in; the
  // first working build after them is the one that found it. 12KB is sized on
  // what those two plus 8.3 actually cost (4.37KB for three screens' worth of
  // routing, the title and the new-run screen), leaving comparable room for
  // §16.3's four remaining rows — life, offers/scout, ladder, settings.
  //
  // Amended at Loop 8.5: 12 -> 16KB raw.
  //
  // Measured at 8.5's close the delta is 13.83KB. Two things account for the
  // overshoot, and only one of them is this loop's feature code.
  //
  // The first is that `career/identity.ts` enters the bundle here for the FIRST
  // time. Loop 7.5 wrote it, tested it, and shipped nothing: its own header
  // recorded that "the build's entry chunk is byte-identical with and without
  // it" because no application code called it. §16.5's descriptors, the fidelity
  // tiers and the nickname pools are M7 code being paid for on M8's line — the
  // same accounting mistake Loop 7.1 named when it re-baselined M6.
  //
  // The second is that offers/scout is the largest of §16.3's four remaining
  // rows: two screens, a route parameter, and the slate derivation behind them.
  // The 12KB was a forecast ("roughly double what 8.1-8.3 spent"), made before
  // any of the four existed as code, and 8.4 spent only 2.77KB of it.
  //
  // 16KB leaves ~2.2KB for the ladder and settings, which is close to what the
  // life screen actually cost. Route-splitting was tried before amending and
  // made it WORSE (14.16KB): the shared component graph loads eagerly either
  // way, so the split bought a second request and no bytes.
  //
  // The budget that binds is still total transfer: 127.33KB gzip against 150KB
  // at this build, with the narration chunk at 9.93KB against 13KB.
  //
  // ---------------------------------------------------------------------------
  // Amended 16 -> 17KB by the post-8.6 review, and the reasoning is NOT 8.5's.
  // ---------------------------------------------------------------------------
  //
  // 8.5's amendment paid an accounting debt: M7 code arriving on M8's line. This
  // one buys five CORRECTNESS fixes for bugs already shipped, found by reviewing
  // the codebase rather than the diff, and each confirmed in a browser before it
  // was touched:
  //
  //   - `#/scout/:i` re-derived the slate and booked bouts `#/offers` had
  //     refused, including a **26th fight past `maxCareerFights`** — the cap
  //     `checkRetirement` depends on to end a run.
  //   - the same route ignored the injury gate.
  //   - a failed chunk fetch left a bare `Loading…` with ZERO controls and an
  //     unhandled rejection, on two routes this milestone put on a player's path.
  //   - a taken gym move was re-pitched on remount, at a fee already deducted.
  //   - the ladder's unranked empty state linked a RETIRED player to `#/offers`,
  //     which is illegal for them — a dead end produced by an empty state.
  //
  // The fixes cost 1.05KB and land at 16.05KB. Every available cut was measured
  // rather than asserted, and they total ~250 bytes that each remove behaviour a
  // player can see: the failure screen's extra exits (70B), a bare unstyled
  // loading line instead of a real one (30B), the ladder's retired wording (0B,
  // it is in a lazy chunk). Route-splitting `#/aftermath` fixes the JS line
  // outright (13.55KB) and is REJECTED for the third time on the same measured
  // grounds: it pulls a 3.5KB shared stylesheet into a chunk of its own for no
  // raw CSS change and **+500 bytes of gzip**, because this file sums gzip over
  // files rather than over their concatenation. Trading 2.5KB of raw JS for 500
  // bytes of gzipped CSS is a worse download, and gzip is what a player waits for.
  //
  // 17KB leaves ~0.95KB for §16.3's last row (settings) — the same room the life
  // screen actually used, and no more. If 8.8 needs more than that, the answer is
  // a cut, not a third amendment.
  //
  // ---------------------------------------------------------------------------
  // Amended 17 -> 18KB at Loop 8.7, against that sentence, and the reason it is
  // not the thing that sentence forbids.
  // ---------------------------------------------------------------------------
  //
  // The sentence above allocates the remaining headroom to 8.8 and to nothing
  // else. It was written by the post-8.6 review, which was reasoning about
  // §16.3's REMAINING ROWS — and 8.7's row (14, the career card) already
  // existed as a screen, so the forecast budgeted Loop 8.7 at ZERO. Loop 8.7 is
  // not a row; it is §8.5's artifact, and its build list is the retirement flow,
  // the rival, the highlights and the share text.
  //
  // That the ceiling has no room for it at all — rather than not enough room —
  // is measured, not argued. Stripping the loop's own feature work back to just
  // the two fixes the review handed forward (the `pagehide` flush, `deriveRival`
  // counting a draw as a win) plus the beat itself, and leaving §8.5's wear
  // ending unreachable, still lands at **17.05KB**. The cheapest version of the
  // loop that does anything at all breaches by 50 bytes.
  //
  // A CUT WAS LOOKED FOR FIRST, and the search is the part worth keeping:
  //
  //   - Route-splitting `#/chargen` was measured for the first time. The JS line
  //     drops handsomely — 17.45 -> **13.41KB** — and **CSS gzip goes 6.81 ->
  //     7.58KB**, blowing a different §15.9 ceiling outright, because Rollup
  //     hoists the shared component graph into a second eager chunk and its
  //     stylesheet with it. That is the SAME trap Loop 8.6 measured on
  //     `#/aftermath` and rejected three times, now confirmed on a second route:
  //     splitting an eager screen that shares components with the rest of the
  //     app moves raw JS out and gzipped CSS in, because this file sums gzip
  //     over files rather than over their concatenation. Two routes, one
  //     mechanism — treat it as a property of the build, not a coincidence.
  //   - The structural cut that WOULD pay, and why it is not this loop's: the
  //     life-event deck (`content/events/life.json`, 40KB of authored text) sits
  //     in the eager chunk for a screen no player reaches before their first
  //     camp week. §16.9's own criterion fits it exactly. But it has been in the
  //     bundle since Loop 4.5, which means it is IN THE M7 BASELINE — cutting it
  //     would not pay this loop's bill, it would take the M8 delta to roughly
  //     -18KB and retire this check as a meter for the rest of the milestone.
  //     A cut should be proportionate to the spend it answers. That one is an
  //     accounting change to §16.9 and belongs in a pass of its own.
  //
  // So: 18KB, and the honest statement of what it leaves. Loop 8.7 lands at
  // 17.45, so §16.3's last row (settings) has ~0.55KB rather than the ~0.95KB
  // the sentence above promised it. If 8.8 needs more, the answer is the life
  // deck — sized and named above — and NOT a fourth amendment.
  //
  // The check that binds is unmoved and has not been close all milestone: total
  // transfer 128.58/150KB gzip at this build.
  // M8's 18KB line is retired: M8 is settled (see M8_BASELINE_JS_BYTES), and
  // the comment block above is its amendment history.
  // Spec §4: 150 -> 220KB gzip for the revamp's catalogs and fight-night code.
  totalGzip: 220 * KB,
  // Spec §4: 13 -> 24KB gzip, to fit the pt-BR pools beside the English ones.
  narrationChunkGzip: 24 * KB,
  // Spec §4: zero rasters -> 200KB total, favicon excepted.
  rasterTotal: 200 * KB,
};

const RASTER_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.ico']);

/** Every file under `dir`, recursively, as absolute paths. */
function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const results = [];

/** Record one budget line. `measured` and `ceiling` are byte counts. */
function check(name, measured, ceiling, detail = '') {
  results.push({ name, measured, ceiling, ok: measured <= ceiling, detail });
}

function fmt(bytes) {
  return `${(bytes / KB).toFixed(2)}KB`;
}

function fmtSigned(bytes) {
  return `${bytes < 0 ? '-' : ''}${fmt(Math.abs(bytes))}`;
}

if (!existsSync(DIST)) {
  console.error('BUDGET CHECK FAIL: no dist/. Run `npm run build` first — §15.9 is');
  console.error('measured from a real build, never estimated from source.');
  process.exit(1);
}

const distFiles = walk(DIST);

// --- what loads on first paint ---------------------------------------------
// Route chunks (dynamic imports) are emitted alongside the entry chunk. Vite
// names the entry `index-*.js`; everything else in assets/ with a .js extension
// is a lazily-loaded route. index.html references only the entry, so parsing it
// is the honest way to tell them apart rather than matching on filenames.
const html = readFileSync(join(DIST, 'index.html'), 'utf-8');
const entryJs = distFiles.filter((f) => extname(f) === '.js' && html.includes(basename(f)));
const lazyJs = distFiles.filter((f) => extname(f) === '.js' && !html.includes(basename(f)));

// Loop 8.5: SUM the eager chunks rather than requiring exactly one.
//
// This check measures "what loads on first paint", and the one-chunk rule was a
// convenience for telling eager from lazy, never a design constraint. It broke
// on a build that was not doing anything wrong: `#/card` used to be the only
// LAZY importer of `FighterIdentity`, so that graph sat in the entry; the offers
// and scout screens import it eagerly, which made it shared and let Rollup hoist
// it into a second chunk that index.html loads alongside the first.
//
// Both are fetched before anything renders, so the honest measurement is their
// total. Forcing them back into one chunk was tried and rejected: the only
// `manualChunks` rule that did it also dragged the deliberately deferred route
// chunks back in (§16.9), trading a 0.9KB split for a 60KB regression.
//
// The count is still reported, because a sudden jump in eager chunks is worth
// seeing even though it is not by itself a failure.
if (entryJs.length === 0) {
  console.error('BUDGET CHECK FAIL: no entry chunk referenced by index.html');
  process.exit(1);
}

const entryBytes = entryJs.reduce((sum, f) => sum + statSync(f).size, 0);
const entryNote = entryJs.length > 1
  ? ` (${entryJs.length} eager chunks: ${entryJs.map((f) => basename(f)).join(', ')})`
  : '';
const lazyNote = lazyJs.length
  ? `; ${lazyJs.length} lazy route chunk(s) excluded: ${lazyJs.map((f) => basename(f)).join(', ')}`
  : '';

// Settled history: what the §15 revamp cost, reported so a regression is visible
// but not enforced as a live ceiling on work that came after it.
console.log(
  `M6 revamp cost (settled): ${fmt(M6_BASELINE_JS_BYTES - M5_BASELINE_JS_BYTES)} raw` +
    ` — M5 ${fmt(M5_BASELINE_JS_BYTES)} -> M6 ${fmt(M6_BASELINE_JS_BYTES)}\n`,
);

// Settled history, on the same footing as M6's line above: what M7 cost,
// reported so a regression stays visible without charging M8's work to a
// finished milestone's ceiling.
console.log(
  `M7 cost (settled): ${fmt(M7_BASELINE_JS_BYTES - M6_BASELINE_JS_BYTES)} raw` +
    ` — M6 ${fmt(M6_BASELINE_JS_BYTES)} -> M7 ${fmt(M7_BASELINE_JS_BYTES)}\n`,
);

// Settled history, on the same footing: what M8 cost. Negative because Loop
// 8.8 moved the life deck out of the eager chunk.
console.log(
  `M8 cost (settled): ${fmtSigned(M8_BASELINE_JS_BYTES - M7_BASELINE_JS_BYTES)} raw` +
    ` — M7 ${fmt(M7_BASELINE_JS_BYTES)} -> M8 ${fmt(M8_BASELINE_JS_BYTES)}\n`,
);

check(
  'M9 JS delta since M8 (raw)',
  entryBytes - M8_BASELINE_JS_BYTES,
  BUDGETS.m9JsDeltaRaw,
  `entry ${fmt(entryBytes)}${entryNote} - M8 baseline ${fmt(M8_BASELINE_JS_BYTES)}${lazyNote}`,
);

// §16.9's narration chunk.
//
// Loop 7.10 built the loader (src/content/narration.ts) and the pools, but the
// chunk does not appear in a build until something the entry reaches actually
// imports the loader — Vite drops an unreferenced dynamic import entirely. That
// consumer arrived in Loop 7.14: FightScreen loads the pools for §16.7's corner
// prompt, so this check is live from that commit on and absence is now a
// failure rather than a note.
//
// The chunks are identified from the SOURCE file names rather than by matching
// "narration" in the emitted basename, which is what Loop 7.10 reached for and
// which never matches: content/narration.ts globs the pool files, so Vite names
// each chunk after the JSON it came from — `action-*.js`, `frame-*.js`, and so
// on. Reading the directory keeps the check correct when a later loop adds a
// pool, which a hand-written list would not.
const poolNames = readdirSync(join(ROOT, 'src', 'content', 'narration', 'pt-BR'))
  .filter((f) => extname(f) === '.json')
  .map((f) => basename(f, '.json'));
const narrationChunks = lazyJs.filter((f) =>
  poolNames.some((name) => basename(f).startsWith(`${name}-`)),
);
if (narrationChunks.length === 0) {
  console.error(
    `BUDGET CHECK FAIL: no narration chunk in dist/. Expected one per pool: ${poolNames.join(', ')}.`,
  );
  console.error('§16.6/§16.9 require the pools to load lazily, not from the entry bundle.');
  process.exit(1);
}
if (narrationChunks.length > 0) {
  const narrationGzip = narrationChunks.reduce(
    (sum, f) => sum + gzipSync(readFileSync(f), { level: 9 }).length,
    0,
  );
  check(
    'Narration chunk (gzip)',
    narrationGzip,
    BUDGETS.narrationChunkGzip,
    narrationChunks.map((f) => basename(f)).join(', '),
  );
}

// --- CSS -------------------------------------------------------------------
// Every stylesheet a PLAYER can download: the entry chunk plus any lazily-loaded
// route on a player's path — reaching a lazily-styled screen still costs them.
//
// Corrected at Loop 7.17. The rule used to be "every stylesheet the build
// emits", which was the same rule while the only lazy routes were the two
// developer surfaces (§10's balance lab and Loop 6.2's component gallery).
// 7.17 route-split `#/card`, so the two kinds of lazy chunk now have to be told
// apart — and when they are, the developer ones stop counting, exactly as they
// already do for §15.9's node ceiling, which driver.mjs marks "[dev surface,
// outside the ceiling]". A gallery that renders every component twice to be
// compared is not part of the design system a player downloads.
//
// This is not a relaxation: §15.9's ceiling is unchanged at 28KB raw / 7KB
// gzip. It is the same exclusion applied to both budgets instead of one.
const DEV_ONLY_CHUNKS = [/^LabScreen-/, /^KitScreen-/];
const isDevOnly = (f) => DEV_ONLY_CHUNKS.some((pattern) => pattern.test(basename(f)));
const cssFiles = distFiles.filter((f) => extname(f) === '.css' && !isDevOnly(f));
const cssRaw = cssFiles.reduce((sum, f) => sum + statSync(f).size, 0);
const cssGzip = cssFiles.reduce((sum, f) => sum + gzipSync(readFileSync(f), { level: 9 }).length, 0);
const devCss = distFiles.filter((f) => extname(f) === '.css' && isDevOnly(f));
check(
  'CSS (raw)',
  cssRaw,
  BUDGETS.cssRaw,
  cssFiles.map((f) => basename(f)).join(', ') +
    (devCss.length ? `; ${devCss.length} dev-surface stylesheet(s) excluded` : ''),
);
check('CSS (gzip)', cssGzip, BUDGETS.cssGzip);

// --- fonts -----------------------------------------------------------------
const fontFiles = distFiles.filter((f) => extname(f) === '.woff2');
const fontsTotal = fontFiles.reduce((sum, f) => sum + statSync(f).size, 0);
check(
  'Fonts (total woff2)',
  fontsTotal,
  BUDGETS.fontsTotal,
  `${fontFiles.length} files: ${fontFiles.map((f) => basename(f)).join(', ')}`,
);

// --- total transfer --------------------------------------------------------
// Everything a first-time visitor pulls down to reach the career screen: the
// document, the entry chunk, every stylesheet, every font, and the favicon.
// woff2 is already Brotli-compressed internally, so gzipping it again is a
// rounding error upward — counted at its real on-the-wire size instead.
function transferSize(file) {
  const bytes = readFileSync(file);
  if (extname(file) === '.woff2') return bytes.length;
  return gzipSync(bytes, { level: 9 }).length;
}
const transferFiles = distFiles.filter((f) => !lazyJs.includes(f));
const totalGzip = transferFiles.reduce((sum, f) => sum + transferSize(f), 0);
check(
  'Total transfer (gzip)',
  totalGzip,
  BUDGETS.totalGzip,
  `${transferFiles.length} files` + (lazyJs.length ? `, ${lazyJs.length} lazy chunk(s) excluded` : ''),
);

// --- raster assets ---------------------------------------------------------
// Spec §4: a 200KB total for raster images in the shipped build, favicon
// excepted (it was "zero" through M8). Measured on dist/ only. It deliberately
// does not cover .claude/skills/run-cage/shots/ — those are the driver's
// screenshot record, a verification artifact that never reaches a bundle.
const rasters = distFiles
  .filter((f) => RASTER_EXTENSIONS.has(extname(f).toLowerCase()))
  .filter((f) => !/^favicon\./i.test(basename(f)));
const rasterBytes = rasters.reduce((sum, f) => sum + statSync(f).size, 0);
check(
  'Raster assets (favicon excepted)',
  rasterBytes,
  BUDGETS.rasterTotal,
  rasters.length ? rasters.map((f) => relative(ROOT, f)).join(', ') : 'none',
);

// --- report ----------------------------------------------------------------
console.log('§15.9 budgets, measured from dist/:\n');
const nameWidth = Math.max(...results.map((r) => r.name.length));
let failed = 0;
for (const r of results) {
  const measured = fmtSigned(r.measured);
  const ceiling = fmt(r.ceiling);
  const status = r.ok ? 'PASS' : 'FAIL';
  if (!r.ok) failed++;
  console.log(
    `  ${status}  ${r.name.padEnd(nameWidth)}  ${measured.padStart(9)} / ${ceiling.padEnd(9)}` +
      (r.detail ? `  ${r.detail}` : ''),
  );
}

console.log('');
if (failed > 0) {
  console.error(`BUDGET CHECK FAIL: ${failed} of ${results.length} §15.9 budgets exceeded.`);
  console.error('DESIGN.md §15.9 is enforced in CI by design — cut bytes, or amend the');
  console.error('table in DESIGN.md and the constant here in the same commit.');
  process.exit(1);
}
console.log(`BUDGET CHECK PASS: all ${results.length} §15.9 budgets met.`);
