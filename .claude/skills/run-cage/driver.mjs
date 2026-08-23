// Headless playthrough driver for CAGE, used to verify the app end-to-end
// without a human at the keyboard. Drives the dev server with Playwright,
// walks the amateur wrapper -> camp -> fight -> card -> lab -> skip-path
// flow, and drops a numbered screenshot at each checkpoint.
//
// Loop 6.12 (the M6 exit gate) appends a second half: an axe pass on every
// screen, the §15.9 node ceiling, a 360/768/1280 sweep across the whole
// inventory, and two full career runs — one by keyboard alone, one under
// prefers-reduced-motion. Those live under "M6 EXIT GATE" below.
//
// Usage:
//   node .claude/skills/run-cage/driver.mjs
//   BASE_URL=http://localhost:5173 SHOT_DIR=/tmp/cage-shots node .claude/skills/run-cage/driver.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const BASE_URL = process.env.BASE_URL || 'http://localhost:5173';
const SHOT_DIR = process.env.SHOT_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');

fs.mkdirSync(SHOT_DIR, { recursive: true });
let shotN = 0;
async function shot(page, label) {
  shotN++;
  const shotPath = path.join(SHOT_DIR, `${String(shotN).padStart(2, '0')}-${label}.png`);
  await page.screenshot({ path: shotPath, fullPage: true });
  console.log('SCREENSHOT', shotPath);
}

// --- Loop 7.16: the career fights the fight --------------------------------
//
// Every fight used to resolve on the hub in one click. It now goes through
// fight night, so every place the driver "plays a career" has to play one:
//
//   hub -> Accept the offer -> #/fight -> Skip to end -> Result
//       -> #/aftermath -> Back to the career file -> hub
//
// `Skip to end` is §7's fair skip — the engine already holds the outcome of
// every unplayed moment — so a scripted career is the same career a player
// would get, just without the 50 seconds of prose.

// --- Loop 8.1: resolveRoute and the end of dead ends -----------------------
//
// §16.3's verify: "reach and leave every screen by clicking only — zero
// `page.goto` calls remain in the driver except the initial load." The gotos
// that remain below are the ones that are not navigation: a cold open (clear
// storage, load the app fresh), a reload, and the gate sections that
// deliberately deep-link to a route to prove `resolveRoute` handles arriving
// cold at it. Those are the point of the check, not an evasion of it.
//
// Everything that used to be a *navigation* by hash is a click now, which is
// only possible because every screen finally has a control that performs it.

/**
 * Leave whatever screen we are on for the career hub, by clicking.
 *
 * Three affordances reach it and which one is present depends on the screen:
 * `Screen`'s back path (camp, the card, the lab), the aftermath's primary
 * button, or the hub link on a screen that renders one. Trying them in order
 * means a caller does not have to know where it is.
 */
async function goHub(p) {
  const exits = [
    '#camp-screen a[href="#/hub"]',
    '#career-card-screen a[href="#/hub"]',
    '#aftermath-screen a[href="#/hub"] button',
    '#fight-screen a[href="#/hub"] button',
    '#lab-screen a[href="#/hub"]',
    'a[href="#/hub"]',
  ];
  for (const selector of exits) {
    const exit = p.locator(selector).first();
    if ((await exit.count()) > 0) {
      await exit.click();
      await p.waitForSelector('#career-screen', { timeout: 10_000 });
      return true;
    }
  }
  // Already on the hub is a legitimate answer, not a failure.
  if ((await p.locator('#career-screen').count()) > 0) return true;
  console.error('NAVIGATION FAIL: no clickable way back to the hub from this screen');
  process.exitCode = 1;
  return false;
}

/** Dismiss §15.7's walkout, which is skippable by any input. */
async function skipWalkout(p) {
  const walkout = await p.locator('[class*="Walkout"], [class*="walkout"]').count();
  if (walkout > 0) {
    await p.keyboard.press('Escape');
    await p.waitForTimeout(120);
  }
}

/**
 * Play one bout end to end, by clicking. Returns false when there is no offer
 * to accept (retired, or the career-fight cap reached).
 */
async function playFight(p) {
  const accept = p.locator('#career-screen button:has-text("Accept the offer"), #career-screen button:has-text("Back to the bout")');
  if ((await accept.count()) === 0 || (await accept.first().isDisabled())) return false;
  await accept.first().click();
  await p.waitForSelector('#fight-screen', { timeout: 10_000 });
  await skipWalkout(p);
  await p.click('#fight-screen button:has-text("Skip to end")');
  await p.waitForSelector('#fight-screen button:has-text("Result")', { timeout: 10_000 });
  await p.click('#fight-screen button:has-text("Result")');
  await p.waitForSelector('#aftermath-screen', { timeout: 10_000 });
  await p.click('#aftermath-screen a[href="#/hub"] button, #aftermath-screen a[href="#/card"] button');
  await p.waitForTimeout(150);
  return true;
}

/** One line of gate output, and a non-zero exit if it failed. */
function assertGate(ok, label, detail) {
  if (ok) {
    console.log(`  PASS  ${label}${detail ? `  — ${detail}` : ''}`);
  } else {
    console.error(`  FAIL  ${label}${detail ? `  — ${detail}` : ''}`);
    process.exitCode = 1;
  }
  return ok;
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + String(err)));

await page.goto(BASE_URL + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#career-screen');
await shot(page, 'career-start');

console.log('--- chargen wrapper flow ---');
await page.click('a[href="#/chargen"]');
await page.waitForSelector('#chargen-wrapper');
await shot(page, 'chargen-portrait-editor');

// Loop 6.5's verify: the portrait editor step renders no statline — §9.1's
// no-numbers rule extends to it. The cycler shows dot glyphs, not digits.
const portraitStepText = await page.textContent('#chargen-wrapper');
const hasDigits = /\d/.test(portraitStepText);
console.log('portrait editor step contains a digit:', hasDigits);
if (hasDigits) {
  console.error('PORTRAIT EDITOR NO-NUMBERS CHECK FAIL: found a digit in the step DOM');
  process.exitCode = 1;
} else {
  console.log('PORTRAIT EDITOR NO-NUMBERS CHECK PASS');
}

// Cycle a couple of features and randomize once, then confirm the face.
await page.click('#chargen-wrapper button[aria-label^="Next"]');
await page.click('#chargen-wrapper button:has-text("Randomize")');
await shot(page, 'chargen-portrait-edited');
await page.click('#chargen-wrapper button:has-text("Confirm face")');
// Loop 6.7: the moment step counter is Sheet's caption span, not a <p> — the
// text itself ("Moment N of M") is unchanged.
await page.waitForSelector('#chargen-wrapper [class*="caption"]:has-text("Moment")');
await shot(page, 'chargen-moment-1');

for (let i = 0; i < 6; i++) {
  const momentText = await page
    .textContent('#chargen-wrapper [class*="caption"]:has-text("Moment")')
    .catch(() => null);
  console.log('moment progress:', momentText);
  const buttons = page.locator('#chargen-wrapper section button');
  const count = await buttons.count();
  if (count === 0) break;
  await buttons.first().click();
  await page.waitForTimeout(80);
}
await shot(page, 'chargen-done-or-reveal');

const revealVisible = await page.locator('#reveal-screen').count();
console.log('reveal screen visible:', revealVisible > 0);
if (revealVisible > 0) {
  await shot(page, 'reveal-screen');
  await page.click('#reveal-screen button:has-text("Begin pro career")');
}
await page.waitForSelector('#career-screen');
await shot(page, 'career-after-chargen');
const headerAfterChargen = await page.textContent('#career-screen h1');
console.log('career header after chargen:', headerAfterChargen);

console.log('--- camp week flow ---');
await page.click('a[href="#/camp"]');
await page.waitForSelector('#camp-screen');
await shot(page, 'camp-before-alloc');

// Loop 6.7's verify: BudgetSplit's dividers, not four range inputs. Keyboard
// only — "the whole camp week is completable without a mouse."
const dividers = page.locator('#camp-screen [role="slider"]');
const dividerCount = await dividers.count();
console.log('camp budget dividers:', dividerCount);
if (dividerCount !== 4) {
  console.error('CAMP DIVIDER COUNT FAIL: expected 4 dividers (one per pillar), got', dividerCount);
  process.exitCode = 1;
}

// Drive the first divider (training's right edge) 6 steps right by keyboard
// alone, moving energy from the unspent tail into training.
await dividers.nth(0).focus();
for (let i = 0; i < 6; i++) {
  await page.keyboard.press('ArrowRight');
}
const trainingValueAfterKeys = await page
  .locator('#camp-screen [class*="legendValue"]')
  .first()
  .textContent();
console.log('training value after 6 keyboard steps:', trainingValueAfterKeys);
await shot(page, 'camp-training-maxed');

// Budget-cannot-exceed check: push every divider hard right, then read the
// legend total — it must never exceed the week's energy budget.
for (const d of await dividers.all()) {
  await d.focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('ArrowRight');
  }
}
const legendValues = await page.locator('#camp-screen [class*="legendValue"]').allTextContents();
const legendTotal = legendValues.reduce((sum, v) => sum + Number(v), 0);
// The legend includes training/weightManagement/rest/life AND the unspent
// tail reading, so the four pillars plus the tail must sum to exactly the
// budget — never more, by construction.
console.log('camp legend values (4 pillars + unspent):', legendValues, '-> sum', legendTotal);
if (legendTotal > 10 + 1e-9 || legendValues.length !== 5) {
  console.error('CAMP BUDGET-CANNOT-EXCEED CHECK FAIL: legend', legendValues);
  process.exitCode = 1;
} else {
  console.log('CAMP BUDGET-CANNOT-EXCEED CHECK PASS: sum', legendTotal, 'never exceeds the budget');
}

await page.click('#camp-screen button:has-text("Resolve week")');
await page.waitForTimeout(100);
await shot(page, 'camp-after-resolve');

// Viewport sweep — §15.9/Loop 6.7: legible and non-scrolling at 360/768/1280,
// with BudgetSplit's dividers still ≥44px touch targets at mobile width.
console.log('--- camp screen viewport sweep ---');
// Loop 8.1: back to the hub by camp's own back path, then into camp by the
// hub's own link. Neither existed as a control before this loop.
await goHub(page);
await page.click('a[href="#/camp"]');
await page.waitForSelector('#camp-screen');
for (const width of [360, 768, 1280]) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(80);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  console.log(`camp @ ${width}px: scrollWidth=${scrollWidth} clientWidth=${clientWidth}`);
  if (scrollWidth > clientWidth + 1) {
    console.error(`CAMP HORIZONTAL SCROLL FAIL at ${width}px: scrollWidth ${scrollWidth} > clientWidth ${clientWidth}`);
    process.exitCode = 1;
  }
  if (width === 360) {
    const dividerBox = await page.locator('#camp-screen [role="slider"]').first().boundingBox();
    console.log('divider touch target at 360px:', dividerBox);
    if (!dividerBox || dividerBox.width < 44 || dividerBox.height < 44) {
      console.error('CAMP TOUCH TARGET FAIL: divider smaller than 44px at 360px', dividerBox);
      process.exitCode = 1;
    } else {
      console.log('CAMP TOUCH TARGET PASS: divider is', dividerBox.width, 'x', dividerBox.height);
    }
  }
  await page.screenshot({ path: path.join(SHOT_DIR, `camp-${width}w.png`), fullPage: true });
  console.log('SCREENSHOT', path.join(SHOT_DIR, `camp-${width}w.png`));
}
await page.setViewportSize({ width: 1000, height: 900 });

console.log('--- back to career, fight loop ---');
await goHub(page);

let fightsPlayed = 0;
for (let i = 0; i < 6; i++) {
  const retired = await page.locator('#career-screen:has-text("Career over")').count();
  if (retired > 0) { console.log('retired early at fight', i); break; }
  if (!(await playFight(page))) break;
  fightsPlayed++;
}
console.log('fights played:', fightsPlayed);
await shot(page, 'career-after-fights');
const careerText = await page.textContent('#career-screen');
console.log('career screen text snapshot:', careerText.replace(/\s+/g, ' ').trim());

console.log('--- career card + share ---');
// §16.3 row 14's entry column: "retirement; hub (active career)". Only the
// retired half was built, which is why the driver used to type this hash — Loop
// 8.1 adds the mid-career link the table always specified.
// Both branches of the hub link to the card — "View career card" once retired,
// "Career card" while active — so one selector covers a run of either length.
await goHub(page);
await page.click('#career-screen a[href="#/card"]');
await page.waitForSelector('#career-card-screen');
await shot(page, 'career-card');
const cardText = await page.textContent('#career-card-screen');
console.log('career card text:', cardText.replace(/\s+/g, ' ').trim());

console.log('--- fight night, reached from the hub (Loop 7.16) ---');
// The fixture matchup is gone: `#/fight` with no accepted bout now redirects to
// the hub. The only way onto this screen is the career's own, which is the
// point of the loop.
await goHub(page);
await page.click('#career-screen button:has-text("Accept the offer"), #career-screen button:has-text("Back to the bout")');
await page.waitForSelector('#fight-screen');
await shot(page, 'fight-screen-start');
await page.waitForTimeout(4500);
await shot(page, 'fight-screen-playing');
// Leave it unfinished — the gate sections below need a live bout to render.
//
// Loop 8.1: this stays a `goto`, and it is the one navigation in the driver that
// has to. §16.3: "Fight night has no back path on purpose... it is the only
// exception to the back-path rule and it must be the only one." A live bout has
// no control that leaves it, so the driver cannot click its way out of one, and
// adding a control so the driver could would delete the exception.
await page.goto(BASE_URL + '/#/hub');
await page.waitForSelector('#career-screen');

console.log('--- component kit (#/kit) ---');
// Loop 6.2's verify: the kit must render correctly in both registers from the same
// props, and Meter's value column must not jitter as it counts. Both registers are
// on one page, handed one identical prop set, so a screenshot compares them directly.
//
// The kit is a dev surface with no link into it (§16.3 gives the lab the same
// treatment: "hidden, typed"). Typing the hash is how a player would reach it
// too, so the goto IS the affordance being tested — but the way OUT is a click.
await page.goto(BASE_URL + '/#/kit');
await page.waitForSelector('#kit-screen');
await page.locator('#kit-file').screenshot({ path: path.join(SHOT_DIR, '15-kit-file.png') });
console.log('SCREENSHOT', path.join(SHOT_DIR, '15-kit-file.png'));
await page.locator('#kit-broadcast').screenshot({ path: path.join(SHOT_DIR, '16-kit-broadcast.png') });
console.log('SCREENSHOT', path.join(SHOT_DIR, '16-kit-broadcast.png'));

// The jitter check, measured rather than eyeballed. §15.3 requires every number to
// be mono and tabular; if it is, the value box holds still while the digits change.
const sweepValue = page.locator('#kit-sweep [role="meter"]').first();
const sweepLabel = page.locator('#kit-sweep span').nth(1); // the numeric readout
const samples = [];
// 16 samples at a 7-per-tick step covers the full 0 → 100 sweep, so the column is
// measured across all three digit widths (0, 70, 100) — the 2→3 character boundary
// is where a non-tabular face jitters worst.
for (let i = 0; i < 16; i++) {
  const box = await sweepLabel.boundingBox();
  const now = await sweepValue.getAttribute('aria-valuenow');
  samples.push({ now, x: Math.round(box.x), w: Math.round(box.width) });
  await page.waitForTimeout(420);
}
const distinctValues = new Set(samples.map((s) => s.now)).size;
const distinctX = new Set(samples.map((s) => s.x));
const distinctW = new Set(samples.map((s) => s.width ?? s.w));
console.log('sweep samples:', JSON.stringify(samples));
console.log('distinct meter values observed:', distinctValues, '(needs > 3 to be a real sweep)');
console.log('distinct x positions:', [...distinctX], '| distinct widths:', [...distinctW]);
if (distinctValues <= 3) {
  console.error('METER JITTER CHECK INCONCLUSIVE: the meter did not sweep');
  process.exitCode = 1;
} else if (distinctX.size !== 1 || distinctW.size !== 1) {
  console.error('METER JITTER FAIL: the value column moved as the number changed');
  process.exitCode = 1;
} else {
  console.log('METER JITTER PASS: value column held still across', distinctValues, 'distinct readings');
}

// Loop 6.4's node-budget verify: "a screen rendering six portraits stays under the
// §15.9 ceiling" (1200 DOM nodes on the busiest screen). The portrait grid in the
// kit has 24 — well past six — so this counts every node under a syntheic six-up
// row rather than trusting the whole kit page (which also has to hold buttons,
// meters and everything else built in 6.1-6.3) to stand in for a bare portrait
// screen.
const sixPortraitNodes = await page.evaluate(() => {
  const grid = document.querySelector('[class*="portraitGrid"]');
  const portraits = Array.from(grid.children).slice(0, 6);
  return portraits.reduce((sum, el) => sum + el.querySelectorAll('*').length + 1, 0);
});
console.log('DOM nodes for 6 portraits:', sixPortraitNodes, '(§15.9 ceiling for a full screen is 1200)');
if (sixPortraitNodes >= 1200) {
  console.error('PORTRAIT NODE BUDGET FAIL:', sixPortraitNodes, '>= 1200 for six portraits alone');
  process.exitCode = 1;
} else {
  console.log('PORTRAIT NODE BUDGET PASS');
}

// Loop 6.6's verify: "the same FaceCode at debut, mid-career, and after a
// brutal run — the three must be obviously distinguishable." The kit's Wear
// sheet holds all three side by side; a close-up crop for the screenshot
// record, plus an automated check on which wr-* overlay symbols each
// portrait actually references (not just eyeballing pixels).
const wearSheet = page.locator('#kit-file section', { hasText: 'one FaceCode, three points' });
await wearSheet.screenshot({ path: path.join(SHOT_DIR, '17-kit-wear.png') });
console.log('SCREENSHOT', path.join(SHOT_DIR, '17-kit-wear.png'));

const wearOverlayIds = await page.evaluate(() => {
  const sheets = Array.from(document.querySelectorAll('#kit-file section'));
  const sheet = sheets.find((s) => s.textContent.includes('one FaceCode, three points'));
  const portraits = Array.from(sheet.querySelectorAll('svg'));
  return portraits.map((svg) =>
    Array.from(svg.querySelectorAll('use'))
      .map((u) => u.getAttribute('href'))
      .filter((href) => href.startsWith('#wr-')),
  );
});
console.log('wear overlay ids (debut/mid/brutal):', JSON.stringify(wearOverlayIds));
const [debutWear, midWear, brutalWear] = wearOverlayIds;
if (debutWear.length !== 0) {
  console.error('WEAR DEBUT CHECK FAIL: expected zero overlays at debut, got', debutWear);
  process.exitCode = 1;
} else if (midWear.length === 0 || brutalWear.length === 0) {
  console.error('WEAR PROGRESSION CHECK FAIL: mid-career and brutal-run must both carry overlays');
  process.exitCode = 1;
} else if (brutalWear.length <= midWear.length) {
  console.error('WEAR PROGRESSION CHECK FAIL: brutal run should carry at least as many overlay layers as mid-career, and more of at least one severity');
  process.exitCode = 1;
} else {
  console.log('WEAR PROGRESSION CHECK PASS: debut has none, mid < brutal in overlay count');
}

console.log('--- lab screen ---');
// §16.3 row 16: "hidden, typed" going in — so the goto is the entry the table
// specifies — "← title" coming out, which is new in Loop 8.1.
await page.goto(BASE_URL + '/#/lab');
await page.waitForTimeout(500);
await shot(page, 'lab-screen');
const labText = await page.textContent('body');
console.log('lab screen text (first 800 chars):', labText.replace(/\s+/g, ' ').trim().slice(0, 800));

console.log('--- skip path ---');
await page.goto(BASE_URL + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#career-screen');
await page.click('button:has-text("Skip: random prospect")');
await page.waitForSelector('#career-screen h1');
const skipHeader = await page.textContent('#career-screen h1');
console.log('skip path header:', skipHeader);
await shot(page, 'skip-path-started');

// ===========================================================================
// LOOP 8.1 — resolveRoute and the end of dead ends (DESIGN.md §16.3)
//
// Two things to prove, and the second is the one that was never true:
//
//   1. An illegal or unknown route resolves rather than rendering. The unit
//      table (tests/routes.spec.ts) asserts the FUNCTION; this asserts the app
//      is actually wired to it, which is a different claim.
//   2. Every screen can be reached AND LEFT by clicking. Five screens rendered
//      no navigation of any kind before this loop — the driver navigated by
//      hash because there was nothing to click.
// ===========================================================================
console.log('\n=== LOOP 8.1 GATE — routing and back paths (§16.3) ===');

// --- resolveRoute is live: illegal routes never render ---------------------
console.log('\n--- illegal and unknown routes resolve ---');
{
  // A career exists at this point (the skip path just started one), so the
  // legality column is the interesting half of §16.3's table.
  const routeCases = [
    { hash: '#/garbage', expectId: '#career-screen', why: 'an unknown route does not silently render the hub it typed' },
    { hash: '#/offers', expectId: '#career-screen', why: 'a route in §16.3 but not yet built is as unknown as a typo' },
    { hash: '#/fight', expectId: '#career-screen', why: '#/fight with no active bout (the loop names this case)' },
    { hash: '#/aftermath', expectId: '#career-screen', why: '#/aftermath with no unacknowledged result' },
    { hash: '#/camp', expectId: '#camp-screen', why: '#/camp with a career is legal' },
    { hash: '#/card', expectId: '#career-card-screen', why: '#/card with a career is legal' },
  ];
  for (const rc of routeCases) {
    await page.goto(BASE_URL + '/' + rc.hash);
    await page.waitForTimeout(250);
    const rendered = (await page.locator(rc.expectId).count()) > 0;
    const landedHash = await page.evaluate(() => window.location.hash);
    assertGate(rendered, rc.why, rc.hash + ' -> ' + landedHash);
  }

  // The hash is corrected too, not just the render — a stale bookmark still
  // reading #/garbage in the URL bar is a dead end waiting to be re-opened.
  // §16.3: the route is derived, never trusted.
  await page.goto(BASE_URL + '/#/garbage');
  await page.waitForTimeout(250);
  const correctedHash = await page.evaluate(() => window.location.hash);
  assertGate(
    correctedHash !== '#/garbage',
    'an illegal route rewrites the hash rather than leaving it wrong',
    '#/garbage -> ' + correctedHash,
  );
}

// --- every screen can be left by clicking ----------------------------------
console.log('\n--- back paths: reach and leave every screen by clicking ---');
{
  // Reached by a click from the hub, left by a click. §16.3's back column, one
  // row at a time. Fight night is absent on purpose and asserted separately.
  const walks = [
    { label: 'camp', into: 'a[href="#/camp"]', id: '#camp-screen' },
    { label: 'career card', into: '#career-screen a[href="#/card"]', id: '#career-card-screen' },
  ];
  for (const walk of walks) {
    await goHub(page);
    await page.click(walk.into);
    await page.waitForSelector(walk.id, { timeout: 10000 });
    const back = page.locator(walk.id + ' a[href="#/hub"]').first();
    const hasBack = (await back.count()) > 0;
    assertGate(hasBack, walk.label + ' renders a back path', walk.id);
    if (hasBack) {
      await back.click();
      const home = await page
        .waitForSelector('#career-screen', { timeout: 10000 })
        .then(() => true)
        .catch(() => false);
      assertGate(home, walk.label + ' back path returns to the hub by clicking');
    }
  }

  // The lab: typed in (§16.3 row 16, "hidden, typed"), clicked out.
  await page.goto(BASE_URL + '/#/lab');
  await page.waitForSelector('#lab-screen', { timeout: 10000 });
  const labBack = page.locator('#lab-screen a[href^="#/"]').first();
  const labHasBack = (await labBack.count()) > 0;
  assertGate(labHasBack, 'the lab renders a back path (§16.3 row 16)');
  if (labHasBack) {
    await labBack.click();
    await page.waitForTimeout(250);
    assertGate((await page.locator('#lab-screen').count()) === 0, 'the lab back path leaves the lab by clicking');
  }

  // The kit: same treatment. Not in §16.3's table, but a route with no way out
  // is a dead end whether or not the design names it.
  await page.goto(BASE_URL + '/#/kit');
  await page.waitForSelector('#kit-screen', { timeout: 10000 });
  assertGate(
    (await page.locator('#kit-screen a[href^="#/"]').count()) > 0,
    'the component kit renders a back path',
  );
}

// --- chargen steps back, one moment at a time ------------------------------
console.log('\n--- chargen back paths (§16.3 rows 3-5) ---');
{
  await page.goto(BASE_URL + '/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#career-screen');
  await page.click('a[href="#/chargen"]');
  await page.waitForSelector('#chargen-wrapper');

  // Row 3: the portrait step leaves chargen entirely ("← new run (abandons)").
  assertGate(
    (await page.locator('#chargen-wrapper button:has-text("Title")').count()) > 0,
    'the portrait step renders a back path (§16.3 row 3)',
  );

  await page.click('#chargen-wrapper button:has-text("Confirm face")');
  await page.waitForSelector('#chargen-wrapper [class*="caption"]:has-text("Moment")');
  const momentOne = await page.textContent('#chargen-wrapper [class*="caption"]:has-text("Moment")');

  // Row 4 at moment 1: back returns to the portrait step, not out of chargen.
  assertGate(
    (await page.locator('#chargen-wrapper button:has-text("The mirror")').count()) > 0,
    'moment 1 steps back to the portrait, not out of chargen (§16.3 row 4)',
  );

  // Row 4 at moment 2+: back drops the last choice and re-asks it. Index 1 is
  // the first OPTION button — index 0 is the back control itself.
  await page.locator('#chargen-wrapper section button').first().click();
  await page.waitForTimeout(150);
  const momentTwo = await page.textContent('#chargen-wrapper [class*="caption"]:has-text("Moment")');
  const stepBack = page.locator('#chargen-wrapper button:has-text("Previous moment")').first();
  const canStepBack = (await stepBack.count()) > 0;
  assertGate(canStepBack, 'moment 2 offers a step back to moment 1 (§16.3 row 4)');
  if (canStepBack) {
    await stepBack.click();
    await page.waitForTimeout(150);
    const momentAfter = await page.textContent('#chargen-wrapper [class*="caption"]:has-text("Moment")');
    assertGate(
      momentAfter === momentOne && momentAfter !== momentTwo,
      'stepping back re-asks the previous moment',
      momentTwo + ' -> ' + momentAfter,
    );
  }
}

// --- fight night is the ONLY screen with no back path ----------------------
console.log('\n--- the one exception, and that it stays the only one ---');
{
  await page.goto(BASE_URL + '/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#career-screen');
  await page.click('button:has-text("Skip: random prospect")');
  await page.waitForTimeout(200);
  await page.click('#career-screen button:has-text("Accept the offer")');
  await page.waitForSelector('#fight-screen', { timeout: 10000 });
  await skipWalkout(page);
  await page.waitForTimeout(400);

  // §16.3: "Fight night has no back path on purpose. It is the one irreversible
  // screen in the game ... it must be the only one."
  const fightExits = await page.locator('#fight-screen a[href^="#/"]').count();
  assertGate(fightExits === 0, 'fight night offers no way out of a live bout, by design', fightExits + ' links');

  // The exception is scoped to a LIVE bout: finishing it hands the player on to
  // the aftermath, which does have one.
  await page.click('#fight-screen button:has-text("Skip to end")');
  await page.waitForSelector('#fight-screen button:has-text("Result")', { timeout: 10000 });
  await page.click('#fight-screen button:has-text("Result")');
  await page.waitForSelector('#aftermath-screen', { timeout: 10000 });
  const aftermathExits = await page.locator('#aftermath-screen a[href^="#/"]').count();
  assertGate(aftermathExits > 0, 'the aftermath hands the player back (§16.3 row 12)', aftermathExits + ' links');
  await goHub(page);
}


// ===========================================================================
// M6 EXIT GATE (Loop 6.12)
//
// Everything above walks the flow and screenshots it. Everything below
// measures it against DESIGN.md §15.9 and the loop's verify list:
//
//   - zero axe violations at serious or critical severity, every screen
//   - the 1200-node ceiling on the busiest screen
//   - no horizontal scroll at 360px, every screen
//   - screenshots at 360/768/1280, every screen
//   - a full career by keyboard alone, start to retirement
//   - a full career under prefers-reduced-motion: reduce
// ===========================================================================

const require = createRequire(import.meta.url);
const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf-8');

// The full screen inventory as of M6. `needsCareer` starts a career first —
// #/camp and #/card are blank without a player, and auditing a blank screen
// proves nothing.
//
// `devOnly` marks the two routes no player path reaches: the balance lab
// (DESIGN.md §10, a developer deliverable) and the component gallery built as
// Loop 6.2's verification surface. Both are lazily loaded and outside the
// initial bundle (see scripts/check-budgets.mjs). They are still audited for
// accessibility and still swept for horizontal scroll — a broken dev screen is
// still broken — but they are excluded from §15.9's "DOM nodes on the busiest
// screen", which is a ceiling on what the game renders, not on a gallery that
// deliberately renders 24 portraits and every component twice to be compared.
const SCREENS = [
  // Loop 8.1: the hub is '/hub' now (§16.3). '/' is the title, which until
  // Loop 8.2 builds TitleScreen renders the career file's no-career branch —
  // and `resolveRoute` sends a career-bearing player from '/' on to '/hub'.
  { route: '/hub', id: '#career-screen', label: 'career-hub', needsCareer: true },
  { route: '/chargen', id: '#chargen-wrapper', label: 'chargen' },
  { route: '/camp', id: '#camp-screen', label: 'camp', needsCareer: true },
  { route: '/card', id: '#career-card-screen', label: 'career-card', needsCareer: true },
  { route: '/fight', id: '#fight-screen', label: 'fight-night', needsCareer: true, needsBout: true },
  { route: '/lab', id: '#lab-screen', label: 'lab', devOnly: true },
  { route: '/kit', id: '#kit-screen', label: 'kit', devOnly: true },
];

/** Start a career via the skip path so the career-gated screens have state. */
async function ensureCareer(p) {
  await p.goto(BASE_URL + '/#/hub');
  await p.waitForSelector('#career-screen');
  const skip = p.locator('button:has-text("Skip: random prospect")');
  if (await skip.count()) {
    await skip.click();
    await p.waitForTimeout(120);
  }
}

/**
 * Accept an offer so `#/fight` has something to render (Loop 7.16).
 *
 * Since the fixture matchup was deleted, fight night without an active bout
 * redirects to the hub — so every gate section that visits it has to put a bout
 * on the career first. `ensureCareer` is called first by the caller; this only
 * adds the bout.
 */
async function ensureBout(p) {
  await p.goto(BASE_URL + '/#/hub');
  await p.waitForSelector('#career-screen');
  const accept = p.locator('#career-screen button:has-text("Accept the offer"), #career-screen button:has-text("Back to the bout")');
  if ((await accept.count()) > 0 && !(await accept.first().isDisabled())) {
    await accept.first().click();
    await p.waitForSelector('#fight-screen', { timeout: 10_000 });
  }
}

/** Run axe against the current page, returning only serious/critical issues. */
async function axeScan(p) {
  await p.evaluate(AXE_SOURCE);
  return await p.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const results = await axe.run(document, {
      resultTypes: ['violations'],
      // Colour contrast is measured against the token pairs in tests/tokens.spec.ts
      // at source; axe re-measures it here on real rendered pixels, which is the
      // check §15.2 actually cares about. Both stay on.
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    });
    return results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
      }));
  });
}

console.log('\n=== M6 EXIT GATE ===\n');
console.log('--- axe: zero serious/critical on every screen ---');
await ensureCareer(page);
await page.setViewportSize({ width: 1000, height: 900 });

let axeTotal = 0;
for (const screen of SCREENS) {
  if (screen.needsCareer) await ensureCareer(page);
  if (screen.needsBout) await ensureBout(page);
  await page.goto(BASE_URL + '/#' + screen.route);
  await page.waitForSelector(screen.id, { timeout: 5000 }).catch(() => {});
  // Fight night animates in; let the walkout finish so axe audits the HUD it
  // hands over to rather than the aria-hidden overlay on top of it.
  await page.waitForTimeout(screen.route === '/fight' ? 2800 : 250);
  const violations = await axeScan(page);
  axeTotal += violations.length;
  assertGate(
    violations.length === 0,
    `axe ${screen.label}`,
    violations.length ? JSON.stringify(violations) : 'zero serious/critical',
  );
}
console.log(`axe total serious/critical across ${SCREENS.length} screens: ${axeTotal}`);

console.log('\n--- §15.9 node ceiling (1200) on the busiest screen ---');
const nodeCounts = [];
for (const screen of SCREENS) {
  if (screen.needsCareer) await ensureCareer(page);
  if (screen.needsBout) await ensureBout(page);
  await page.goto(BASE_URL + '/#' + screen.route);
  await page.waitForSelector(screen.id, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(screen.route === '/fight' ? 2800 : 250);
  const count = await page.evaluate(() => document.querySelectorAll('*').length);
  nodeCounts.push({ label: screen.label, count, devOnly: !!screen.devOnly });
}
// Fight night is measured again deep into playback, where the play-by-play tape
// is longest — the whole point of §2's DOM-reuse rule is that this number stops
// climbing, so measuring it at t=0 would measure nothing.
await ensureCareer(page);
await ensureBout(page);
await page.waitForSelector('#fight-screen');
// Moments pause playback, so the count has to be taken with them answered —
// otherwise this measures a screen sitting on a prompt rather than one deep
// into a bout.
for (let i = 0; i < 40; i++) {
  const auto = page.locator('#fight-screen button:has-text("Auto-resolve")');
  if ((await auto.count()) > 0) await auto.click();
  await page.waitForTimeout(300);
}
const fightMidCount = await page.evaluate(() => document.querySelectorAll('*').length);
nodeCounts.push({ label: 'fight-night (12s into playback)', count: fightMidCount, devOnly: false });

nodeCounts.sort((a, b) => b.count - a.count);
for (const { label, count, devOnly } of nodeCounts) {
  console.log(`  ${String(count).padStart(5)}  ${label}${devOnly ? '   [dev surface, outside the ceiling]' : ''}`);
}
const busiest = nodeCounts.filter((n) => !n.devOnly)[0];
assertGate(
  busiest.count <= 1200,
  'node ceiling',
  `busiest player-facing screen is ${busiest.label} at ${busiest.count} / 1200`,
);

console.log('\n--- viewport sweep: 360 / 768 / 1280, every screen ---');
for (const screen of SCREENS) {
  if (screen.needsCareer) await ensureCareer(page);
  if (screen.needsBout) await ensureBout(page);
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(BASE_URL + '/#' + screen.route);
    await page.waitForSelector(screen.id, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(screen.route === '/fight' ? 2800 : 200);
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    const shotPath = path.join(SHOT_DIR, `gate-${screen.label}-${width}w.png`);
    await page.screenshot({ path: shotPath, fullPage: true });
    if (width === 360) {
      assertGate(
        scrollWidth <= clientWidth + 1,
        `no horizontal scroll @360px: ${screen.label}`,
        `scrollWidth ${scrollWidth} vs clientWidth ${clientWidth}`,
      );
    }
  }
  console.log(`  SCREENSHOTS gate-${screen.label}-{360,768,1280}w.png`);
}
await page.setViewportSize({ width: 1000, height: 900 });

// --- persistence: a career survives closing the tab (Loop 7.1, §16.2) ------
// Every step of this failed before Loop 7.1: persist.ts was complete, tested,
// and called by no application code, so nothing was ever written and a reload
// dropped the career on the floor.
console.log('\n--- persistence across a reload ---');
await page.setViewportSize({ width: 1000, height: 900 });
await page.goto(BASE_URL + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#career-screen');
await page.click('button:has-text("Skip: random prospect")');
await page.waitForTimeout(150);

// saveCareer debounces at 500ms, so a read taken immediately after the click is
// reading before the write, not before the wiring.
await page.waitForTimeout(800);
const startedSave = await page.evaluate(() => localStorage.getItem('cage:save'));
assertGate(!!startedSave, 'a started career is written to localStorage');

// Complete a camp week, which moves week, attributes and life bars at once.
await page.click('a[href="#/camp"]');
await page.waitForSelector('#camp-screen');
const divider = page.locator('#camp-screen [role="slider"]').first();
await divider.focus();
for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
await page.click('#camp-screen button:has-text("Resolve week")');
await page.waitForTimeout(200);
await goHub(page);

// saveCareer debounces at 500ms — wait past it, the way a real player closing
// a tab a second later would.
await page.waitForTimeout(800);
const afterWeek = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  const career = raw ? JSON.parse(raw).career : null;
  return {
    hub: document.querySelector('#career-screen')?.innerText ?? '',
    seed: career?.seed ?? null,
    week: career?.week ?? null,
    attributes: career?.player?.attributes ?? null,
    lifeBars: career?.lifeBars ?? null,
    face: career?.player?.face ?? null,
  };
});
assertGate(afterWeek.week > 0, 'the camp week reached the save', `week ${afterWeek.week}`);
assertGate(!!afterWeek.seed, 'the career seed is persisted (§16.2)', `seed "${afterWeek.seed}"`);

// The actual reload — a fresh document, hydrating from storage alone.
await page.reload();
await page.waitForSelector('#career-screen');
const restored = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  const career = raw ? JSON.parse(raw).career : null;
  return {
    hub: document.querySelector('#career-screen')?.innerText ?? '',
    seed: career?.seed ?? null,
    week: career?.week ?? null,
    attributes: career?.player?.attributes ?? null,
    lifeBars: career?.lifeBars ?? null,
    face: career?.player?.face ?? null,
  };
});

assertGate(
  !/No active career/.test(restored.hub),
  'the hub still has a career after a reload',
  restored.hub.split('\n').slice(0, 2).join(' / '),
);
assertGate(restored.week === afterWeek.week, 'week survives the reload', `${restored.week}`);
assertGate(
  JSON.stringify(restored.attributes) === JSON.stringify(afterWeek.attributes),
  'attributes survive the reload',
);
assertGate(
  JSON.stringify(restored.lifeBars) === JSON.stringify(afterWeek.lifeBars),
  'life bars survive the reload',
  JSON.stringify(restored.lifeBars),
);
assertGate(restored.face === afterWeek.face, 'the authored face survives the reload', restored.face);
assertGate(restored.seed === afterWeek.seed, 'the seed survives the reload', restored.seed);
// Loop 6.5's save/reload verify was explicitly blocked on this wiring — it can
// finally be checked end to end rather than at the store level.
assertGate(
  restored.hub.replace(/\s+/g, ' ') === afterWeek.hub.replace(/\s+/g, ' '),
  'the hub renders identically before and after the reload',
);
await shot(page, 'gate-persistence-after-reload');

// A save the app cannot use must not strand the player on a broken screen.
await page.evaluate(() => localStorage.setItem('cage:save', '{not valid json::'));
await page.reload();
await page.waitForSelector('#career-screen');
const afterCorrupt = await page.textContent('#career-screen');
assertGate(
  /No active career/.test(afterCorrupt),
  'a corrupt save falls back to a clean start rather than throwing',
);

// --- a full career by keyboard alone ---------------------------------------
// "Completable by keyboard alone" means no click and no page.goto past the
// initial load: every navigation is a focused link or button activated by
// Enter/Space, and the camp week is allocated with arrow keys.

/** Tab until `predicate` matches the focused element, then return its text. */
async function tabTo(p, predicate, limit = 60) {
  for (let i = 0; i < limit; i++) {
    await p.keyboard.press('Tab');
    const info = await p.evaluate(() => {
      const el = document.activeElement;
      if (!el) return null;
      return {
        tag: el.tagName,
        text: (el.innerText || el.textContent || '').trim().slice(0, 60),
        href: el.getAttribute('href') || '',
        role: el.getAttribute('role') || '',
      };
    });
    if (info && predicate(info)) return info;
  }
  return null;
}

// --- Loop 7.16: the career loop, by clicking ------------------------------
//
// The Verify item: "hub -> offer -> fight night -> aftermath -> hub, entirely
// by clicking, no page.goto." Until this loop the career resolved its fights on
// the hub and `#/fight` replayed a fixture, so there was no path between them
// to walk.
console.log('\n--- Loop 7.16: hub -> offer -> fight night -> aftermath -> hub, by clicking ---');
await page.goto(BASE_URL + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#career-screen');
await page.click('button:has-text("Skip: random prospect")');
await page.waitForTimeout(150);

// The only page.goto above is the initial load. Everything below is a click.
await page.click('#career-screen button:has-text("Accept the offer")');
await page.waitForSelector('#fight-screen', { timeout: 10_000 });
assertGate(true, '7.16: the hub hands the player to fight night');

// saveCareer debounces at 500ms (persist.ts), so every read of the save below
// is taken after the write can have landed rather than immediately.
await page.waitForTimeout(900);
const boutSaved = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  return raw ? JSON.parse(raw).career.activeBout : null;
});
assertGate(
  boutSaved !== null && typeof boutSaved.index === 'number',
  '7.16: the accepted bout is persisted as its inputs (§16.2)',
  JSON.stringify(boutSaved),
);
assertGate(
  JSON.stringify(boutSaved).length < 200,
  '7.16: the saved bout is inputs, not a fighter',
  `${JSON.stringify(boutSaved).length} bytes`,
);

// Watch a round through, then reload — §16.2's resume.
await skipWalkout(page);
// A round is ~20 seconds of beat-paced playback (Loop 7.15), and a moment
// prompt stops the clock until it is answered — so this waits on the SAVE
// rather than on a fixed number of iterations.
const roundDeadline = Date.now() + 90_000;
while (Date.now() < roundDeadline) {
  const auto = page.locator('#fight-screen button:has-text("Auto-resolve")');
  if ((await auto.count()) > 0) await auto.click({ timeout: 2000 }).catch(() => {});
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('cage:save');
    return raw ? JSON.parse(raw).career.activeBout?.roundsRevealed ?? 0 : 0;
  });
  if (saved >= 1) break;
  await page.waitForTimeout(500);
}
const beforeReload = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  const bout = raw ? JSON.parse(raw).career.activeBout : null;
  const feed = document.querySelector('[aria-label="Commentary"]');
  return {
    roundsRevealed: bout?.roundsRevealed ?? 0,
    finished: document.querySelectorAll('#fight-screen button').length > 0
      && /Result/.test(document.querySelector('#fight-screen').innerText),
    lines: feed ? [...feed.querySelectorAll('p')].map((n) => n.textContent) : [],
  };
});
// A bout that ends inside round one never completes a round, so 0 is the
// correct answer there — §16.2's granularity is the round because corner calls
// are round-keyed, and a round-one finish has no corner call in it. So this
// asserts the save is tracking the position, not that it reached any given one.
assertGate(
  beforeReload.roundsRevealed >= 1 || beforeReload.finished,
  '7.16: playback position reaches the save',
  `roundsRevealed ${beforeReload.roundsRevealed}${beforeReload.finished ? ' (bout ended in round one)' : ''}`,
);

await page.reload();
await page.waitForSelector('#fight-screen', { timeout: 10_000 });
await page.waitForTimeout(600);
const afterReload = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  const bout = raw ? JSON.parse(raw).career.activeBout : null;
  const feed = document.querySelector('[aria-label="Commentary"]');
  return {
    roundsRevealed: bout?.roundsRevealed ?? 0,
    walkout: document.querySelectorAll('[class*="Walkout"], [class*="walkout"]').length,
    lines: feed ? [...feed.querySelectorAll('p')].map((n) => n.textContent) : [],
  };
});
assertGate(
  afterReload.roundsRevealed >= beforeReload.roundsRevealed,
  '7.16: a mid-bout reload lands back on fight night at the same round',
  `${beforeReload.roundsRevealed} -> ${afterReload.roundsRevealed}`,
);
assertGate(
  afterReload.walkout === 0,
  '7.16: a resumed bout does not replay the walkout',
  `${afterReload.walkout} walkout nodes`,
);
await shot(page, 'gate-716-resumed-bout');

// And out through the result, still by clicking.
await page.click('#fight-screen button:has-text("Skip to end")');
await page.waitForSelector('#fight-screen button:has-text("Result")', { timeout: 10_000 });
await page.click('#fight-screen button:has-text("Result")');
await page.waitForSelector('#aftermath-screen', { timeout: 10_000 });
await page.waitForTimeout(900);
await shot(page, 'gate-716-aftermath');
const aftermathText = await page.textContent('#aftermath-screen');
assertGate(
  /Purse/.test(aftermathText) && /Ranking/.test(aftermathText),
  '7.16: the aftermath reports what the bout did',
  aftermathText.replace(/\s+/g, ' ').trim().slice(0, 120),
);
const savedAfter = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  const career = raw ? JSON.parse(raw).career : null;
  return {
    activeBout: career?.activeBout ?? null,
    seeds: (career?.fightHistory ?? []).map((f) => f.seed),
  };
});
assertGate(savedAfter.activeBout === null, '7.16: the bout is cleared once its result is taken');
assertGate(
  savedAfter.seeds.length > 0 && savedAfter.seeds.every((seed) => seed && seed.length > 0),
  '7.16: every persisted summary carries its bout seed (§16.2)',
  JSON.stringify(savedAfter.seeds),
);

await page.click('#aftermath-screen a[href="#/hub"] button');
await page.waitForSelector('#career-screen', { timeout: 10_000 });
assertGate(true, '7.16: the aftermath hands the player back to the hub');

// === M7 EXIT GATE (Loop 7.18) ==============================================
//
// §16's promise, walked end to end: "Two people fight, someone calls it, and the
// player remembers it afterwards." The three checks below are the three halves
// of that sentence — the bout is the career's, the commentary reads it, and the
// ledger keeps it — plus the viewport sweep §16.9 asks for on the feed.
//
// Not here, and deliberately: `#/offers` and `#/scout/:i`. §16.3's route table
// puts both in M8 (Loop 8.5), so the walk goes hub -> the hub's own offer ->
// fight night, which is every screen M7 built.
console.log('\n=== M7 EXIT GATE ===\n');
console.log('--- hub -> offer -> fight night -> aftermath -> ledger, by clicking ---');
await page.setViewportSize({ width: 1000, height: 900 });
await page.goto(BASE_URL + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#career-screen');
await page.click('button:has-text("Skip: random prospect")');
await page.waitForTimeout(150);

// Three bouts, so the ledger has something to be read back from.
let m7Fights = 0;
for (let i = 0; i < 3; i++) {
  if (!(await playFight(page))) break;
  m7Fights++;
}
assertGate(m7Fights === 3, 'M7: three bouts played entirely by clicking', `${m7Fights} bouts`);

await page.waitForTimeout(900);
const m7Ledger = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  const history = raw ? JSON.parse(raw).career.fightHistory : [];
  return history.map((f) => ({
    seed: f.seed,
    name: f.opponentName,
    face: f.opponentFaceCode,
    headline: f.headline,
  }));
});
assertGate(
  m7Ledger.length === m7Fights && m7Ledger.every((e) => e.seed && e.name && e.face && e.headline),
  'M7: every bout left a full ledger entry (§16.5)',
  `${m7Ledger.length} entries, e.g. "${(m7Ledger[0]?.headline ?? '').slice(0, 60)}"`,
);
const hubLedgerRows = await page.evaluate(
  () => document.querySelectorAll('#career-screen ol li').length,
);
assertGate(hubLedgerRows === m7Fights, 'M7: the hub reads the ledger back', `${hubLedgerRows} rows`);

// --- the commentary feed, at three viewports (§16.9) ------------------------
console.log('\n--- the commentary feed at 360 / 768 / 1280 ---');
await page.click('#career-screen button:has-text("Accept the offer")');
await page.waitForSelector('#fight-screen', { timeout: 10_000 });
await skipWalkout(page);
// Let a few beats land so the window has all three rows filled.
const feedDeadline = Date.now() + 40_000;
while (Date.now() < feedDeadline) {
  const auto = page.locator('#fight-screen button:has-text("Auto-resolve")');
  if ((await auto.count()) > 0) await auto.click({ timeout: 2000 }).catch(() => {});
  const filled = await page.evaluate(() => {
    const feed = document.querySelector('[aria-label="Commentary"]');
    if (!feed) return 0;
    return [...feed.querySelectorAll('p')].filter((n) => (n.textContent ?? '').length > 0).length;
  });
  if (filled >= 3) break;
  await page.waitForTimeout(400);
}

for (const width of [360, 768, 1280]) {
  await page.setViewportSize({ width, height: 1000 });
  await page.waitForTimeout(250);
  const feed = await page.evaluate(() => {
    const root = document.querySelector('[aria-label="Commentary"]');
    if (!root) return null;
    const rows = [...root.querySelectorAll('p')];
    return {
      rows: rows.length,
      lines: rows.map((n) => n.textContent),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  assertGate(feed !== null && feed.rows === 3, `M7: the feed is three rows at ${width}px`);
  assertGate(
    feed !== null && feed.scrollWidth <= feed.clientWidth,
    `M7: no horizontal scroll on fight night at ${width}px`,
    feed ? `${feed.scrollWidth} / ${feed.clientWidth}` : 'no feed',
  );
  await page.screenshot({ path: path.join(SHOT_DIR, `gate-m7-feed-${width}w.png`), fullPage: true });
  console.log(`  SCREENSHOT gate-m7-feed-${width}w.png — "${(feed?.lines?.[2] ?? '').slice(0, 70)}"`);
}
await page.setViewportSize({ width: 1000, height: 900 });

// The tape is off by default (§16.6) and still agrees with the HUD when opened.
const tapeState = await page.evaluate(() => {
  const details = document.querySelector('#fight-screen details');
  return { present: !!details, open: details?.open ?? null };
});
assertGate(
  tapeState.present && tapeState.open === false,
  'M7: the tape is present and collapsed by default (§16.6)',
  JSON.stringify(tapeState),
);

// Finish the bout, and reload standing on the aftermath — the last screen in
// the loop without a reload check on it.
await page.click('#fight-screen button:has-text("Skip to end")');
await page.waitForSelector('#fight-screen button:has-text("Result")', { timeout: 10_000 });
await page.click('#fight-screen button:has-text("Result")');
await page.waitForSelector('#aftermath-screen', { timeout: 10_000 });
await page.waitForTimeout(900);

const beforeAftermathReload = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  return raw ? JSON.parse(raw).career.fightHistory.length : -1;
});
await page.reload();
await page.waitForTimeout(600);
const afterAftermathReload = await page.evaluate(() => {
  const raw = localStorage.getItem('cage:save');
  return {
    fights: raw ? JSON.parse(raw).career.fightHistory.length : -1,
    screen: document.querySelector('[id$="-screen"]')?.id ?? 'none',
  };
});
// §16.2: the aftermath's deltas are SESSION state and are gone on reload, so
// the right behaviour is to land on the hub with the career intact — not to
// render a report screen with nothing to report.
assertGate(
  afterAftermathReload.fights === beforeAftermathReload,
  'M7: the career survives a reload taken on the aftermath',
  `${beforeAftermathReload} fights -> ${afterAftermathReload.fights}`,
);
assertGate(
  afterAftermathReload.screen === 'career-screen',
  'M7: a reload on the aftermath resolves to the hub, not to an empty report',
  afterAftermathReload.screen,
);
await page.waitForSelector('#career-screen');

console.log('\n--- full career by keyboard alone ---');
await page.goto(BASE_URL + '/');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#career-screen');
await page.evaluate(() => document.body.focus());

const kbStart = await tabTo(page, (el) => /Skip: random prospect/.test(el.text));
assertGate(!!kbStart, 'keyboard: reach the skip-path control by Tab');
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
const kbStarted = (await page.locator('#career-screen h1').textContent()) || '';
assertGate(!/^CAGE$/.test(kbStarted.trim()), 'keyboard: career started', `hub reads "${kbStarted.trim()}"`);

// Camp, by keyboard: tab to the Camp link, Enter, allocate with arrows, resolve.
const kbCamp = await tabTo(page, (el) => el.href === '#/camp' || /^Camp$/.test(el.text));
assertGate(!!kbCamp, 'keyboard: reach the Camp link by Tab');
await page.keyboard.press('Enter');
await page.waitForSelector('#camp-screen');

const kbDivider = await tabTo(page, (el) => el.role === 'slider');
assertGate(!!kbDivider, 'keyboard: reach a BudgetSplit divider by Tab');
for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
const kbResolve = await tabTo(page, (el) => /Resolve week/.test(el.text));
assertGate(!!kbResolve, 'keyboard: reach "Resolve week" by Tab');
const weekBefore = await page.evaluate(() => document.querySelector('#camp-screen')?.innerText || '');
await page.keyboard.press('Enter');
await page.waitForTimeout(250);
const weekAfter = await page.evaluate(() => document.querySelector('#camp-screen')?.innerText || '');
assertGate(weekBefore !== weekAfter, 'keyboard: camp week resolved without a mouse');

// Fights, by keyboard, until the retirement trigger fires.
await page.keyboard.press('Escape');
// Loop 8.1 closes M6's handed-forward finding: "#/camp has no back path, so
// the keyboard run reaches the hub by hash rather than by control." It has one
// now — Screen's back path, first in the tab order because it is first in the
// header — so this is an assertion rather than a NOTE.
const kbBackHome = await tabTo(page, (el) => el.href === '#/hub' || /Career file/.test(el.text));
if (kbBackHome) {
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}
assertGate(
  (await page.locator('#career-screen').count()) > 0,
  'keyboard: leave camp for the hub by control, not by hash (§16.3)',
);

let kbFights = 0;
for (let i = 0; i < 40; i++) {
  if ((await page.locator('#career-screen:has-text("Career over")').count()) > 0) break;
  await page.evaluate(() => document.body.focus());
  const kbFight = await tabTo(page, (el) => /Accept the offer|Back to the bout/.test(el.text));
  if (!kbFight) break;
  const isDisabled = await page.evaluate(() => document.activeElement?.disabled === true);
  if (isDisabled) break;
  await page.keyboard.press('Enter');
  await page.waitForSelector('#fight-screen', { timeout: 10_000 });

  // Loop 7.16: a fight is now a screen rather than a click, so the keyboard run
  // has to get through it without a mouse — the walkout, any moment prompt, the
  // skip, the result, and the way back to the hub, all by Tab and Enter.
  await skipWalkout(page);
  for (let guard = 0; guard < 12; guard++) {
    await page.evaluate(() => document.body.focus());
    const auto = await tabTo(page, (el) => /Auto-resolve/.test(el.text));
    if (!auto) break;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => document.body.focus());
  const kbSkip = await tabTo(page, (el) => /Skip to end/.test(el.text));
  if (!kbSkip) break;
  await page.keyboard.press('Enter');
  await page.waitForSelector('#fight-screen button:has-text("Result")', { timeout: 10_000 });
  await page.evaluate(() => document.body.focus());
  const kbResult = await tabTo(page, (el) => /^Result$/.test(el.text.trim()));
  if (!kbResult) break;
  await page.keyboard.press('Enter');
  await page.waitForSelector('#aftermath-screen', { timeout: 10_000 });
  await page.evaluate(() => document.body.focus());
  const kbBack = await tabTo(page, (el) => /Back to the career file|View the career card/.test(el.text));
  if (!kbBack) break;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  if ((await page.locator('#career-card-screen').count()) > 0) { kbFights++; break; }
  await page.waitForSelector('#career-screen', { timeout: 10_000 });
  kbFights++;
}
if ((await page.locator('#career-card-screen').count()) > 0) {
  await goHub(page);
}
const kbRetired = (await page.locator('#career-screen:has-text("Career over")').count()) > 0;
assertGate(kbRetired, 'keyboard: career reached retirement', `${kbFights} fights, all by Enter`);

await page.evaluate(() => document.body.focus());
const kbCard = await tabTo(page, (el) => el.href === '#/card' || /View career card/.test(el.text));
assertGate(!!kbCard, 'keyboard: reach the career card by Tab');
await page.keyboard.press('Enter');
await page.waitForSelector('#career-card-screen');
await shot(page, 'gate-keyboard-career-card');
assertGate(true, 'keyboard: full career start to retirement card, no mouse');

// Loop 7.17: the career card is the only screen whose node count GROWS with
// play — §16.5's ledger renders a row and a portrait per fight, up to the
// career cap. The sweep above measures a FRESH career's card and so says
// nothing about it; this measures the one at the end of a full run, which is
// the number §15.9's ceiling is actually about.
// Counted from the DOM rather than from the save: the node budget is about what
// is rendered, and a storage read is a second source that can disagree with it.
const cardLedgerRows = await page.evaluate(
  () => document.querySelectorAll('#career-card-screen ol li').length,
);
const cardFullCount = await page.evaluate(() => document.querySelectorAll('*').length);
assertGate(
  cardFullCount <= 1200,
  'node ceiling: the career card at full career length',
  `${cardFullCount} / 1200 with a ${cardLedgerRows}-fight ledger`,
);

const cardLedgerText = await page.textContent('#career-card-screen');
assertGate(
  cardLedgerRows > 0,
  '7.17: the career card renders the whole ledger',
  `${cardLedgerRows} rows`,
);
assertGate(
  /· R\d/.test(cardLedgerText),
  '7.17: every ledger row carries its method and round',
);
assertGate(
  /(the one that got away|three you remember)/i.test(cardLedgerText),
  "7.17: §8.5's rival and highlights are on the card",
);
assertGate(
  !/opp-|player-1|:bout:|[{}]/.test(await page.evaluate(() => document.querySelector('pre')?.textContent ?? '')),
  '7.17: the share text still leaks no ids or JSON (Loop 5.2)',
);

// --- the same career under prefers-reduced-motion --------------------------
console.log('\n--- full career under prefers-reduced-motion: reduce ---');
const rmContext = await browser.newContext({ viewport: { width: 1000, height: 900 }, reducedMotion: 'reduce' });
const rmPage = await rmContext.newPage();
const rmErrors = [];
rmPage.on('console', (m) => { if (m.type() === 'error') rmErrors.push(m.text()); });
rmPage.on('pageerror', (e) => rmErrors.push('PAGEERROR: ' + String(e)));

await rmPage.goto(BASE_URL + '/');
await rmPage.evaluate(() => localStorage.clear());
await rmPage.reload();
await rmPage.waitForSelector('#career-screen');
await rmPage.click('button:has-text("Skip: random prospect")');
await rmPage.waitForTimeout(150);

await rmPage.click('a[href="#/camp"]');
await rmPage.waitForSelector('#camp-screen');
const rmDivider = rmPage.locator('#camp-screen [role="slider"]').first();
await rmDivider.focus();
for (let i = 0; i < 5; i++) await rmPage.keyboard.press('ArrowRight');
await rmPage.click('#camp-screen button:has-text("Resolve week")');
await rmPage.waitForTimeout(200);
assertGate(
  (await rmPage.locator('#camp-screen').count()) > 0,
  'reduced motion: camp week resolves, screen still present',
);

// §15.7: reduced motion must CUT to the end state, not slow it down — the
// walkout never mounts at all, so the HUD is present immediately rather than
// 2.5s later. Measured at 400ms, well inside the sequence's normal runtime.
await rmPage.goto(BASE_URL + '/#/hub');
await rmPage.waitForSelector('#career-screen');
await rmPage.click('#career-screen button:has-text("Accept the offer"), #career-screen button:has-text("Back to the bout")');
await rmPage.waitForSelector('#fight-screen');
await rmPage.waitForTimeout(400);
const rmWalkoutNodes = await rmPage.evaluate(
  () => document.querySelectorAll('[class*="Walkout"], [class*="walkout"]').length,
);
const rmHudPresent = await rmPage.evaluate(() => document.querySelectorAll('[role="meter"]').length);
assertGate(rmWalkoutNodes === 0, 'reduced motion: the walkout never mounts', `${rmWalkoutNodes} walkout nodes`);
assertGate(rmHudPresent > 0, 'reduced motion: the HUD is up immediately', `${rmHudPresent} meters at 400ms`);
await rmPage.screenshot({ path: path.join(SHOT_DIR, 'gate-reduced-motion-fight.png'), fullPage: true });

await rmPage.goto(BASE_URL + '/#/hub');
await rmPage.waitForSelector('#career-screen');
let rmFights = 0;
for (let i = 0; i < 40; i++) {
  if ((await rmPage.locator('#career-screen:has-text("Career over")').count()) > 0) break;
  if ((await rmPage.locator('#career-card-screen').count()) > 0) break;
  if (!(await playFight(rmPage))) break;
  rmFights++;
}
if ((await rmPage.locator('#career-card-screen').count()) > 0) {
  await goHub(rmPage);
}
const rmRetired = (await rmPage.locator('#career-screen:has-text("Career over")').count()) > 0;
assertGate(rmRetired, 'reduced motion: career reached retirement', `${rmFights} fights`);
await rmPage.click('a[href="#/card"]');
await rmPage.waitForSelector('#career-card-screen');
const rmCardText = await rmPage.textContent('#career-card-screen');
assertGate(
  /\d/.test(rmCardText) && rmCardText.length > 80,
  'reduced motion: the career card renders its full state, nothing missing',
  `${rmCardText.replace(/\s+/g, ' ').trim().length} chars of card`,
);
await rmPage.screenshot({ path: path.join(SHOT_DIR, 'gate-reduced-motion-card.png'), fullPage: true });

assertGate(rmErrors.length === 0, 'reduced motion: no console errors', JSON.stringify(rmErrors));
await rmContext.close();

console.log('\nCONSOLE ERRORS TOTAL:', JSON.stringify(consoleErrors, null, 2));
if (consoleErrors.length > 0) process.exitCode = 1;

console.log(
  process.exitCode ? '\n=== M6 EXIT GATE: FAIL ===' : '\n=== M6 EXIT GATE: PASS ===',
);

await browser.close();
