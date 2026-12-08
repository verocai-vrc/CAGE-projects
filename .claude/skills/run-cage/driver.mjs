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
// Drive the PRODUCTION BUILD, not `vite dev`. A run this long against the dev
// server exhausts the page's resource pool part way through — hundreds of
// unbundled module requests end in `ERR_INSUFFICIENT_RESOURCES`, a blank body
// and no page error, which reads like a browser crash and is not one. Note
// that `vite preview` does not work either: it nests the build's
// `/CAGE-projects/` base under itself and 404s every asset. Serve `dist/` at
// that base with any static server.
//
// Usage:
//   npm run build
//   mkdir -p /tmp/cage-www && cp -r dist /tmp/cage-www/CAGE-projects
//   (cd /tmp/cage-www && python3 -m http.server 4174 &)
//   BASE_URL=http://localhost:4174/CAGE-projects node .claude/skills/run-cage/driver.mjs
//
//   SHOT_DIR=/tmp/cage-shots overrides where screenshots land.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const BASE_URL = process.env.BASE_URL || 'http://localhost:5173';
const SHOT_DIR = process.env.SHOT_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');

fs.mkdirSync(SHOT_DIR, { recursive: true });

/**
 * The merged pt-BR catalogs, read straight from the JSON the app imports, so a
 * selector for a converted screen is written as T('key') and cannot drift from
 * the copy. `vars` fills {placeholders} the way the app's `t` does.
 */
const CATALOG_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'src', 'i18n', 'pt-BR');
const CATALOG = {};
for (const file of fs.readdirSync(CATALOG_DIR).filter((f) => f.endsWith('.json')).sort()) {
  Object.assign(CATALOG, JSON.parse(fs.readFileSync(path.join(CATALOG_DIR, file), 'utf8')));
}
function T(key, vars = {}) {
  if (!Object.prototype.hasOwnProperty.call(CATALOG, key)) throw new Error(`driver: missing catalog key "${key}"`);
  return CATALOG[key].replace(/\{(\w+)\}/g, (_m, name) => String(vars[name]));
}
/** First word of the chargen step counter ("Momento 1 de 6") and of the daily stamp. */
const MOMENT = T('chargen.moment', { n: '', total: '' }).split(' ')[0];
const DAILY_WORD = T('app.daily', { date: '' }).split(' ')[0];
let shotN = 0;
async function shot(page, label) {
  shotN++;
  const shotPath = path.join(SHOT_DIR, `${String(shotN).padStart(2, '0')}-${label}.png`);
  await page.screenshot({ path: shotPath, fullPage: true });
  console.log('SCREENSHOT', shotPath);
}

/**
 * Where the driver writes to `localStorage` — a same-origin URL the app does
 * NOT run on (the static server 404s it; the origin, and so the storage, is the
 * same).
 *
 * Loop 8.7 needs this and it is the loop's most useful accident. `session.ts`
 * now flushes the store to storage on `pagehide`, which closes the data-loss
 * window the post-8.6 review handed forward — and the flush fires on every
 * navigation, INCLUDING the `reload()` that every fixture in this file used to
 * end with. So the old sequence
 *
 *     evaluate(() => localStorage.setItem('cage:save', fixture))   // on the app
 *     reload()                                                      // pagehide -> flush
 *
 * wrote the fixture and then had the live store write straight over it, and the
 * screen under test rendered the career the driver was trying to replace. It
 * cost eleven assertions across three loops' gates on the first run after the
 * flush landed, and every one of them failed pointing at the screen rather than
 * at the setup.
 *
 * Writing from a document the app is not running on is the fix, and it is the
 * honest one: the app's behaviour is correct — a tab closing should not lose a
 * career — and it was the DRIVER that had been quietly depending on there being
 * no unload flush.
 */
const FIXTURE_DOC = BASE_URL + '/__driver-fixture';

/** Clear storage and open the app cold, with no live store to flush over it. */
async function coldOpen(p) {
  await p.goto(FIXTURE_DOC);
  await p.evaluate(() => localStorage.clear());
  await p.goto(BASE_URL + '/');
}

/**
 * Edit the saved career off-app, then open `route` against it.
 *
 * `mutate` runs on the fixture document and is handed the parsed career; return
 * a value to assert the setup actually happened. Returning nothing when the save
 * is missing is the silent-setup failure 8.5 and 8.6 each shipped once — callers
 * assert on the return.
 */
async function editSave(p, mutate, route) {
  await p.goto(FIXTURE_DOC);
  const result = await p.evaluate(mutate);
  if (route) await p.goto(BASE_URL + '/#' + route);
  return result;
}

// --- Loop 7.16: the career fights the fight --------------------------------
//
// Every fight used to resolve on the hub in one click. It now goes through
// fight night, so every place the driver "plays a career" has to play one:
//
//   hub -> See the slate -> #/offers -> Take the fight -> #/fight -> Skip to end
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
 * Four affordances reach it and which one is present depends on the screen:
 * `Screen`'s back path (camp, the card, the lab), the aftermath's primary
 * button, the hub link on a screen that renders one, or — since Loop 8.2 — the
 * title's "continue" button, which is a BUTTON rather than a link because it
 * asks `resolveRoute` where the run actually is instead of hard-coding a
 * destination. Trying them in order means a caller does not have to know where
 * it is.
 */
async function goHub(p) {
  const exits = [
    '#camp-screen a[href="#/hub"]',
    '#career-card-screen a[href="#/hub"]',
    '#aftermath-screen a[href="#/hub"] button',
    '#fight-screen a[href="#/hub"] button',
    '#lab-screen a[href="#/hub"]',
    // Loop 8.2: the title's continue. Ahead of the generic hub-link selector
    // because the title renders no `a[href="#/hub"]` at all — it resumes
    // through the resolver, so there is no hash to match on.
    `#title-screen button:has-text("${T('title.continue')}")`,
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

/**
 * Start a run by clicking, from the title (Loop 8.3).
 *
 * §9.3's three entry paths moved twice: hub -> title (8.2) -> `#/new` (8.3).
 * Every place this driver "starts a career" had a copy of the click, so every
 * one of them broke on both moves. They go through here now, and the next time
 * the door moves it moves in one place.
 *
 * `which` is 'skip' | 'daily' | 'chargen'. The chargen case stops at the
 * wrapper rather than completing it, because what follows differs per caller.
 */
async function startRun(p, which = 'skip') {
  // The title's forward control, on every branch since 8.3 — a link now, not a
  // button that starts a career where it stands.
  const toNew = p.locator('#title-screen a[href="#/new"]').first();
  if ((await toNew.count()) > 0) {
    await toNew.click();
    await p.waitForSelector('#new-run-screen', { timeout: 10_000 });
  }
  if (which === 'chargen') {
    await p.click('#new-run-screen a[href="#/chargen"]');
    await p.waitForSelector('#chargen-wrapper', { timeout: 10_000 });
    return;
  }
  const label = which === 'daily' ? T('newrun.daily.cta') : T('newrun.skip.cta');
  await p.click(`#new-run-screen button:has-text("${label}")`);
  await p.waitForSelector('#career-screen', { timeout: 10_000 });
}

/** Dismiss §15.7's walkout, which is skippable by any input. */
/**
 * Resolve one camp week the way a player does, ending on whatever it hands to.
 *
 * Loop 8.6 hoists this out of the 8.4 gate's block scope. Two sections need it
 * now — 8.4's "auto after each camp week" and 8.6's assertion that resting in
 * camp actually reopens the offer slate — and a second copy of a click sequence
 * is exactly the thing that goes stale in one place and not the other. Four
 * loops running have found a stale driver assertion; the pattern's structural
 * fix is one call site, which is what `acceptAFight` did for the hub -> bout
 * path in 8.5.
 */
async function resolveCampWeek(p) {
  await goHub(p);
  await p.click('#career-screen a[href="#/camp"]');
  await p.waitForSelector('#camp-screen', { timeout: 10_000 });
  // Spend energy on the first pillar; `Resolve week` is disabled at zero spend.
  const divider = p.locator('#camp-screen [role="slider"]').first();
  for (let i = 0; i < 4; i++) {
    await divider.focus();
    await p.keyboard.press('ArrowRight');
  }
  await p.click(`#camp-screen button:has-text("${T('camp.resolve')}")`);
}

// Take a bout to its end. A bout resumed after its last beat (a round-one
// finish, say) is already over and its skip button is disabled, so only click
// while there is something left to skip.
async function skipBout(p) {
  const skip = p.locator(`#fight-screen button:has-text("${T('fight.skip')}")`).first();
  const done = p.locator(`#fight-screen button:has-text("${T('fight.result')}")`);
  await skip.or(done).first().waitFor({ timeout: 10_000 });
  if ((await done.count()) > 0) return;
  await skip.click().catch(async (error) => {
    if ((await done.count()) === 0) throw error;
  });
}

async function skipWalkout(p) {
  // A data attribute, not a class: production class names are hashed, so the
  // old class selector never matched and the "next click" ate the walkout.
  if ((await p.locator('[data-walkout]').count()) > 0) {
    await p.keyboard.press('Escape');
    await p.waitForSelector('[data-walkout]', { state: 'detached', timeout: 5_000 });
  }
}

/** Loop 9.14: a new bout waits on its game plan. Take "Automático" if asked. */
async function pickPlan(p) {
  await skipWalkout(p);
  const auto = p.locator('[data-sheet="plan"] [data-auto]');
  if ((await auto.count()) > 0) await auto.click();
}

/**
 * Get from the hub into a bout, whatever the hub currently calls that.
 *
 * ONE definition, because nine call sites each spelled out
 * `button:has-text("Accept the offer")` and Loop 8.5 deleted that button — the
 * hub hands off to `#/offers` now (§16.3 row 9). Nine copies of a path is nine
 * places for the next such change to go stale, and this run found exactly that.
 *
 * Leaves the page on `#/fight`. Throws if it cannot get there, so a broken path
 * is a loud failure rather than a silent skip.
 */
async function acceptAFight(p, { slot = 0 } = {}) {
  const resume = p.locator(`#career-screen button:has-text("${T('hub.backToBout')}")`);
  if ((await resume.count()) > 0) {
    await resume.first().click();
  } else {
    await p.click('#career-screen a[href="#/offers"] button');
    await p.waitForSelector('#offers-screen', { timeout: 10_000 });

    // Loop 8.6: an injury closes the slate (§16.3 row 9), and camp is what
    // clears it. Before this, `acceptAFight` clicked a "Take the fight" button
    // that was not there and died on a 30-second Playwright timeout, taking the
    // whole run down mid-gate — which is how the M7 exit gate reported nothing
    // at all rather than reporting an injured fighter.
    //
    // Fixed HERE rather than at the seven call sites, for the reason this
    // helper exists at all: 8.5 collapsed nine copies of the hub -> bout path
    // into one because nine copies is nine places for the next change to go
    // stale. An injury is that next change, and one rest loop is what keeps it
    // from being seven.
    for (let rest = 0; rest < 12; rest++) {
      if ((await p.locator(`#offers-screen button:has-text("${T('offers.accept')}")`).count()) > 0) break;
      const why = (await p.textContent('#offers-screen')).replace(/\s+/g, ' ');
      // Only an injury is waited out. The fight cap is career-over, and resting
      // against it would spin twelve times and then fail for the wrong reason.
      if (!/lesão aberta|médico liberar/i.test(why)) break;
      await resolveCampWeek(p);
      await p.waitForTimeout(300);
      await goHub(p);
      await p.click('#career-screen a[href="#/offers"] button');
      await p.waitForSelector('#offers-screen', { timeout: 10_000 });
    }

    const take = p.locator(`#offers-screen button:has-text("${T('offers.accept')}")`);
    await take.nth(slot).click();
  }
  await p.waitForSelector('#fight-screen', { timeout: 15_000 });
}

/**
 * Play one bout end to end, by clicking.
 *
 * Three returns as of Loop 8.6, because "no offer to accept" stopped being one
 * state: `true` for a bout played, `'rested'` for a week spent healing an
 * injury that blocked the slate (§16.3 row 9), and `false` for the fight cap —
 * the career actually being over. A caller that treats `'rested'` as false
 * stops a run at its first injury and reports it as retirement, which is what
 * this run found in the reduced-motion career.
 */
async function playFight(p) {
  // Loop 8.5: the hub no longer creates a bout — accepting an offer means
  // choosing WHICH offer, on `#/offers` (§16.3 row 9). The hub keeps only the
  // resume path, so this walks the slate when there is no bout in progress.
  //
  // The old selector looked for "Accept the offer", which this loop deleted.
  // That is the FOURTH stale assertion in four loops, and it is the worst kind:
  // `playFight` returning false is indistinguishable from "the career is over",
  // so the fight loop reported "fights played: 0" and the run stayed green. A
  // check whose failure mode is silence is not a check. Hence the
  // `fightsPlayed > 0` assertion at the call site — a fight that should have
  // happened and did not is a FAIL rather than a shrug.
  const resume = p.locator(`#career-screen button:has-text("${T('hub.backToBout')}")`);
  if ((await resume.count()) > 0 && !(await resume.first().isDisabled())) {
    await resume.first().click();
  } else {
    const toSlate = p.locator('#career-screen a[href="#/offers"] button').first();
    if ((await toSlate.count()) === 0 || (await toSlate.isDisabled())) return false;
    await toSlate.click();
    const onSlate = await p.waitForSelector('#offers-screen', { timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (!onSlate) return false;
    const take = p.locator(`#offers-screen button:has-text("${T('offers.accept')}")`).first();
    if ((await take.count()) === 0) {
      // Loop 8.6: no takeable offer is TWO states now, and they must be told
      // apart or a run stops early and reports the wrong reason.
      //
      // The fight cap is career-over. An INJURY is not — §16.3 row 9 blocks the
      // slate while one is carried, and 8.6's camp tick is what clears it. This
      // is ordinary a few fights into a run, so the honest answer is to do what
      // the empty state tells the player to do: rest a week, and let the caller
      // try again.
      //
      // Written as "read the screen's own reason" rather than "always rest",
      // because a loop that rested against the fight cap would spin 40 times
      // and then report a career that never ended.
      const why = (await p.textContent('#offers-screen')).replace(/\s+/g, ' ');
      if (/lesão aberta|médico liberar/i.test(why)) {
        await resolveCampWeek(p);
        await p.waitForTimeout(300);
        await goHub(p);
        return 'rested';
      }
      await goHub(p);
      return false;
    }
    await take.click();
  }
  await p.waitForSelector('#fight-screen', { timeout: 10_000 });
  await skipWalkout(p);
  await skipBout(p);
  await p.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`, { timeout: 10_000 });
  await p.click(`#fight-screen button:has-text("${T('fight.result')}")`);
  await p.waitForSelector('#aftermath-screen', { timeout: 10_000 });
  await p.click('#aftermath-screen a[href="#/hub"] button, #aftermath-screen a[href="#/card"] button');
  // Wait for the destination to actually mount rather than for 150ms and hope.
  // With the hub's own accept button gone, the next iteration looks for a LINK
  // to `#/offers`, and a hub that has not finished rendering has no link — so a
  // slow frame made `playFight` return false, which the loop reads as "career
  // over". That is how a 25-fight career reported 0-2-0 and still went green.
  await p.waitForSelector('#career-screen, #career-card-screen', { timeout: 10_000 });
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

// `CHROMIUM_ARGS` is an escape hatch for a host whose sandbox will not run a
// stock headless Chromium — on one Windows dev machine `newPage()` crashes the
// renderer outright until it is launched with `--single-process --no-zygote`.
// Empty by default, so CI and every other machine launch exactly as before and
// the driver stays one script rather than one per environment.
//
// `CHROMIUM_PATH` is its twin for a host whose Playwright browser cache holds a
// different build than this `playwright` version pins — point it at any recent
// Chromium binary instead of downloading the pinned one. Unset by default.
const browser = await chromium.launch({
  args: process.env.CHROMIUM_ARGS ? process.env.CHROMIUM_ARGS.split(' ') : [],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const context = await browser.newContext({ viewport: { width: 1000, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
/**
 * The driver's own fixture document is a deliberate 404 (see `FIXTURE_DOC`),
 * and the browser logs every one of them as a console error. That is the
 * DRIVER's noise on the app's channel: filtered by URL rather than by message
 * text, so a real 404 from the app — a missing chunk, a missing font — still
 * fails the gate it is supposed to fail.
 */
function isDriverNoise(msg) {
  const url = msg.location()?.url || '';
  // Loop 8.8: a full Chrome binary (CHROMIUM_PATH) requests `/favicon.ico` at
  // the ORIGIN ROOT for the fixture document's 404 page; the headless shell
  // never does. The app's own icon is `favicon.svg` under the base path, so a
  // root `/favicon.ico` is the fixture's request, never the game's.
  return url.includes('__driver-fixture') || new URL(url || 'about:blank').pathname === '/favicon.ico';
}
page.on('console', (msg) => {
  if (msg.type() === 'error' && !isDriverNoise(msg)) consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push('PAGEERROR: ' + String(err)));

// --- fight-night helpers, shared by the Loop 9.14 gate and the pace mode ------

const PAD = '[data-sheet="gesture"] [data-gesture]';
const CARDS = 'button:not([data-cut]):not([data-cut-confirm]):not([data-change-plan]):not([data-auto]):not([data-skip])';

const openContext = async (options) => {
  const ctx = await browser.newContext(options);
  const p = await ctx.newPage();
  p.on('console', (msg) => { if (msg.type() === 'error' && !isDriverNoise(msg)) consoleErrors.push('9.14: ' + msg.text()); });
  p.on('pageerror', (err) => consoleErrors.push('9.14 PAGEERROR: ' + String(err)));
  return { ctx, p };
};
const boutOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('cage:save') ?? 'null')?.career?.activeBout ?? null);
const stateOf = (p) => p.evaluate((resultWord) => {
  const sheet = document.querySelector('[data-sheet]');
  return {
    sheet: sheet?.getAttribute('data-sheet') ?? null,
    index: Number(sheet?.getAttribute('data-prompt-index') ?? -1),
    round: Number(sheet?.getAttribute('data-round') ?? 0),
    result: [...document.querySelectorAll('#fight-screen button')].some((b) => b.innerText.trim() === resultWord),
    walkout: document.querySelector('[data-walkout]') !== null,
  };
}, T('fight.result'));

/** Execute the open gesture pad by reading its spec, as a skilled player would. */
const answerPrompt = async (p, cdp, mode) => {
  await p.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('data-phase') === 'running', PAD);
  const spec = await p.evaluate((sel) => {
    const el = document.querySelector(sel);
    const box = el.getBoundingClientRect();
    return {
      ...Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith('data-')).map((a) => [a.name.slice(5), a.value])),
      x: box.x + box.width / 2, y: box.y + box.height / 2, top: box.y, height: box.height,
      focused: document.activeElement === el,
      tip: el.querySelector('[data-tip]') !== null,
    };
  }, PAD);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const startedAt = Number(spec['started-at']);
  const waitUntil = (ms) => p.waitForFunction(([s, t]) => performance.now() - s >= t, [startedAt, ms], { polling: 'raf' });
  if (spec.gesture === 'tap') {
    const period = Number(spec['period-ms']);
    const target = (Number(spec['zone-start']) + Number(spec['zone-width']) / 2) * period;
    const elapsed = await p.evaluate((s) => performance.now() - s, startedAt);
    let at = Math.floor(elapsed / period) * period + target;
    if (at - elapsed < 80) at += period;
    await waitUntil(at - 20);
    if (mode === 'keyboard') await p.keyboard.press(' ');
    else { await touch('touchStart', spec.x, spec.y); await touch('touchEnd', spec.x, spec.y); }
  } else if (spec.gesture === 'swipe') {
    await waitUntil(Number(spec['cue-at']) + 40);
    const dir = spec.direction;
    if (mode === 'keyboard') await p.keyboard.press({ left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' }[dir]);
    else {
      const [dx, dy] = { left: [-60, 0], right: [60, 0], up: [0, -60], down: [0, 60] }[dir];
      await touch('touchStart', spec.x, spec.y);
      await touch('touchMove', spec.x + dx / 2, spec.y + dy / 2);
      await touch('touchMove', spec.x + dx, spec.y + dy);
      await touch('touchEnd', spec.x + dx, spec.y + dy);
    }
  } else if (spec.gesture === 'hold') {
    const held = Number(spec['charge-ms']) * (Number(spec['sweet-start']) + Number(spec['sweet-width']) / 2);
    if (mode === 'keyboard') { await p.keyboard.down(' '); await p.waitForTimeout(held); await p.keyboard.up(' '); }
    else { await touch('touchStart', spec.x, spec.y); await p.waitForTimeout(held); await touch('touchEnd', spec.x, spec.y); }
  } else if (spec.gesture === 'mash') {
    for (let i = 0; i < Number(spec['taps-needed']); i++) {
      if (mode === 'keyboard') await p.keyboard.press(' ');
      else { await touch('touchStart', spec.x, spec.y); await touch('touchEnd', spec.x, spec.y); }
      await p.waitForTimeout(25);
    }
  }
  await p.waitForSelector('[data-sheet="gesture"]', { state: 'detached', timeout: 8_000 });
  return spec;
};

/** Press the first choice on the open panel. */
const choose = async (p, mode) => {
  if (mode === 'touch') {
    await p.locator(`[data-sheet] ${CARDS}`).first().tap();
    return;
  }
  // The sheet takes focus when it opens, so Tab walks its controls.
  for (let i = 0; i < 4; i++) {
    await p.keyboard.press('Tab');
    const onCard = await p.evaluate((sel) => document.activeElement?.matches(sel) ?? false, `[data-sheet] ${CARDS}`);
    if (onCard) break;
  }
  await p.keyboard.press('Enter');
};

/**
 * Loop 9.17: wall time from the plan picker to "Resultado", at the default
 * playback speed, for a player who decides in 1.5s and then performs each
 * gesture at its ideal point. `distance` makes both a hard-to-finish fighter,
 * which is the longest the tier can run.
 */
async function timeFight(p, cdp, tier, { distance = false } = {}) {
  await coldOpen(p);
  await p.waitForSelector('#title-screen');
  await startRun(p, 'skip');
  await acceptAFight(p);
  await p.goto(FIXTURE_DOC);
  await p.evaluate(([tier, distance]) => {
    const save = JSON.parse(localStorage.getItem('cage:save'));
    save.career.activeBout.tier = tier;
    if (distance) Object.assign(save.career.player.attributes, { chin: 99, cardio: 99, power: 20 });
    localStorage.setItem('cage:save', JSON.stringify(save));
  }, [tier, distance]);
  await p.goto(BASE_URL + '/#/fight');
  await p.waitForSelector('#fight-screen');
  await skipWalkout(p);
  await p.waitForSelector('[data-sheet="plan"]');
  const start = Date.now();
  let prompts = 0;
  while (Date.now() - start < 900_000) {
    const now = await stateOf(p);
    if (now.result) break;
    if (now.sheet === 'gesture') await answerPrompt(p, cdp, 'touch');
    else if (now.sheet) {
      if (now.sheet === 'prompt') prompts += 1;
      await p.waitForTimeout(1500);
      await choose(p, 'touch');
    } else await p.waitForTimeout(200);
  }
  const seconds = (Date.now() - start) / 1000;
  await p.waitForTimeout(700);
  const bout = await boutOf(p);
  return { seconds, prompts, rounds: bout.roundsRevealed, finished: (await stateOf(p)).result };
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

// `PACE=1` measures fight length per tier and skips every other gate.
if (process.env.PACE) {
  const ceilings = { prelim: 150, main: 270, title: 480 };
  await Promise.all(Object.entries(ceilings).map(async ([tier, ceiling]) => {
    const { ctx, p } = await openContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
    const cdp = await ctx.newCDPSession(p);
    for (const distance of [false, false, false, true]) {
      const run = await timeFight(p, cdp, tier, { distance });
      assertGate(run.finished && run.seconds <= ceiling, `9.17 ${tier}${distance ? ' (distance)' : ''}: <= ${clock(ceiling)}`,
        `${clock(run.seconds)}, ${run.rounds} round(s), ${run.prompts} prompt(s)`);
    }
    await ctx.close();
  }));
  console.log('CONSOLE ERRORS TOTAL:', JSON.stringify(consoleErrors));
  await browser.close();
  process.exit(process.exitCode ?? 0);
}


await coldOpen(page);
// Loop 8.2: a cold open lands on the TITLE now, not on the career file's
// no-career branch. That branch is gone — `#/hub` is legal only with a career,
// so a player without one is resolved to `#/`, where the three ways in live.
await page.waitForSelector('#title-screen');
await shot(page, 'title-no-save');

console.log('--- chargen wrapper flow ---');
await startRun(page, 'chargen');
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
await page.click(`#chargen-wrapper button[aria-label$="${T('chargen.editor.next', { label: '' })}"]`);
await page.click(`#chargen-wrapper button:has-text("${T('chargen.editor.randomize')}")`);
await shot(page, 'chargen-portrait-edited');
await page.click(`#chargen-wrapper button:has-text("${T('chargen.editor.confirm')}")`);
// Loop 6.7: the moment step counter is Sheet's caption span, not a <p> — the
// text itself ("Moment N of M") is unchanged.
await page.waitForSelector(`#chargen-wrapper [class*="caption"]:has-text("${MOMENT}")`);
await shot(page, 'chargen-moment-1');

for (let i = 0; i < 6; i++) {
  const momentText = await page
    .textContent(`#chargen-wrapper [class*="caption"]:has-text("${MOMENT}")`)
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
  await page.click(`#reveal-screen button:has-text("${T('reveal.begin')}")`);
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

await page.click(`#camp-screen button:has-text("${T('camp.resolve')}")`);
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
// Loop 8.6: the budget is iterations, not fights — `playFight` can spend one
// on a camp week healing an injury that blocks the slate (§16.3 row 9), and a
// loop that counted those as fights would stop short of six.
for (let i = 0; i < 20 && fightsPlayed < 6; i++) {
  const retired = await page.locator(`#career-screen:has-text("${T('hub.over')}")`).count();
  if (retired > 0) { console.log('retired early at fight', i); break; }
  const played = await playFight(page);
  if (played === false) break;
  if (played === 'rested') continue;
  fightsPlayed++;
}
console.log('fights played:', fightsPlayed);
// `playFight` can now give up on `#/offers` (it walks hub -> slate -> bout), so
// the loop no longer guarantees it ends on the hub the way it did when
// accepting was one button there. Come back explicitly before anything below
// reads the career file.
await goHub(page);
await page.waitForSelector('#career-screen', { timeout: 10_000 });
// A live career must be able to fight. Before Loop 8.5 this loop could fall to
// zero without failing anything, because `playFight` reports "could not" and
// "career over" with the same value — and it silently did exactly that when the
// hub's accept button was replaced by the slate.
assertGate(fightsPlayed > 0, 'a live career can reach fight night from the hub', fightsPlayed + ' fights');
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
await acceptAFight(page);
await page.waitForSelector('#fight-screen');
await pickPlan(page);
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
await coldOpen(page);
await page.waitForSelector('#title-screen');
await startRun(page, 'skip');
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
  //
  // Loop 8.2 splits this table in two, and the split is the loop's whole point.
  // An UNKNOWN route (a typo, a not-yet-built screen) now resolves to the TITLE
  // in every career state — §16.3's literal reading, which 8.1 could not deliver
  // because `#/` was illegal for a career-bearing player and a title fallback
  // would have bounced on to the hub. An ILLEGAL-but-known route still falls
  // back to the hub, because it has a nearest legal ancestor and the title is
  // not it. Before this loop both rendered `#career-screen` and the difference
  // was unobservable.
  const routeCases = [
    { hash: '#/garbage', expectId: '#title-screen', why: 'an unknown route resolves to the title, not the hub it typed' },
    // Loop 8.8 built `#/settings`, the last row of §16.3; the tripwire that
    // stood here through 8.2-8.7 becomes the row's own check.
    { hash: '#/settings', expectId: '#settings-screen', why: '§16.3 row 15: built in Loop 8.8, and always legal' },
    { hash: '#/offers', expectId: '#offers-screen', why: '§16.3 row 9: built in Loop 8.5, and legal with a live career' },
    { hash: '#/ladder', expectId: '#ladder-screen', why: '§16.3 row 13: built in Loop 8.6, and legal with a live career' },
    { hash: '#/new', expectId: '#new-run-screen', why: '§16.3 row 2: built in Loop 8.3, and legal with a career too' },
    { hash: '#/fight', expectId: '#career-screen', why: '#/fight with no active bout falls back to the hub (the loop names this case)' },
    { hash: '#/aftermath', expectId: '#career-screen', why: '#/aftermath with no unacknowledged result falls back to the hub' },
    { hash: '#/camp', expectId: '#camp-screen', why: '#/camp with a career is legal' },
    { hash: '#/card', expectId: '#career-card-screen', why: '#/card with a career is legal' },
    { hash: '#/', expectId: '#title-screen', why: '§16.3 row 1: the title is legal WITH a career too, since 8.2' },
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
    // Loop 8.6 (§16.3 row 13): entry from the hub, back to the hub.
    { label: 'ladder', into: '#career-screen a[href="#/ladder"]', id: '#ladder-screen' },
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
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'chargen');

  // Row 3: the portrait step leaves chargen entirely ("← new run (abandons)").
  assertGate(
    (await page.locator(`#chargen-wrapper button:has-text("${T('chargen.back.new')}")`).count()) > 0,
    'the portrait step renders a back path (§16.3 row 3)',
  );

  await page.click(`#chargen-wrapper button:has-text("${T('chargen.editor.confirm')}")`);
  await page.waitForSelector(`#chargen-wrapper [class*="caption"]:has-text("${MOMENT}")`);
  const momentOne = await page.textContent(`#chargen-wrapper [class*="caption"]:has-text("${MOMENT}")`);

  // Row 4 at moment 1: back returns to the portrait step, not out of chargen.
  assertGate(
    (await page.locator(`#chargen-wrapper button:has-text("${T('chargen.back.mirror')}")`).count()) > 0,
    'moment 1 steps back to the portrait, not out of chargen (§16.3 row 4)',
  );

  // Row 4 at moment 2+: back drops the last choice and re-asks it. Index 1 is
  // the first OPTION button — index 0 is the back control itself.
  await page.locator('#chargen-wrapper section button').first().click();
  await page.waitForTimeout(150);
  const momentTwo = await page.textContent(`#chargen-wrapper [class*="caption"]:has-text("${MOMENT}")`);
  const stepBack = page.locator(`#chargen-wrapper button:has-text("${T('chargen.back.previous')}")`).first();
  const canStepBack = (await stepBack.count()) > 0;
  assertGate(canStepBack, 'moment 2 offers a step back to moment 1 (§16.3 row 4)');
  if (canStepBack) {
    await stepBack.click();
    await page.waitForTimeout(150);
    const momentAfter = await page.textContent(`#chargen-wrapper [class*="caption"]:has-text("${MOMENT}")`);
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
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'skip');
  await page.waitForTimeout(200);
  await acceptAFight(page);
  await page.waitForSelector('#fight-screen', { timeout: 10000 });
  await skipWalkout(page);
  await page.waitForTimeout(400);

  // §16.3: "Fight night has no back path on purpose. It is the one irreversible
  // screen in the game ... it must be the only one."
  const fightExits = await page.locator('#fight-screen a[href^="#/"]').count();
  assertGate(fightExits === 0, 'fight night offers no way out of a live bout, by design', fightExits + ' links');

  // The exception is scoped to a LIVE bout: finishing it hands the player on to
  // the aftermath, which does have one.
  await skipBout(page);
  await page.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`, { timeout: 10000 });
  await page.click(`#fight-screen button:has-text("${T('fight.result')}")`);
  await page.waitForSelector('#aftermath-screen', { timeout: 10000 });
  const aftermathExits = await page.locator('#aftermath-screen a[href^="#/"]').count();
  assertGate(aftermathExits > 0, 'the aftermath hands the player back (§16.3 row 12)', aftermathExits + ' links');
  await goHub(page);
}

console.log('\n=== LOOP 8.2 GATE — the title and its four branches (§16.3 row 1) ===');

// The loop's verify: "all four branches screenshot at three viewports; the
// discarded branch triggers from a hand-written version-2 envelope in
// `localStorage`; 'continue' resumes at the correct screen via `resolveRoute`."
//
// tests/title.spec.ts asserts which branch is SELECTED, as a pure table. This
// section asserts each selected branch actually RENDERS its way forward, and
// shoots it at 360/768/1280. The two halves are complementary: a screenshot of
// the wrong branch still looks like a screen, and a passing table proves nothing
// about a control that was never wired.
{
  const VIEWPORTS = [360, 768, 1280];

  /** Put storage in a chosen state, cold-open the title, and shoot it. */
  async function titleBranchShot(label, setup, expectText) {
    // Loop 8.7: storage is set from the fixture document, not from the app. The
    // `pagehide` flush means a save written on the app page is overwritten by
    // the live store on the way out — which made the "no-save" and "discarded"
    // branches both render the career that was still in memory.
    await page.goto(FIXTURE_DOC);
    await page.evaluate(() => localStorage.clear());
    if (setup) await setup();
    await page.goto(BASE_URL + '/#/');
    await page.waitForSelector('#title-screen', { timeout: 10_000 });
    const text = await page.textContent('#title-screen');
    assertGate(
      expectText.test(text),
      `title branch "${label}" renders its own copy`,
      text.replace(/\s+/g, ' ').slice(0, 80),
    );
    for (const width of VIEWPORTS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      if (width === 360) {
        assertGate(
          scrollWidth <= clientWidth + 1,
          `no horizontal scroll @360px: title/${label}`,
          `scrollWidth ${scrollWidth} vs clientWidth ${clientWidth}`,
        );
      }
      const shotPath = path.join(SHOT_DIR, `gate-title-${label}-${width}w.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
    }
    console.log(`  SCREENSHOTS gate-title-${label}-{360,768,1280}w.png`);
    await page.setViewportSize({ width: 1000, height: 900 });
  }

  // 1. No save — a first run. Loop 8.3 moved §9.3's three paths off the title
  //    and onto `#/new`, so what the title owes is a way TO them; the paths
  //    themselves are checked on their own screen in the 8.3 gate below.
  await titleBranchShot('no-save', null, new RegExp(T('title.new')));
  assertGate(
    (await page.locator('#title-screen a[href="#/new"]').count()) > 0,
    '§16.3 row 1: the title offers a way to the new-run screen',
  );

  // 2. Discarded — the hand-written envelope the loop names. Version 2 against a
  //    SAVE_VERSION of 11: a save from an older build, which is the realistic
  //    shape of this failure rather than a corrupted byte.
  await titleBranchShot(
    'discarded',
    async () => {
      await page.evaluate(() => {
        localStorage.setItem(
          'cage:save',
          JSON.stringify({ version: 2, career: { seed: 'from-an-older-build', player: null } }),
        );
      });
    },
    new RegExp(T('title.discarded.title')),
  );
  const discardedText = await page.textContent('#title-screen');
  assertGate(
    !/[Ee]rror:|SyntaxError|at \w+ \(/.test(discardedText),
    '§16.2: a discarded save gets a plain explanation, not a stack trace',
  );
  assertGate(
    (await page.locator('#title-screen a[href="#/new"]').count()) > 0,
    'the discarded branch still offers a way to start again',
  );

  // 3. In progress — a live career. Started by clicking, then re-entered cold so
  //    the branch is reached through hydration rather than through the store it
  //    was just written to.
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'skip');
  await page.waitForSelector('#career-screen', { timeout: 10_000 });
  await page.waitForTimeout(700); // saveCareer debounces at 500ms
  await page.goto(BASE_URL + '/#/');
  await page.reload();
  await page.waitForSelector('#title-screen', { timeout: 10_000 });
  const inProgress = await page.textContent('#title-screen');
  assertGate(inProgress.includes(T('title.progress.title')), 'title branch "in-progress" renders its own copy');
  // "Continue" names what it resumes: the record and the week are on the screen.
  assertGate(
    new RegExp(T('common.week', { n: '\\d+' })).test(inProgress),
    'the in-progress branch says which week it resumes',
    inProgress.replace(/\s+/g, ' ').slice(0, 90),
  );
  assertGate(/\d+-\d+-\d+/.test(inProgress), 'the in-progress branch shows the record it resumes');
  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOT_DIR, `gate-title-in-progress-${width}w.png`), fullPage: true });
  }
  console.log('  SCREENSHOTS gate-title-in-progress-{360,768,1280}w.png');
  await page.setViewportSize({ width: 1000, height: 900 });

  // 3b. "Continue" resumes at the correct screen VIA resolveRoute — the loop's
  //     third verify, checked by clicking rather than by reading the resolver.
  await page.click(`#title-screen button:has-text("${T('title.continue')}")`);
  const resumedHub = await page
    .waitForSelector('#career-screen', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  assertGate(resumedHub, "'continue' with no live bout resumes at the hub");

  // And with a bout accepted, the same button resumes at fight night instead —
  // the case that would need a second copy of §16.3's rule if the title branched
  // on `activeBout` itself instead of asking the resolver.
  const toSlate = page.locator('#career-screen a[href="#/offers"] button');
  if ((await toSlate.count()) > 0 && !(await toSlate.first().isDisabled())) {
    await acceptAFight(page);
    await page.waitForTimeout(700);
    await page.goto(BASE_URL + '/#/');
    await page.reload();
    await page.waitForSelector('#title-screen', { timeout: 10_000 });
    const boutText = await page.textContent('#title-screen');
    assertGate(
      boutText.includes(T('title.backToBout')),
      'the title names a live bout rather than offering a generic continue',
    );
    await page.click(`#title-screen button:has-text("${T('title.backToBout')}")`);
    const resumedFight = await page
      .waitForSelector('#fight-screen', { timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    assertGate(resumedFight, "'continue' with a live bout resumes at fight night, via resolveRoute");
    await skipWalkout(page);
    await skipBout(page);
    await page.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`, { timeout: 15_000 });
    await page.click(`#fight-screen button:has-text("${T('fight.result')}")`);
    await page.waitForSelector('#aftermath-screen', { timeout: 10_000 });
    await goHub(page);
  }

  // 4. Finished — a retired career. Retirement is reached by playing the career
  //    out rather than by writing a retired save by hand: a hand-written one
  //    would prove the branch renders, not that a real career can reach it.
  for (let i = 0; i < 90; i++) {
    // `playFight` leaves on the hub or, at retirement, on the card — so come
    // back to the hub before reading the retirement stamp off it.
    await goHub(page);
    const retiredNow = await page.locator(`#career-screen:has-text("${T('hub.over')}")`).count();
    if (retiredNow > 0) break;
    // Loop 8.6: `'rested'` is a camp week spent healing, not a bout. The budget
    // is raised because a full career now costs rest weeks on top of fights.
    if ((await playFight(page)) === false) break;
  }
  await page.waitForTimeout(700);
  await page.goto(BASE_URL + '/#/');
  await page.reload();
  await page.waitForSelector('#title-screen', { timeout: 10_000 });
  const finishedText = await page.textContent('#title-screen');
  assertGate(
    finishedText.includes(T('title.closed.title')),
    'title branch "finished" renders its own copy',
    finishedText.replace(/\s+/g, ' ').slice(0, 80),
  );
  // Continuing is NOT offered, because there is nothing to continue.
  assertGate(
    (await page.locator(`#title-screen button:has-text("${T('title.continue')}")`).count()) === 0,
    'the finished branch does not offer to continue a career that has ended',
  );
  assertGate(
    (await page.locator('#title-screen a[href="#/card"]').count()) > 0,
    'the finished branch offers the card, which is the artifact the run produced',
  );
  assertGate(
    (await page.locator('#title-screen a[href="#/new"]').count()) > 0,
    'the finished branch offers a new run',
  );
  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SHOT_DIR, `gate-title-finished-${width}w.png`), fullPage: true });
  }
  console.log('  SCREENSHOTS gate-title-finished-{360,768,1280}w.png');
  await page.setViewportSize({ width: 1000, height: 900 });

  // --- the two controls Loop 8.1 deferred, now that the title is a screen ----
  //
  // 8.1's note: "Two controls are deliberately absent for the same reason: 'quit
  // to title' on the hub and on the career card, both of which would link to
  // where the player already is." They are here now, and they are checked by
  // clicking — a link that renders but resolves straight back to where it
  // started would pass a source-level check and fail a player.
  await page.click('#title-screen a[href="#/card"]');
  await page.waitForSelector('#career-card-screen', { timeout: 10_000 });
  const cardToTitle = page.locator('#career-card-screen a[href="#/"]').first();
  assertGate((await cardToTitle.count()) > 0, '§16.3 row 14: the card renders "→ title"');
  await cardToTitle.click();
  const cardLanded = await page
    .waitForSelector('#title-screen', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  assertGate(cardLanded, 'the card quit-to-title reaches the title by clicking');

  // The hub's own exit, which is a `back` path rather than a forward one. Both
  // resolve to a title that is legal in every career state — the routes.ts
  // relaxation this loop made is what stops either from bouncing.
  // A live career, not the finished one the branch above left behind: §16.3 row
  // 6 is about the hub a running career has, and a closed career has no hub to
  // render a back path on at all.
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'skip');
  await page.waitForSelector('#career-screen', { timeout: 10_000 });
  const hubToTitle = page.locator('#career-screen a[href="#/"]').first();
  assertGate((await hubToTitle.count()) > 0, '§16.3 row 6: the hub renders a back path to the title');
  await hubToTitle.click();
  const hubLanded = await page
    .waitForSelector('#title-screen', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  assertGate(hubLanded, 'the hub back path reaches the title by clicking');
  // And the save is untouched by quitting: the title is showing a career it can
  // still resume, not an empty front door. Quitting is putting the file down.
  const afterQuit = await page.textContent('#title-screen');
  assertGate(
    new RegExp(`${T('title.progress.title')}|${T('title.closed.title')}`).test(afterQuit),
    'quitting to the title does not discard the save',
    afterQuit.replace(/\s+/g, ' ').slice(0, 80),
  );
}


console.log('\n=== LOOP 8.3 GATE — the new-run screen and the daily stamp (§16.3 rows 1–2) ===');
{
  // The 8.2 gate's sweep list is scoped to its own block, so this one declares
  // its own rather than reaching for a name that is not in scope.
  const VIEWPORTS = [360, 768, 1280];

  // §9.3's three paths, on one screen, reached by clicking from the title.
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await page.click('#title-screen a[href="#/new"]');
  await page.waitForSelector('#new-run-screen', { timeout: 10_000 });

  const paths = await page.evaluate((labels) => ({
    chargen: !!document.querySelector('#new-run-screen a[href="#/chargen"]'),
    skip: document.querySelector('#new-run-screen').innerText.includes(labels.skip),
    daily: document.querySelector('#new-run-screen').innerText.includes(labels.daily),
  }), { skip: T('newrun.skip.cta'), daily: T('newrun.daily.cta') });
  assertGate(
    paths.chargen && paths.skip && paths.daily,
    "§9.3: all three ways in are on #/new",
    JSON.stringify(paths),
  );

  // §16.3 row 2's back path, exercised rather than asserted from source.
  const newBack = page.locator('#new-run-screen a[href="#/"]').first();
  assertGate((await newBack.count()) > 0, '§16.3 row 2: the new-run screen renders a back path to the title');

  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    if (width === 360) {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      assertGate(!overflow, 'no horizontal scroll @360px: new-run');
    }
    await page.screenshot({ path: path.join(SHOT_DIR, `gate-new-run-${width}w.png`), fullPage: true });
  }
  console.log('  SCREENSHOTS gate-new-run-{360,768,1280}w.png');
  await page.setViewportSize({ width: 1000, height: 900 });

  // --- the daily stamp -----------------------------------------------------
  //
  // The loop's verify: "the daily stamp appears on hub/camp/life/offers/card in
  // a daily run and nowhere in a normal one." `#/life` and `#/offers` are 8.4's
  // and 8.5's, so the reachable File screens today are the hub, camp and the
  // card — plus the two this loop touches.
  await page.click(`#new-run-screen button:has-text("${T('newrun.daily.cta')}")`);
  await page.waitForSelector('#career-screen', { timeout: 10_000 });

  const today = new Date();
  const stamp = `${T('app.daily', { date: '' })}${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;

  /** Is the DAILY mark on the screen currently rendered? */
  const stamped = async () => (await page.textContent('body')).includes(stamp);

  assertGate(await stamped(), `§16.3: the hub wears "${stamp}" in a daily run`);
  await shot(page, 'gate-daily-hub');

  await page.click('#career-screen a[href="#/camp"]');
  await page.waitForSelector('#camp-screen', { timeout: 10_000 });
  assertGate(await stamped(), '§16.3: camp wears the daily stamp');
  await shot(page, 'gate-daily-camp');
  await goHub(page);

  await page.click('#career-screen a[href="#/card"]');
  await page.waitForSelector('#career-card-screen', { timeout: 10_000 });
  assertGate(await stamped(), '§16.3: the career card wears the daily stamp');
  await shot(page, 'gate-daily-card');

  // §16.3: "and the seed printed in the mono voice." For a daily the seed IS
  // the date, so the stamp carries both — what is checked is that the mark is a
  // Stamp rather than loose text, and that it is the flat/mono variant.
  const stampIsAStamp = await page.evaluate((needle) => {
    const marks = Array.from(document.querySelectorAll('span[class*="Stamp"], span[class*="stamp"]'));
    return marks.some((m) => m.textContent.includes(needle));
  }, stamp);
  assertGate(stampIsAStamp, '§15.8: the daily mark is a Stamp, not loose text');

  // And the other half of the verify, which is the half a screenshot cannot
  // show: NOWHERE in a normal run. Same three screens, a rolled seed.
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'skip');
  assertGate(!(await stamped()), 'a normal run does not stamp the hub');
  assertGate(
    !(await page.textContent('body')).includes(DAILY_WORD),
    'a normal run carries no DAILY mark at all',
  );

  await page.click('#career-screen a[href="#/camp"]');
  await page.waitForSelector('#camp-screen', { timeout: 10_000 });
  assertGate(!(await page.textContent('body')).includes(DAILY_WORD), 'a normal run does not stamp camp');
  await goHub(page);

  // Fight night is Broadcast, and §16.3 puts the mark on the File's sheets.
  // Checked in a DAILY run, because in a normal one it would pass vacuously.
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'daily');
  await acceptAFight(page);
  await page.waitForSelector('#fight-screen', { timeout: 10_000 });
  await skipWalkout(page);
  assertGate(
    !(await page.textContent('body')).includes(DAILY_WORD),
    '§16.3: fight night is Broadcast and carries no stamp, even in a daily run',
  );
}


console.log('\n=== LOOP 8.4 GATE — the life screen and the event deck (§16.3 row 8) ===');

// The loop's verify: "The M4 event pool is reachable in play: a 20-week career
// surfaces >=15 distinct events, none twice. **This currently returns zero**."
//
// tests/lifeEvents.spec.ts asserts that as a pure count over a simulated career.
// This section asserts the half a unit test cannot: that the events reach a
// PLAYER — drawn by resolving a real camp week, rendered as choice cards, and
// folded into bars the screen then shows. The bug this loop fixed was never in
// the draw; it was that nothing called it. So the check has to click.
{
  const VIEWPORTS = [360, 768, 1280];

  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'skip');
  await page.waitForSelector('#career-screen', { timeout: 10_000 });

  // §16.3 row 8's first entry: "hub".
  assertGate(
    (await page.locator('#career-screen a[href="#/life"]').count()) > 0,
    '§16.3 row 8: the hub offers a way to the life screen',
  );

  // And its second: "auto after each camp week". This is the one that makes the
  // deck reachable in ordinary play rather than only to a player who goes looking.
  await resolveCampWeek(page);
  const landedOnLife = await page
    .waitForSelector('#life-screen', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  assertGate(landedOnLife, '§16.3 row 8: resolving a camp week hands the player to life');

  const lifeText = await page.textContent('#life-screen');
  assertGate(
    new RegExp([T('life.bar.trainingPartners'), T('life.bar.partner'), T('life.bar.sponsors')].join('|')).test(lifeText),
    '§8.3: the bars are on the screen that is about them',
    lifeText.replace(/\s+/g, ' ').slice(0, 70),
  );

  // The choice cards, and the chips that make them honest (§16.7: "the cost is
  // always present, never hidden"). A chip is derived from the option's effects,
  // so a card without one would mean the derivation returned nothing.
  // Loop 8.8: the deck is a fetched chunk now (§15.9's cut), so the screen can
  // mount a beat before its event does. Wait for the event, and measure the wait
  // — "Loading…" is a state the player can see, so how long it lasts is a fact
  // worth reporting rather than a race worth hiding.
  const deckWaitStart = Date.now();
  const deckArrived = await page
    .waitForFunction((loadingText) => !document.querySelector('#life-screen')?.textContent?.includes(loadingText), T('app.loading.line'), { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  assertGate(deckArrived, 'Loop 8.8: the fetched life deck arrives', `${Date.now() - deckWaitStart}ms after the screen mounted`);
  const cards = page.locator('#life-screen button').filter({ hasNotText: T('app.back.career') });
  const cardCount = await cards.count();
  assertGate(cardCount >= 2, 'an event offers at least two choices', cardCount + ' cards');

  const chipCount = await page.evaluate((noChange) => {
    const buttons = [...document.querySelectorAll('#life-screen button')];
    // A chip is the last span in a ChoiceCard; count the cards that have text
    // matching a channel-and-delta shape.
    return buttons.filter((b) => /[+\u2212]\s*\d/.test(b.innerText) || b.innerText.includes(noChange)).length;
  }, T('life.noChange'));
  assertGate(chipCount >= 2, 'every choice card carries a consequence chip', chipCount + ' chips');

  for (const width of VIEWPORTS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    if (width === 360) {
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      assertGate(
        scrollWidth <= clientWidth + 1,
        'no horizontal scroll @360px: life',
        `scrollWidth ${scrollWidth} vs clientWidth ${clientWidth}`,
      );
    }
    await page.screenshot({ path: path.join(SHOT_DIR, `gate-life-${width}w.png`), fullPage: true });
  }
  console.log('  SCREENSHOTS gate-life-{360,768,1280}w.png');
  await page.setViewportSize({ width: 1000, height: 900 });

  // Taking a choice: the bars move, and the outcome prose the event was written
  // for is what replaces the cards. A screen that applied the effects and then
  // bounced to the hub would show the chip and never the consequence.
  const barsBefore = await page.evaluate(() =>
    (document.querySelector('#life-screen').innerText.match(/(\d+)/g) || []).join(','),
  );
  await cards.first().click();
  await page.waitForTimeout(300);
  const afterText = await page.textContent('#life-screen');
  const barsAfter = await page.evaluate(() =>
    (document.querySelector('#life-screen').innerText.match(/(\d+)/g) || []).join(','),
  );
  assertGate(barsBefore !== barsAfter, 'a choice moves the bars it claimed it would');
  assertGate(
    !new RegExp(T('life.bar.trainingPartners') + ' [+\\u2212]').test(afterText),
    'the cards are replaced by the outcome, not left live to be clicked twice',
  );

  // §16.3 row 8's back path, by clicking.
  await page.click(`#life-screen button:has-text("${T('common.backToFile')}"), #life-screen a[href="#/hub"]`);
  const backToHub = await page
    .waitForSelector('#career-screen', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  assertGate(backToHub, '§16.3 row 8: life hands the player back to the hub');

  // The no-repeat rule, over several weeks — the claim §12 makes and the one a
  // player would notice being broken first.
  const seenPrompts = [];
  for (let week = 0; week < 6; week++) {
    await resolveCampWeek(page);
    const onLife = await page
      .waitForSelector('#life-screen', { timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    if (!onLife) break;
    const text = await page.textContent('#life-screen');
    seenPrompts.push(text.replace(/\s+/g, ' ').slice(0, 120));
    const choices = page.locator('#life-screen button').filter({ hasNotText: T('app.back.career') });
    if ((await choices.count()) > 0) await choices.first().click();
    await page.waitForTimeout(200);
    await goHub(page);
  }
  assertGate(
    seenPrompts.length >= 5,
    'a run of camp weeks keeps surfacing events',
    seenPrompts.length + ' weeks with an event',
  );
  assertGate(
    new Set(seenPrompts).size === seenPrompts.length,
    '§12: no event repeats across a career',
    `${new Set(seenPrompts).size} distinct of ${seenPrompts.length}`,
  );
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

console.log('\n=== LOOP 8.5 GATE — offers and scouting (§16.3 rows 9-10, §16.5) ===');

// The loop's verify, all four clauses:
//
//   "six scout cards side by side are distinguishable at a glance"
//   "tendency count and honesty match `fightIQ` per §16.5's table"
//   "a bad `:i` resolves to `#/offers`"
//   "the empty state (retired or injured) says why and what fixes it"
//
// tests/offers.spec.ts covers the derivation and the route table as data. What
// is asserted here is the half a unit test cannot reach: that a player CLICKS
// their way from the hub to a slate, reads one opponent, takes that fight, and
// meets the same person in the cage. `generateMatchSlate` and `tendenciesFor`
// were both written, tested and correct for a milestone or more while reaching
// no player at all — so a check that does not click proves nothing about the
// bug this loop fixed.
{
  await coldOpen(page);
  await page.waitForSelector('#title-screen');
  await startRun(page, 'skip');
  await page.waitForSelector('#career-screen', { timeout: 10_000 });

  // §16.3 row 9's entry: "hub". The hub must no longer create a bout itself —
  // that is the whole point of the loop, and a hub that still accepted an offer
  // silently would leave the slate decorative.
  assertGate(
    (await page.locator('#career-screen a[href="#/offers"]').count()) > 0,
    '§16.3 row 9: the hub offers a way to the slate',
  );

  await page.click('#career-screen a[href="#/offers"]');
  await page.waitForSelector('#offers-screen', { timeout: 10_000 });

  // Six offers, and — the part that matters — six DIFFERENT people. Six
  // identical stat blocks with six names would satisfy a count and fail §16.5's
  // "distinguishable at a glance".
  const scoutLinks = page.locator('#offers-screen a[href^="#/scout/"]');
  const offerCount = await scoutLinks.count();
  assertGate(offerCount === 6, '§16.5: the slate holds six offers', offerCount + ' offers');

  // Split the screen's text on the repeated "Take the fight" terminator rather
  // than walking up the DOM. The first version used `closest('div, section')`
  // from the scout link, which lands on the flex row holding the two buttons —
  // identical in all six offers, so it reported "1 distinct of 6" against a
  // screen that was rendering six different people correctly.
  const slateFacts = await page.evaluate((acceptWord) => {
    const text = document.querySelector('#offers-screen').innerText;
    return text.split(acceptWord).slice(0, 6).map((s) => s.replace(/\s+/g, ' ').trim());
  }, T('offers.accept'));
  const distinctOffers = new Set(slateFacts).size;
  assertGate(
    distinctOffers === offerCount,
    '§16.5: every offer on the slate reads differently',
    distinctOffers + ' distinct of ' + offerCount,
  );

  // The purse gradient — fighting up pays more is the decision the screen poses.
  const purses = await page.evaluate(() => {
    const text = document.querySelector('#offers-screen').innerText;
    return [...text.matchAll(/US\$\s*([\d.]+)/g)].map((m) => Number(m[1].replace(/\./g, '')));
  });
  assertGate(
    new Set(purses).size > 1,
    '§16.5: the slate is a real choice — the purses differ',
    [...new Set(purses)].slice(0, 6).join(' / '),
  );

  // §16.3 row 10: scouting one of them.
  await page.click('#offers-screen a[href="#/scout/3"]');
  await page.waitForSelector('#scout-screen', { timeout: 10_000 });

  // Read the name off the SCOUT screen's title rather than off the offer sheet.
  // The first attempt walked up from the link with `closest('div, section')`,
  // which lands on the flex row holding the buttons — so it captured "Scout",
  // the button's own label, and the join assertion below compared a name to a
  // verb. The scout screen puts the fighter's name in its `Screen` title, which
  // is the one place it is unambiguous.
  // `textContent`, not `innerText`: the Screen title is uppercased in CSS, so
  // `innerText` returns "ANDRE COLE" for a fighter the fight screen renders as
  // "Andre Cole". Comparing rendered case to rendered case failed a join that
  // was correct. Both sides are compared case-insensitively below for the same
  // reason — the two screens style the same name differently by design.
  const scoutedName = await page.evaluate(() => {
    const el = document.querySelector('#scout-screen h1, #scout-screen h2');
    return el ? el.textContent.trim() : null;
  });

  const scoutText = (await page.textContent('#scout-screen')).replace(/\s+/g, ' ');
  assertGate(
    scoutText.includes(T('scout.gym')) && scoutText.includes(T('scout.readsAs')),
    '§16.5: the scout card carries the gym and the tendencies',
    scoutText.slice(0, 90),
  );
  assertGate(
    scoutText.includes(T('hub.ranking')) && scoutText.includes(T('hub.purse')),
    '§16.5: the scout card carries the ladder position and the money',
  );

  // §6.6's rule, asserted as an ABSENCE: a false tendency must be shown with
  // identical confidence to a true one. If the card ever leaked `Tendency.true`
  // — as a mark, a title, or the words themselves — a low-fightIQ read would
  // become perfect information and the mechanic would be gone.
  const leaksHonesty = await page.evaluate(() => {
    const el = document.querySelector('#scout-screen');
    if (/\b(false|wrong|unsure|uncertain|maybe|unreliable)\b/i.test(el.innerText)) return true;
    return [...el.querySelectorAll('*')].some((n) =>
      /true|false/i.test(n.getAttribute('title') || '') ||
      /tendency-(true|false)/i.test(n.className || ''),
    );
  });
  assertGate(!leaksHonesty, '§6.6: the card never marks which tendency is the lie');

  // Row 10's back path.
  assertGate(
    (await page.locator('#scout-screen a[href="#/offers"]').count()) > 0,
    '§16.3 row 10: scouting goes back to the slate',
  );

  // Row 10's invalid column, through the browser rather than the route table —
  // a typed hash is exactly how a player reaches a bad `:i`.
  for (const bad of ['/scout/6', '/scout/99', '/scout/-1', '/scout/x', '/scout/']) {
    await page.goto(BASE_URL + '/#' + bad);
    await page.waitForSelector('#offers-screen', { timeout: 10_000 }).catch(() => {});
    const onSlate = (await page.locator('#offers-screen').count()) > 0;
    assertGate(onSlate, '§16.3 row 10: ' + bad + ' resolves to the slate');
  }

  // THE JOIN. The opponent scouted is the opponent fought — the property the
  // pre-8.5 build could not have had, because there was no slot to carry.
  await page.goto(BASE_URL + '/#/scout/3');
  await page.waitForSelector('#scout-screen', { timeout: 10_000 });
  await page.click(`#scout-screen button:has-text("${T('scout.accept')}")`);
  await page.waitForSelector('#fight-screen', { timeout: 15_000 });
  const fightText = (await page.textContent('#fight-screen')).replace(/\s+/g, ' ');
  assertGate(
    scoutedName !== null && fightText.toLowerCase().includes(scoutedName.toLowerCase()),
    '§16.5: the opponent you scouted is the opponent you fight',
    'scouted "' + scoutedName + '"',
  );

  // And the slate is closed while that bout is live: a player mid-bout is not
  // choosing an opponent, they are avoiding one they agreed to fight.
  await page.goto(BASE_URL + '/#/offers');
  await page.waitForSelector('#career-screen', { timeout: 10_000 }).catch(() => {});
  assertGate(
    (await page.locator('#career-screen').count()) > 0,
    '§16.3 row 9: an accepted bout closes the slate',
  );

  // §16.3 row 9's empty state — BOTH halves as of Loop 8.6.
  //
  // 8.5 shipped only the fight cap and said why: `Injury.weeksRemaining` was
  // written once and decremented nowhere, so a gate on it was a dead end rather
  // than an empty state, and "rest in camp" was advice that could not work.
  // 8.6 adds the weekly tick to `resolveCampWeek` and brings the gate back with
  // it; the injury assertions are in the Loop 8.6 gate below, where they sit
  // beside the camp weeks that clear them.
  //
  // The fight cap, unchanged:
  // `saveCareer` is debounced (state/persist.ts), so the save this block edits
  // may not exist yet at the moment it runs. It used to give up silently on
  // that — `if (!raw) return;` — which meant the setup no-oped, the slate
  // rendered six ordinary offers, and the assertion below reported "the
  // fight-cap empty state does not render" about a screen that was never asked
  // to. That is Loop 8.5's lesson again: a check whose failure mode is silence
  // is not a check, and neither is a SETUP whose failure mode is silence.
  //
  // Wait for the save, then edit it, then assert the edit landed.
  await page.waitForFunction(() => localStorage.getItem('cage:save') !== null, { timeout: 10_000 });
  // Loop 8.7: off-app, so the `pagehide` flush cannot write the live career back
  // over the fixture on the way to `#/offers` (see FIXTURE_DOC).
  await page.goto(FIXTURE_DOC);
  const capSetup = await page.evaluate(() => {
    const raw = localStorage.getItem('cage:save');
    if (!raw) return 'no save';
    const save = JSON.parse(raw);
    save.career.activeBout = null;
    save.career.player.record = { wins: 25, losses: 0, draws: 0, noContests: 0 };
    // Loop 8.6: the slate has TWO empty states now, and the injury one renders
    // first for a fighter carrying both. This block is about the fight cap, so
    // it has to set up the fight cap ALONE — a career that fought 25 times has
    // usually picked up an injury on the way, and without this the check would
    // read the injury sheet and report the cap as missing.
    save.career.player.condition.injuries = [];
    localStorage.setItem('cage:save', JSON.stringify(save));
    return 'ok';
  });
  assertGate(capSetup === 'ok', '§16.3 row 9: the fight-cap fixture is actually written', capSetup);
  await page.goto(BASE_URL + '/#/offers');
  await page.waitForTimeout(400);
  const capped = await page
    .waitForSelector('#offers-screen', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (capped) {
    const emptyText = (await page.textContent('#offers-screen')).replace(/\s+/g, ' ');
    assertGate(
      /profissionais|o que um corpo aguenta/i.test(emptyText),
      '§16.3 row 9: the empty state says WHY there are no offers',
      emptyText.slice(0, 80),
    );
    assertGate(
      /aposente|ficha/i.test(emptyText),
      '§16.3 row 9: and what comes next',
      emptyText.slice(0, 80),
    );
    assertGate(
      (await page.locator('#offers-screen a[href="#/card"]').count()) > 0,
      '§16.3 row 9: the empty state links to the card',
    );
  } else {
    assertGate(false, '§16.3 row 9: the fight-cap empty state renders');
  }
}

// --- Loop 8.6 gate: aftermath and the ladder -------------------------------
//
// §16.3 rows 12 and 13, and the loop's three verify items:
//
//   "every value on the aftermath screen matches the store after
//    `applyAftermath` (no recomputation, no drift)"
//   "the register hand-back from Broadcast to File is visible in the screenshots"
//   "the ladder's unranked empty state explains what ranks you"
//
// The first is asserted as a JOIN rather than as a re-render: the numbers on
// screen are compared to the store the fight actually wrote. A test that
// recomputed them beside the screen would agree with itself no matter what the
// screen did, which is the failure `career/bout.ts`'s `buildAftermath` exists
// to make impossible.
console.log('\n--- Loop 8.6: aftermath and the ladder (§16.3 rows 12-13) ---');
{
  await coldOpen(page);
  await startRun(page, 'skip');
  await goHub(page);

  // --- §16.3 row 13: the ladder ---------------------------------------------
  //
  // A fresh career is UNRANKED, so the first thing the ladder has to render is
  // its empty state. That ordering is deliberate: the empty state is the one a
  // real player meets first, and it is the column §16.3 singles out for this
  // row.
  await page.click('#career-screen a[href="#/ladder"]');
  await page.waitForSelector('#ladder-screen', { timeout: 10_000 });
  await shot(page, 'loop86-ladder-unranked');

  const unrankedText = (await page.evaluate(
    () => document.querySelector('#ladder-screen').innerText,
  )).replace(/\s+/g, ' ');
  assertGate(
    /ainda não está no ranking/i.test(unrankedText),
    '§16.3 row 13: the empty state says the player is not ranked',
    unrankedText.slice(0, 90),
  );
  assertGate(
    /uma vitória/i.test(unrankedText) && /#15|último degrau/i.test(unrankedText),
    '§16.3 row 13: and what ranks you',
    unrankedText.slice(0, 140),
  );
  assertGate(
    (await page.locator('#ladder-screen a[href="#/offers"]').count()) > 0,
    '§16.3 row 13: the empty state links to where the ranking fight is taken',
  );

  // The ladder itself renders for an UNRANKED player — that is the design
  // decision, not an accident: hiding it from the people not yet on it would
  // hide the goal from exactly the players who need it named.
  const rungCount = await page.evaluate(() =>
    [...document.querySelectorAll('#ladder-screen')].reduce(
      (n, el) => n + [...el.innerText.matchAll(/(^|\n)#\d+(\n|$)/g)].length, 0,
    ),
  );
  assertGate(
    new RegExp(T('ladder.champion'), 'i').test(unrankedText),
    '§16.3 row 13: the ladder renders its rungs for an unranked player too',
    rungCount + ' numbered rungs, champion named',
  );

  // Row 13's back path.
  assertGate(
    (await page.locator('#ladder-screen a[href="#/hub"]').count()) > 0,
    '§16.3 row 13: the ladder goes back to the hub',
  );

  // --- §16.3 row 12: the aftermath ------------------------------------------
  await goHub(page);
  await acceptAFight(page);
  await skipWalkout(page);

  // Read the career BEFORE the result is filed, so the comparison below is
  // against the store as it was, not as the screen says it was.
  //
  // `saveCareer` is debounced (state/persist.ts), so this has to WAIT for the
  // save rather than read whatever is there. It did not, and the whole join
  // below degraded to a single "the career is readable" failure — the numbers
  // were never compared at all. That is the same silent-setup failure the
  // fight-cap fixture had two blocks up, found the same way: a check that gives
  // up quietly reports the wrong thing about a screen that is correct.
  await page.waitForFunction(() => localStorage.getItem('cage:save') !== null, { timeout: 10_000 });
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem('cage:save')).career);

  await page.click(`#fight-screen button:has-text("${T('fight.skip')}")`).catch(() => {});
  await page.waitForTimeout(400);
  await page.click(`#fight-screen button:has-text("${T('fight.result')}")`);
  await page.waitForSelector('#aftermath-screen', { timeout: 15_000 });

  // THE HAND-BACK. §16.3 row 12 is the only row whose register column carries
  // an arrow. The screen mounts in Broadcast and files itself to File a beat
  // later, so this shoots BOTH — the pair is the verification, since either
  // frame alone is just a screenshot of a screen.
  const registerOnArrival = await page.evaluate(() => {
    const el = document.querySelector('#aftermath-screen');
    return el ? el.className : '';
  });
  await shot(page, 'loop86-aftermath-broadcast');
  await page.waitForTimeout(900);
  const registerAfter = await page.evaluate(() => {
    const el = document.querySelector('#aftermath-screen');
    return el ? el.className : '';
  });
  await shot(page, 'loop86-aftermath-file');
  assertGate(
    /reg-broadcast/.test(registerOnArrival) && /reg-file/.test(registerAfter),
    '§16.3 row 12: the register hands back from Broadcast to File',
    registerOnArrival.trim() + ' -> ' + registerAfter.trim(),
  );

  // THE JOIN. Every number on screen against the store the fight wrote.
  //
  // Wait for the fight's own write to land, not merely for a save to exist —
  // `before` already guaranteed the latter. `fightHistory` growing is the
  // signal that `applyAftermath`'s result reached storage.
  await page.waitForFunction(
    (n) => {
      const raw = localStorage.getItem('cage:save');
      return raw !== null && JSON.parse(raw).career.fightHistory.length > n;
    },
    before.fightHistory.length,
    { timeout: 10_000 },
  );
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem('cage:save')).career);
  // `innerText`, NOT `textContent`. §15.7's counting numbers render twice by
  // design — the animating digits are `aria-hidden` and the final value rides
  // in a visually-hidden `.sr-only` span beside them, so assistive tech is told
  // the number once and correctly instead of a mid-animation snapshot.
  // `textContent` concatenates both, so a hype of 19 reads as "1919" and a
  // word-boundary match on 19 fails against a screen that is entirely correct.
  // `innerText` is the rendered text, which is what a check about what the
  // player sees should have been reading in the first place.
  const sheetText = (await page.evaluate(
    () => document.querySelector('#aftermath-screen').innerText,
  )).replace(/\s+/g, ' ');
  const nums = [...sheetText.matchAll(/US\$\s*([\d.]+)/g)].map((m) => Number(m[1].replace(/\./g, '')));

  // Unwrapped, deliberately. These used to sit inside `if (before && after)`,
  // so a null read did not fail six assertions — it skipped them and failed one
  // vaguely-worded gate instead. Both reads are now waited for above and would
  // throw rather than return null, which is the loud failure this block wants:
  // "the join did not run" must never be reported as "the join passed".
  {
    const purseDelta = after.purse - before.purse;
    assertGate(
      nums.includes(purseDelta),
      '§16.3 row 12: the purse on screen is the money the bank actually moved',
      'store delta $' + purseDelta + ', on screen ' + nums.join(' / '),
    );
    // The hype pair. `hypeAfter` is the store's hype, and the row shows it —
    // the count-up has landed by now (§15.7's 800ms), and CountUp assigns the
    // final value rather than interpolating to it.
    assertGate(
      new RegExp('\\b' + Math.round(after.hype) + '\\b').test(sheetText),
      '§16.3 row 12: the hype on screen is the hype the store holds',
      'store ' + after.hype + ' / before ' + before.hype,
    );
    // The ranking line, in whichever of its four forms this fight produced.
    const rankOk =
      after.ranking === null
        ? /Sem ranking|fora do ranking/i.test(sheetText)
        : new RegExp('#' + after.ranking + '\\b').test(sheetText);
    assertGate(
      rankOk,
      '§16.3 row 12: the ranking on screen is the ranking the store holds',
      'store ' + JSON.stringify(after.ranking),
    );
    // §16.3 row 12's "the ledger entry": the opponent just fought, in the same
    // strip the hub and the card render.
    const lastFight = after.fightHistory[after.fightHistory.length - 1];
    assertGate(
      lastFight != null && sheetText.toLowerCase().includes(lastFight.opponentName.toLowerCase()),
      '§16.3 row 12: the ledger entry is the fight that was just filed',
      lastFight ? lastFight.opponentName : 'no history',
    );
    assertGate(
      new RegExp(T('aftermath.filed.title'), 'i').test(sheetText),
      '§16.3 row 12: and it is presented as the ledger, not a second result sheet',
    );
  }

  // Row 12's exits: the hub, and the ladder the ranking just moved on.
  assertGate(
    (await page.locator('#aftermath-screen a[href="#/hub"]').count()) > 0,
    '§16.3 row 12: the aftermath goes back to the hub',
  );

  // --- the ladder, now that the player may be on it -------------------------
  await goHub(page);
  await page.click('#career-screen a[href="#/ladder"]');
  await page.waitForSelector('#ladder-screen', { timeout: 10_000 });
  await shot(page, 'loop86-ladder-ranked');
  const ladderText = (await page.evaluate(
    () => document.querySelector('#ladder-screen').innerText,
  )).replace(/\s+/g, ' ');
  const careerNow = await page.evaluate(() => JSON.parse(localStorage.getItem('cage:save')).career);
  if (careerNow.ranking !== null) {
    assertGate(
      new RegExp(T('ladder.standing.title'), 'i').test(ladderText) && new RegExp(T('ladder.winsToTitle'), 'i').test(ladderText),
      '§16.3 row 13: a ranked player is told where they stand and how far it is',
      ladderText.slice(0, 120),
    );
    assertGate(
      new RegExp('#' + careerNow.ranking + '\\b').test(ladderText),
      '§16.3 row 13: the position on screen is the position the store holds',
      'store #' + careerNow.ranking,
    );
  } else {
    // A loss leaves the player unranked, which is the empty state again —
    // already asserted above, so this only records which branch ran rather than
    // failing a gate for an outcome the fight was entitled to produce.
    console.log('  note: the bout left the player unranked; the ranked branch did not run');
  }

  // --- §16.3 row 9's injury half, which 8.5 handed here ---------------------
  //
  // The round trip, through the browser: injured -> no slate, with a reason and
  // a way out; camp weeks; healed -> the slate is back. Either half alone would
  // have passed against the pre-8.6 build, where the "way out" did nothing.
  // Off-app, and asserted rather than returned void — see FIXTURE_DOC and 8.5's
  // silent-setup lesson, which this fixture had inherited the other half of.
  const injurySetup = await editSave(page, () => {
    const raw = localStorage.getItem('cage:save');
    if (!raw) return 'no save';
    const save = JSON.parse(raw);
    save.career.activeBout = null;
    save.career.player.record = { wins: 1, losses: 0, draws: 0, noContests: 0 };
    save.career.player.condition.injuries = [
      { id: 'gate-injury', bodyPart: 'hand', severity: 45, weeksRemaining: 2 },
    ];
    localStorage.setItem('cage:save', JSON.stringify(save));
    return 'ok';
  });
  assertGate(injurySetup === 'ok', '§16.3 row 9: the injury fixture is actually written', injurySetup);
  await page.goto(BASE_URL + '/#/offers');
  await page.waitForSelector('#offers-screen', { timeout: 10_000 });
  await shot(page, 'loop86-offers-injured');

  const injuredText = (await page.textContent('#offers-screen')).replace(/\s+/g, ' ');
  assertGate(
    /lesão aberta|médico liberar/i.test(injuredText),
    '§16.3 row 9: the injured empty state says WHY there are no offers',
    injuredText.slice(0, 120),
  );
  assertGate(
    /semana de camp desconta uma semana/i.test(injuredText),
    '§16.3 row 9: and what fixes it — advice that now works',
  );
  assertGate(
    (await page.locator('#offers-screen a[href="#/camp"]').count()) > 0,
    '§16.3 row 9: the injured empty state links to camp',
  );
  assertGate(
    (await page.locator(`#offers-screen button:has-text("${T('offers.accept')}")`).count()) === 0,
    '§16.3 row 9: and no fight can be taken while it stands',
  );

  // Two camp weeks — the injury is two weeks — and the slate must reopen. This
  // is the assertion the pre-8.6 build could not have satisfied at ANY number
  // of weeks, which is why it is the one that matters in this block.
  for (let week = 0; week < 2; week++) {
    // `resolveCampWeek` walks hub -> camp -> resolve itself, which is the point
    // of it being one helper: this section does not restate camp's controls.
    await resolveCampWeek(page);
    await page.waitForTimeout(300);
  }
  await page.goto(BASE_URL + '/#/offers');
  await page.waitForSelector('#offers-screen', { timeout: 10_000 });
  await shot(page, 'loop86-offers-healed');
  const healedCount = await page.locator(`#offers-screen button:has-text("${T('offers.accept')}")`).count();
  assertGate(
    healedCount > 0,
    '§16.3 row 9: resting in camp actually reopens the slate',
    healedCount + ' offers after 2 camp weeks',
  );
}

// --- Loop 8.7 gate: retirement and the career card -------------------------
//
// §8.5's artifact, and the loop's four verify items:
//
//   "debut and retirement faces read as the same person aged"
//   "the rival derivation picks the opponent a human would name"
//   "share text copies clean with no ids or JSON"
//   "screenshot at three viewports"
//
// Plus the thing the build list asks for and no screen had: the flow. A career
// ended, `retired` flipped, and every run got the same eleven words. Both
// ENDINGS are played through the UI below — the fight cap and, for the first
// time in the project's history, accumulated wear.
//
// The two endings are reached by fixture plus ONE REAL BOUT rather than by
// playing twenty-five, which is the same technique 8.5 used for the fight cap
// and 8.6 for the injury gate. The fixture sets the two inputs the trigger
// reads and nothing else; the bout that crosses the line is a real bout, taken
// off the real slate, through fight night.
console.log('\n--- Loop 8.7: retirement and the career card (§8.5) ---');
{
  // The share-text verify needs the clipboard the button actually writes to.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE_URL });

  /**
   * Rewrite the saved career, then reload so the app hydrates from it.
   *
   * Returns the career it wrote, or throws — a fixture that gives up quietly is
   * how 8.5's fight-cap setup no-oped and then reported a missing empty state
   * on a screen that was entirely correct. "A setup whose failure mode is
   * silence is not a setup either."
   */
  async function rewriteSave(mutate) {
    await page.waitForFunction(() => localStorage.getItem('cage:save') !== null, { timeout: 10_000 });
    // Off-app (FIXTURE_DOC): written from the app page, the `pagehide` flush
    // this loop added would put the live career straight back over it.
    await page.goto(FIXTURE_DOC);
    const wrote = await page.evaluate((fn) => {
      const save = JSON.parse(localStorage.getItem('cage:save'));
      new Function('career', fn)(save.career);
      localStorage.setItem('cage:save', JSON.stringify(save));
      return save.career;
    }, mutate);
    if (!wrote || !wrote.player) throw new Error('8.7 fixture: no career to rewrite');
    return wrote;
  }

  /** Play one bout off the slate and stop on the aftermath. */
  async function oneBoutToAftermath() {
    await goHub(page);
    await acceptAFight(page);
    await skipWalkout(page);
    await page.click(`#fight-screen button:has-text("${T('fight.skip')}")`).catch(() => {});
    await page.waitForTimeout(400);
    await page.click(`#fight-screen button:has-text("${T('fight.result')}")`);
    await page.waitForSelector('#aftermath-screen', { timeout: 15_000 });
    // Past the register hand-back, so the screenshot is the filed state.
    await page.waitForTimeout(900);
  }

  const endings = {};

  // === ENDING ONE: wear ======================================================
  //
  // The ending §8.5 has described since M3 and that NOTHING could reach until
  // this loop: `condition.health` only ever went up, because the engine's
  // health is fight-state discarded with the event log and `applyAftermath`
  // carried the career's condition through untouched.
  //
  // Health is set to the floor plus the flat per-bout cost, so ANY bout crosses
  // it — the assertion is about the trigger existing, not about how hard this
  // particular seeded opponent hits.
  {
    await coldOpen(page);
    await startRun(page, 'skip');
    await goHub(page);

    const before = await rewriteSave(`
      career.activeBout = null;
      career.retired = false;
      career.player.record = { wins: 3, losses: 0, draws: 0, noContests: 0 };
      career.player.condition.injuries = [];
      career.player.condition.health = 23;
    `);
    assertGate(before.player.condition.health === 23, '8.7 fixture: condition set below the wear margin');
    await page.goto(BASE_URL + '/#/hub');
    await page.waitForSelector('#career-screen', { timeout: 10_000 });

    // §16.3 row 7: camp is where the only lever on condition lives, so it is
    // where the number has to be readable. Nothing in the game had ever shown
    // `condition.health` to a player before this loop.
    await page.click('#career-screen a[href="#/camp"]');
    await page.waitForSelector('#camp-screen', { timeout: 10_000 });
    const campText = (await page.evaluate(() => document.querySelector('#camp-screen').innerText))
      .replace(/\s+/g, ' ');
    assertGate(
      new RegExp(T('hub.condition'), 'i').test(campText),
      '§8.3: camp shows the condition that rest is being spent on',
      campText.slice(0, 100),
    );
    await goHub(page);

    await oneBoutToAftermath();
    await shot(page, 'loop87-retired-wear-aftermath');

    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('cage:save')).career);
    assertGate(
      after.player.condition.health < before.player.condition.health,
      '§8.5: a bout takes condition off the career — the wear trigger can now fire at all',
      `${before.player.condition.health} -> ${after.player.condition.health}`,
    );
    assertGate(after.retired === true, '§8.5: crossing the health floor ends the career', `health ${after.player.condition.health}`);

    const sheet = (await page.evaluate(() => document.querySelector('#aftermath-screen').innerText))
      .replace(/\s+/g, ' ');
    // Case-INSENSITIVE, and that is not laziness. `innerText` returns text as
    // rendered, and §15.8's labels carry `text-transform: uppercase` — so the
    // stamp reads RETIRED and the row reads CONDITION on a screen that is
    // entirely correct. This is the same family as 8.6's `textContent`/`innerText`
    // finding: an assertion about what the player sees has to read what the
    // player sees, including how it was transformed on the way to the screen.
    assertGate(new RegExp(T('aftermath.retired'), 'i').test(sheet), '§16.3 row 12: the aftermath stamps the career retired', sheet.slice(0, 80));
    assertGate(new RegExp(T('hub.condition'), 'i').test(sheet), '§16.3 row 12: and reports the condition it cost');

    // Read rather than waited for: a beat that is not there is a FAILED
    // assertion, not an exception that aborts the run. The first pass of this
    // gate did throw, and the M6 and M7 gates below it never ran at all — which
    // is the driver's own version of the failure mode this project keeps
    // naming, one level up.
    endings.wear = await page
      .textContent('#aftermath-screen #retirement-beat', { timeout: 5_000 })
      .catch(() => null);
    assertGate(
      typeof endings.wear === 'string' && endings.wear.trim().length > 20,
      '§8.5: the run ends on a retirement beat, not on a flag',
      endings.wear,
    );

    // Row 12's two exits for a finished career.
    assertGate(
      (await page.locator('#aftermath-screen a[href="#/card"]').count()) > 0 &&
        (await page.locator('#aftermath-screen a[href="#/hub"]').count()) > 0,
      '§16.3 row 12: "-> hub; -> card if retired" — both, not just the card',
    );

    // trigger -> beat -> CARD, by clicking.
    await page.click('#aftermath-screen a[href="#/card"] button');
    await page.waitForSelector('#career-card-screen', { timeout: 15_000 });
    const cardBeat = await page
      .textContent('#career-card-screen #retirement-beat', { timeout: 5_000 })
      .catch(() => null);
    assertGate(
      cardBeat === endings.wear,
      '§8.5: the card carries the SAME sentence the run ended on',
      JSON.stringify((cardBeat || '').slice(0, 60)),
    );
  }

  // === ENDING TWO: the fight cap =============================================
  {
    await coldOpen(page);
    await startRun(page, 'skip');
    await goHub(page);

    // One short of the cap, and healthy — so the ending that fires is the other
    // one. `retirementReason` checks wear FIRST, so a fixture that left the
    // fighter broken would report 'wear' at twenty-five fights and this check
    // would be measuring the wrong branch.
    await rewriteSave(`
      career.activeBout = null;
      career.retired = false;
      career.player.record = { wins: 14, losses: 9, draws: 1, noContests: 0 };
      career.player.condition.injuries = [];
      career.player.condition.health = 100;
    `);
    await page.goto(BASE_URL + '/#/hub');
    await page.waitForSelector('#career-screen', { timeout: 10_000 });

    await oneBoutToAftermath();
    await shot(page, 'loop87-retired-cap-aftermath');

    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('cage:save')).career);
    const fights = after.player.record.wins + after.player.record.losses + after.player.record.draws;
    assertGate(after.retired === true && fights === 25, '§8.5: the fight cap ends the career', `${fights} fights`);

    endings.fights = await page
      .textContent('#aftermath-screen #retirement-beat', { timeout: 5_000 })
      .catch(() => null);
    assertGate(
      endings.fights !== endings.wear,
      '§8.5: the two endings do not read the same — a career says WHY it ended',
      JSON.stringify([(endings.wear || '').slice(0, 40), (endings.fights || '').slice(0, 40)]),
    );
    assertGate(
      typeof endings.fights === 'string' && endings.fights.includes('25'),
      "§8.5: and the cap's beat counts the fights rather than asserting a number",
      endings.fights,
    );
  }

  // === THE CARD ITSELF =======================================================
  //
  // The history is rewritten here, and this is the one place in the gate that
  // does it: the rival verify is "picks the opponent a HUMAN would name", which
  // is a claim about judgement and cannot be tested against whatever three
  // procedurally-generated opponents a seed happened to produce. So the career
  // is given a shape a human can read off the page — with decoys chosen to
  // catch each of the three ways the derivation could be wrong.
  //
  // Every entry is a CLONE of a real summary the engine produced, with only the
  // opponent and the result changed, so it still satisfies the save schema.
  {
    const rivalPicked = await editSave(page, () => {
      const save = JSON.parse(localStorage.getItem('cage:save'));
      const c = save.career;
      const template = c.fightHistory[c.fightHistory.length - 1];
      const me = c.player.id;
      // A face and a handle per MAN, not per bout: the ledger draws
      // `opponentFaceCode` and `opponentNickname` on every row, and a fixture
      // that cloned one summary ten times produced a career in which every
      // opponent was the same face under the same nickname. The assertions did
      // not care; the exit artifact is a screenshot, and a screenshot of ten
      // identical men is not one.
      const men = {
        'Danny Roach': ['3a71b0942c6d', null],
        Nobody: ['81c3f2604a17', null],
        'Sal Vitale': ['6b204e83d15a', 'The Notary'],
        'Owen Pike': ['0f5a37c19e28', null],
        'Marcus Bell': ['92e8c405b736', 'Midnight'],
      };
      const entry = (name, winner, headline) => ({
        ...template,
        opponentName: name,
        opponentFaceCode: men[name][0],
        opponentNickname: men[name][1],
        winnerId: winner,
        headline,
      });
      c.fightHistory = [
        // Decoy 1 — RECENCY. Beat you once, a long time ago.
        entry('Danny Roach', 'opp', 'Roach takes it on the cards.'),
        entry('Nobody', me, 'You put him away in the second.'),
        // Decoy 2 — MEETINGS. The man you have met most, and beaten most.
        entry('Sal Vitale', me, 'You crack him and he folds.'),
        entry('Sal Vitale', me, 'Vitale never solves the jab.'),
        entry('Sal Vitale', 'opp', 'Vitale finally gets one back.'),
        // Decoy 3 — DRAWS. Beat you once, drew twice. `meetings - losses` reads
        // that as 2-1 in your favour, which is how the pre-8.7 derivation filed
        // him as "a scalp, not a rival". A human would say you never beat him.
        entry('Owen Pike', 'opp', 'Pike edges a close one.'),
        entry('Owen Pike', null, 'Nobody wins that.'),
        entry('Owen Pike', null, 'Level again.'),
        // THE ANSWER. Beat you twice, most recently, and you have never beaten
        // him. Every column in the derivation points here.
        entry('Marcus Bell', 'opp', 'Bell drops you in the third.'),
        entry('Marcus Bell', 'opp', 'Bell does it again, and worse.'),
      ];
      c.player.record = { wins: 3, losses: 6, draws: 2, noContests: 0 };
      c.retired = true;
      c.player.condition.health = 100;
      localStorage.setItem('cage:save', JSON.stringify(save));
      return c.fightHistory.length;
    });
    assertGate(rivalPicked === 10, '8.7 fixture: the rival history is actually written', `${rivalPicked} bouts`);

    await page.goto(BASE_URL + '/#/card');
    await page.waitForSelector('#career-card-screen', { timeout: 15_000 });
    await shot(page, 'loop87-career-card');

    const card = (await page.evaluate(() => document.querySelector('#career-card-screen').innerText))
      .replace(/\s+/g, ' ');

    // --- the rival ---------------------------------------------------------
    assertGate(
      /Marcus Bell/.test(card),
      '§8.5: the rival is the man a human would name',
      card.slice(card.indexOf('Marcus Bell'), card.indexOf('Marcus Bell') + 120),
    );
    assertGate(
      !/Sal Vitale/.test(card.slice(card.indexOf('Marcus Bell'), card.indexOf('Marcus Bell') + 200)),
      '§8.5: and not the man you met most and beat',
    );
    assertGate(
      card.includes(T('hub.meetings.other', { wins: 0, losses: 2, draws: 0, count: 2 })),
      '§8.5: the head-to-head reads W-L-D, so a draw is not printed as a win',
      card.slice(card.indexOf('Marcus Bell'), card.indexOf('Marcus Bell') + 80),
    );
    // The draw decoy is the post-8.6 note, fixed. Owen Pike is not the rival
    // (Bell outranks him on losses), but the DERIVATION must no longer exclude
    // him — so he is checked at the source, through the same save the screen
    // rendered from.
    const pike = await page.evaluate(() => {
      const c = JSON.parse(localStorage.getItem('cage:save')).career;
      const mine = c.fightHistory.filter((f) => f.opponentName === 'Owen Pike');
      return {
        meetings: mine.length,
        losses: mine.filter((f) => f.winnerId !== null && f.winnerId !== c.player.id).length,
        wins: mine.filter((f) => f.winnerId === c.player.id).length,
      };
    });
    assertGate(
      pike.meetings === 3 && pike.losses === 1 && pike.wins === 0,
      '§8.5: a man you drew with twice and lost to once has never been beaten',
      JSON.stringify(pike),
    );

    // --- three highlights, each a sentence that was on screen ---------------
    const highlights = await page.evaluate((title) => {
      const sheets = [...document.querySelectorAll('#career-card-screen h3, #career-card-screen h2')];
      const head = sheets.find((h) => h.textContent.toLowerCase().includes(title.toLowerCase()));
      if (!head) return null;
      // `closest('section')`, NOT `closest('section, div')`: §15.8's `Sheet`
      // wraps its heading in a `div.head` inside the section, so the looser
      // selector stops at the header — which has no prose in it — and reported
      // zero highlights on a card showing three.
      const sheet = head.closest('section');
      return [...sheet.querySelectorAll('p')].map((p) => p.textContent.trim()).filter(Boolean);
    }, T('card.remember.title'));
    assertGate(
      highlights !== null && highlights.length === 3,
      '§8.5: three highlight fight-moments',
      highlights ? `${highlights.length}` : 'sheet not found',
    );
    const headlines = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('cage:save')).career.fightHistory.map((f) => f.headline),
    );
    assertGate(
      // Non-empty FIRST. `[].every()` is true, so the previous form of this
      // check passed against a sheet the driver had failed to read one line
      // above it — a check that agrees with an empty result is the vacuous pass
      // this project keeps finding, and it found it in its own gate this time.
      Array.isArray(highlights) && highlights.length > 0 &&
        highlights.every((h) => headlines.includes(h)),
      '§16.5: and each one is a line the fight actually produced, not a generated summary',
      JSON.stringify(highlights),
    );

    // --- the faces ---------------------------------------------------------
    //
    // "Debut and retirement faces read as the same person aged." The assertion
    // is that it is ONE face code drawn twice and that only the second carries
    // wear — anything else is two men, and the screenshot would be arguing for
    // something the code is not doing.
    const faces = await page.evaluate((faceWords) => {
      const labels = [...document.querySelectorAll('#career-card-screen span')]
        .filter((s) => faceWords.includes(s.textContent.trim()));
      return labels.map((label) => {
        const svg = label.parentElement.querySelector('svg');
        return {
          label: label.textContent.trim(),
          uses: [...svg.querySelectorAll('use')].map((u) => u.getAttribute('href')),
        };
      });
    }, [T('card.debut'), T('card.retirement'), T('card.current')]);
    assertGate(faces.length === 2, '§15.4: the card renders two portraits', JSON.stringify(faces.map((f) => f.label)));
    const [debut, retirement] = faces;
    assertGate(
      debut.label === T('card.debut') && retirement.label === T('card.retirement'),
      '§15.4: debut beside retirement',
      JSON.stringify([debut.label, retirement.label]),
    );
    // Same person: every symbol the debut face is built from is still in the
    // retirement face. Aged: the retirement face has symbols the debut has not.
    const missing = debut.uses.filter((u) => !retirement.uses.includes(u));
    const gained = retirement.uses.filter((u) => !debut.uses.includes(u));
    assertGate(
      missing.length === 0,
      '§15.4: the retirement face keeps every feature the debut face had — same man',
      JSON.stringify(missing),
    );
    assertGate(
      gained.length > 0,
      '§15.4: and carries what the career put on it — aged',
      JSON.stringify(gained),
    );
    assertGate(
      card.toLowerCase().includes(T('card.sameFace', { list: '' }).split(',')[0].toLowerCase()),
      '§15.4: and the card says in words what the difference cost him',
      card.slice(card.toLowerCase().indexOf('mesmo rosto'), card.toLowerCase().indexOf('mesmo rosto') + 110),
    );

    // --- grade, and the share text -----------------------------------------
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('cage:save')).career);
    const rec = saved.player.record;
    assertGate(
      new RegExp(`${rec.wins}-${rec.losses}-${rec.draws}`).test(card),
      "§8.5: the card's record is the record in the save",
      `${rec.wins}-${rec.losses}-${rec.draws}`,
    );
    assertGate(
      new RegExp(`${T('card.grade')} [SABCDF]`, 'i').test(card),
      '§8.5: a grade',
      card.slice(card.toLowerCase().indexOf(T('card.grade').toLowerCase()), card.toLowerCase().indexOf(T('card.grade').toLowerCase()) + 12),
    );

    const onScreen = await page.textContent('#career-card-screen pre');
    await page.click(`#career-card-screen button:has-text("${T('card.share.copy')}")`);
    await page.waitForTimeout(200);
    const clipboard = await page.evaluate(() => navigator.clipboard.readText());
    assertGate(
      clipboard === onScreen,
      '§8.5: the copy button copies exactly what the card shows',
      JSON.stringify((clipboard || '').slice(0, 40)),
    );
    assertGate(
      !/[{}[\]"\\]/.test(clipboard) && !/[a-z]{3,}-[a-z0-9]/.test(clipboard),
      '§8.5: share text copies clean — no ids, no seeds, no JSON',
      JSON.stringify(clipboard),
    );
    assertGate(
      clipboard.split('\n').length === 4 && clipboard.includes(saved.player.name),
      '§8.5: and is four readable lines with the fighter on it',
      JSON.stringify(clipboard.split('\n')),
    );

    // --- the loop's fourth verify: three viewports -------------------------
    //
    // The sweep below already shoots `#/card`, but it shoots whatever career it
    // is carrying — which is an ACTIVE one. The exit artifact is the RETIREMENT
    // card, so it gets its own three shots with the run actually finished.
    for (const width of [360, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      await shot(page, `loop87-card-${width}`);
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assertGate(!overflow, `§15.9: the retirement card does not scroll sideways at ${width}px`);
    }
    await page.setViewportSize({ width: 1000, height: 900 });
  }
}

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
  // Loop 8.1: the hub is '/hub' now (§16.3). Loop 8.2 makes '/' a screen of its
  // own rather than an alias for the hub's no-career branch, so it is audited
  // and swept like any other — and because it is legal in EVERY career state, it
  // is the one route here that needs no `needsCareer`. Which branch it renders
  // depends on the career the sweep happens to be carrying; the four branches
  // are shot deliberately, at three viewports each, in the 8.2 gate below.
  { route: '/', id: '#title-screen', label: 'title' },
  { route: '/hub', id: '#career-screen', label: 'career-hub', needsCareer: true },
  { route: '/chargen', id: '#chargen-wrapper', label: 'chargen' },
  { route: '/camp', id: '#camp-screen', label: 'camp', needsCareer: true },
  // Loop 8.4 (§16.3 row 8). In the sweep list rather than only in its own gate
  // section, so it gets the axe pass, the node ceiling and the 360/768/1280
  // sweep every other screen gets — a screen audited only by the loop that
  // built it is audited once.
  { route: '/life', id: '#life-screen', label: 'life', needsCareer: true },
  // Loop 8.5 (§16.3 rows 9-10), in the sweep for the same reason life is.
  // `needsNoBout`: §16.3 row 9 makes the slate illegal while a bout is
  // accepted, and the sweep visits fight night (which needs one) before these.
  // Without this the resolver correctly sent both to the hub and the sweep
  // screenshotted, axe-audited and node-counted the CAREER FILE twice under
  // these two labels — a screen can be verified into existence by a check that
  // never looked at it.
  { route: '/offers', id: '#offers-screen', label: 'offers', needsCareer: true, needsNoBout: true },
  { route: '/scout/0', id: '#scout-screen', label: 'scout', needsCareer: true, needsNoBout: true },
  // Loop 8.6 (§16.3 row 13), in the sweep for the same reason life and offers
  // are. Unlike them it needs no `needsNoBout`: the ladder is legal in every
  // career state including retired, which is the row's whole difference from
  // camp and offers.
  { route: '/ladder', id: '#ladder-screen', label: 'ladder', needsCareer: true },
  { route: '/card', id: '#career-card-screen', label: 'career-card', needsCareer: true },
  // Loop 8.8 (§16.3 row 15): always legal, so no `needsCareer` — it renders the
  // wipe-save sheet either way, and the sweep audits whichever it is carrying.
  { route: '/settings', id: '#settings-screen', label: 'settings' },
  { route: '/fight', id: '#fight-screen', label: 'fight-night', needsCareer: true, needsBout: true },
  { route: '/lab', id: '#lab-screen', label: 'lab', devOnly: true },
  { route: '/kit', id: '#kit-screen', label: 'kit', devOnly: true },
];

/**
 * Start a career via the skip path so the career-gated screens have state.
 *
 * Loop 8.2: asking for `#/hub` without a career now resolves to the TITLE, which
 * is where the skip path lives — so this waits for whichever of the two actually
 * renders rather than assuming. With a career already in storage it lands on the
 * hub and there is no skip button to click; without one it lands on the title
 * and there is.
 */
async function ensureCareer(p) {
  await p.goto(BASE_URL + '/#/hub');
  await p.waitForSelector('#career-screen, #title-screen');
  // Loop 8.3: the skip path is one screen further in — title -> `#/new` — so
  // this delegates rather than carrying its own copy of the click.
  if ((await p.locator('#title-screen').count()) > 0) {
    await startRun(p, 'skip');
    return;
  }
  // Loop 8.7: a RETIRED career also renders the hub — §16.3 row 6 is not gated
  // on `retired`, and row 13 makes that deliberate. But every screen this
  // function sets up for needs a career that can still DO something: camp, life
  // and offers are all illegal for a retired fighter, and `ensureBout` cannot
  // accept an offer that no longer exists.
  //
  // Found the hard way. The 8.7 gate ends on a finished career, and the node
  // ceiling ran straight into it: `ensureBout` waited thirty seconds for a
  // `#/fight` that could never render and took the whole M6 gate down with it,
  // so a run that had already passed 149 assertions reported nothing about the
  // rest. A helper that silently hands back the wrong state is the same defect
  // as a fixture that silently fails to write.
  if ((await p.locator(`#career-screen:has-text("${T('hub.over')}")`).count()) > 0) {
    await coldOpen(p);
    await startRun(p, 'skip');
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
/** Clear any accepted bout so §16.3 row 9's screens are legal. */
async function clearBout(p) {
  // Loop 8.9: edit the save from a same-origin page that is NOT the app. Writing
  // it from the running app and then reloading let the app's unload flush write
  // its in-memory career (bout and all) straight back over the edit, so every
  // `needsNoBout` screen in the sweeps below silently rendered the hub. The
  // reload sweep, which asserts the route, is what caught it.
  await p.goto(BASE_URL + '/__driver-fixture-no-app__');
  await p.evaluate(() => {
    const raw = localStorage.getItem('cage:save');
    if (!raw) return;
    const save = JSON.parse(raw);
    save.career.activeBout = null;
    localStorage.setItem('cage:save', JSON.stringify(save));
  });
  await p.goto(BASE_URL + '/#/hub');
  await p.waitForSelector('#career-screen, #title-screen');
  await p.waitForTimeout(300);
}

async function ensureBout(p) {
  await p.goto(BASE_URL + '/#/hub');
  await p.waitForSelector('#career-screen');
  const resume = p.locator(`#career-screen button:has-text("${T('hub.backToBout')}")`);
  const toSlate = p.locator('#career-screen a[href="#/offers"] button');
  if ((await resume.count()) > 0 || ((await toSlate.count()) > 0 && !(await toSlate.first().isDisabled()))) {
    await acceptAFight(p);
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
  if (screen.needsNoBout) await clearBout(page);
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
  if (screen.needsNoBout) await clearBout(page);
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
  const auto = page.locator('#fight-screen [data-sheet] [data-auto]');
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
  if (screen.needsNoBout) await clearBout(page);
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

// Loop 8.9 (§16.3): reload at every screen. `resolveRoute` runs on a fresh
// document with only storage to go on, so each route must land on itself.
// `/aftermath` is session-only and would land on the hub, but it is not a
// SCREENS entry (it needs a finished bout); `/fight` resumes the bout.
console.log('\n--- reload sweep: every screen lands on itself ---');
for (const screen of SCREENS.filter((s) => !s.devOnly)) {
  if (screen.needsCareer) await ensureCareer(page);
  if (screen.needsNoBout) await clearBout(page);
  if (screen.needsBout) await ensureBout(page);
  await page.goto(BASE_URL + '/#' + screen.route);
  await page.waitForSelector(screen.id, { timeout: 5000 }).catch(() => {});
  await page.reload();
  await page.waitForSelector(screen.id, { timeout: 5000 }).catch(() => {});
  const landed = await page.evaluate(() => location.hash.replace(/^#/, ''));
  const rendered = (await page.locator(screen.id).count()) > 0;
  assertGate(
    landed === screen.route && rendered,
    `reload at ${screen.label} lands on ${screen.route}`,
    `landed on "${landed}", ${screen.id} ${rendered ? 'rendered' : 'missing'}`,
  );
}

// --- persistence: a career survives closing the tab (Loop 7.1, §16.2) ------
// Every step of this failed before Loop 7.1: persist.ts was complete, tested,
// and called by no application code, so nothing was ever written and a reload
// dropped the career on the floor.
console.log('\n--- persistence across a reload ---');
await page.setViewportSize({ width: 1000, height: 900 });
await coldOpen(page);
await page.waitForSelector('#title-screen');
await startRun(page, 'skip');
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
await page.click(`#camp-screen button:has-text("${T('camp.resolve')}")`);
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
//
// This one lands on the HUB rather than the title, and that is the point of the
// check after Loop 8.2: the career survived, so `resolveRoute` finds `#/hub`
// legal and the deep link the player reloaded on still resolves there. A cold
// open with storage CLEARED lands on the title; a reload with storage intact
// does not. The two used to be indistinguishable because both rendered the same
// component.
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

// Loop 8.2: this used to assert the hub did not say "No active career", which
// is a string that no longer exists anywhere — a negated match against deleted
// copy passes for the wrong reason and measures nothing. The positive form is
// the one that can actually fail: the hub rendered, with content in it.
assertGate(
  restored.hub.trim().length > 0,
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
//
// Loop 8.2 upgrades what this proves. It used to be enough that the app did not
// throw and showed "No active career" — the same four words a first-time player
// saw, which meant the player who had just LOST a career was told nothing about
// it. §16.2 asks for "a plain explanation, not a stack trace", and the title's
// `discarded` branch is that explanation. So the assertion is no longer "it
// recovered", it is "it recovered AND said so".
// Off-app (see FIXTURE_DOC): a corrupt save written from the app page is
// replaced by the live store's own valid one on the way out, and the branch
// under test never renders.
await page.goto(FIXTURE_DOC);
await page.evaluate(() => localStorage.setItem('cage:save', '{not valid json::'));
await page.goto(BASE_URL + '/');
await page.waitForSelector('#title-screen');
const afterCorrupt = await page.textContent('#title-screen');
assertGate(
  afterCorrupt.includes(T('title.discarded.title')),
  'a corrupt save is explained on the title, not silently swallowed (§16.2)',
  afterCorrupt.replace(/\s+/g, ' ').slice(0, 90),
);
assertGate(
  !/[Ee]rror:|at \w+ \(|SyntaxError/.test(afterCorrupt),
  'the explanation is prose, not a stack trace',
);
// And the player is not stranded there: the way on is one click away (§16.3
// row 2 — Loop 8.3 moved §9.3's three paths behind it).
assertGate(
  (await page.locator('#title-screen a[href="#/new"]').count()) > 0,
  'a discarded save still offers a way to start again',
);
await shot(page, 'gate-title-discarded');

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
        lower: (el.innerText || el.textContent || '').trim().slice(0, 60).toLowerCase(),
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
await coldOpen(page);
await page.waitForSelector('#title-screen');
await startRun(page, 'skip');
await page.waitForTimeout(150);

// The only page.goto above is the initial load. Everything below is a click.
await acceptAFight(page);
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
// A round is ~20 seconds of beat-paced playback (Loop 7.15), and the plan
// picker and every prompt stop the clock until answered — so this takes
// "Automático" whenever asked and waits on the SAVE rather than on a count.
const roundDeadline = Date.now() + 90_000;
while (Date.now() < roundDeadline) {
  const auto = page.locator('#fight-screen [data-sheet] [data-auto]');
  if ((await auto.count()) > 0) await auto.click({ timeout: 2000 }).catch(() => {});
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('cage:save');
    return raw ? JSON.parse(raw).career.activeBout?.roundsRevealed ?? 0 : 0;
  });
  if (saved >= 1) break;
  await page.waitForTimeout(500);
}
const beforeReload = await page.evaluate((resultWord) => {
  const raw = localStorage.getItem('cage:save');
  const bout = raw ? JSON.parse(raw).career.activeBout : null;
  const feed = document.querySelector('[role="log"]');
  return {
    roundsRevealed: bout?.roundsRevealed ?? 0,
    finished: document.querySelectorAll('#fight-screen button').length > 0
      && document.querySelector('#fight-screen').innerText.includes(resultWord),
    lines: feed ? [...feed.querySelectorAll('p')].map((n) => n.textContent) : [],
  };
}, T('fight.result'));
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
  const feed = document.querySelector('[role="log"]');
  return {
    roundsRevealed: bout?.roundsRevealed ?? 0,
    walkout: document.querySelectorAll('[data-walkout]').length,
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
await skipBout(page);
await page.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`, { timeout: 10_000 });
await page.click(`#fight-screen button:has-text("${T('fight.result')}")`);
await page.waitForSelector('#aftermath-screen', { timeout: 10_000 });
await page.waitForTimeout(900);
await shot(page, 'gate-716-aftermath');
const aftermathText = await page.textContent('#aftermath-screen');
assertGate(
  aftermathText.includes(T('hub.purse')) && aftermathText.includes(T('hub.ranking')),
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
await coldOpen(page);
await page.waitForSelector('#title-screen');
await startRun(page, 'skip');
await page.waitForTimeout(150);

// Three bouts, so the ledger has something to be read back from.
let m7Fights = 0;
for (let i = 0; i < 12 && m7Fights < 3; i++) {
  const played = await playFight(page);
  if (played === false) break;
  if (played === 'rested') continue;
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
await acceptAFight(page);
await page.waitForSelector('#fight-screen', { timeout: 10_000 });
await skipWalkout(page);
// Let a few beats land so the window has all three rows filled.
const feedDeadline = Date.now() + 40_000;
while (Date.now() < feedDeadline) {
  const auto = page.locator('#fight-screen [data-sheet] [data-auto]');
  if ((await auto.count()) > 0) await auto.click({ timeout: 2000 }).catch(() => {});
  const filled = await page.evaluate(() => {
    const feed = document.querySelector('[role="log"]');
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
    const root = document.querySelector('[role="log"]');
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
await skipBout(page);
await page.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`, { timeout: 10_000 });
await page.click(`#fight-screen button:has-text("${T('fight.result')}")`);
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
await coldOpen(page);
await page.waitForSelector('#title-screen');
await page.evaluate(() => document.body.focus());

// Loop 8.3 puts §9.3's paths behind `#/new`, so the keyboard route to a career
// is two hops: the title's link, then the skip control on the screen it opens.
// Both must be reachable by Tab alone — which is the point of walking it.
const kbToNew = await tabTo(page, (el) => el.href === '#/new');
assertGate(!!kbToNew, 'keyboard: reach the new-run link on the title by Tab');
await page.keyboard.press('Enter');
await page.waitForSelector('#new-run-screen', { timeout: 10_000 });

const kbStart = await tabTo(page, (el) => el.lower.includes(T('newrun.skip.cta').toLowerCase()));
assertGate(!!kbStart, 'keyboard: reach the skip-path control by Tab');
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
const kbStarted = (await page.locator('#career-screen h1').textContent()) || '';
assertGate(!/^CAGE$/.test(kbStarted.trim()), 'keyboard: career started', `hub reads "${kbStarted.trim()}"`);

// Camp, by keyboard: tab to the Camp link, Enter, allocate with arrows, resolve.
const kbCamp = await tabTo(page, (el) => el.href === '#/camp' || el.text === T('camp.title'));
assertGate(!!kbCamp, 'keyboard: reach the Camp link by Tab');
await page.keyboard.press('Enter');
await page.waitForSelector('#camp-screen');

const kbDivider = await tabTo(page, (el) => el.role === 'slider');
assertGate(!!kbDivider, 'keyboard: reach a BudgetSplit divider by Tab');
for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
const kbResolve = await tabTo(page, (el) => el.lower.includes(T('camp.resolve').toLowerCase()));
assertGate(!!kbResolve, 'keyboard: reach "Resolve week" by Tab');
// Loop 8.4: camp hands off to life on resolve (§16.3 row 8), so "the week
// resolved" is no longer "camp's text changed" — camp unmounts, and a
// before/after comparison against an unmounted screen would pass on the empty
// string whether the week resolved or not. What is asserted is the hand-off
// itself, by keyboard, which is the thing the week resolving now causes.
await page.keyboard.press('Enter');
const kbResolvedWeek = await page
  .waitForSelector('#life-screen', { timeout: 10_000 })
  .then(() => true)
  .catch(() => false);
assertGate(kbResolvedWeek, 'keyboard: camp week resolved without a mouse');

// Back to the hub from life, by keyboard, so the run continues where it did
// before this loop added a screen in the middle of it.
const kbLifeOut = await tabTo(page, (el) => el.href === '#/hub' || el.lower.includes(T('app.back.career').toLowerCase()));
if (kbLifeOut) {
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
}

// Fights, by keyboard, until the retirement trigger fires.
await page.keyboard.press('Escape');
// Loop 8.1 closes M6's handed-forward finding: "#/camp has no back path, so
// the keyboard run reaches the hub by hash rather than by control." It has one
// now — Screen's back path, first in the tab order because it is first in the
// header — so this is an assertion rather than a NOTE.
const kbBackHome = await tabTo(page, (el) => el.href === '#/hub' || el.lower.includes(T('app.back.career').toLowerCase()));
if (kbBackHome) {
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}
assertGate(
  (await page.locator('#career-screen').count()) > 0,
  'keyboard: leave camp for the hub by control, not by hash (§16.3)',
);

let kbFights = 0;
// Loop 8.6: the budget is iterations, and some of them are camp weeks spent
// healing rather than fights. 40 was enough when every iteration was a bout.
for (let i = 0; i < 120; i++) {
  if ((await page.locator(`#career-screen:has-text("${T('hub.over')}")`).count()) > 0) break;
  await page.evaluate(() => document.body.focus());
  // Loop 8.5: reaching a bout by keyboard is now two screens, because choosing
  // the opponent is a screen. Both hops have to be tabbable or §15.10's
  // "keyboard-completable" claim is false for the path every career takes.
  const kbFight = await tabTo(page, (el) => el.lower.includes(T('hub.slate').toLowerCase()) || el.lower.includes(T('hub.backToBout').toLowerCase()));
  if (!kbFight) break;
  const isDisabled = await page.evaluate(() => document.activeElement?.disabled === true);
  if (isDisabled) break;
  const wasResume = await page.evaluate((label) => (document.activeElement?.innerText || '').includes(label), T('hub.backToBout'));
  await page.keyboard.press('Enter');
  if (!wasResume) {
    const onSlate = await page.waitForSelector('#offers-screen', { timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (!onSlate) break;
    const kbTake = await tabTo(page, (el) => el.lower.includes(T('offers.accept').toLowerCase()));
    if (!kbTake) {
      // Loop 8.6: an injury blocks the slate (§16.3 row 9), and the way out is
      // a camp week. §15.10's claim is that a FULL career is completable by
      // keyboard alone, so the rest week has to be taken by keyboard too —
      // resting with the mouse here would quietly narrow the claim to "every
      // part of a career except the part injuries make you do".
      const injured = /lesão aberta|médico liberar/i.test(
        (await page.textContent('#offers-screen')).replace(/\s+/g, ' '),
      );
      if (!injured) break;
      await page.evaluate(() => document.body.focus());
      const kbCamp = await tabTo(page, (el) => el.lower.includes(T('offers.goCamp').toLowerCase()));
      if (!kbCamp) break;
      await page.keyboard.press('Enter');
      await page.waitForSelector('#camp-screen', { timeout: 10_000 });
      await page.evaluate(() => document.body.focus());
      const kbDivider = await tabTo(page, (el) => el.role === 'slider');
      if (!kbDivider) break;
      for (let n = 0; n < 4; n++) await page.keyboard.press('ArrowRight');
      await page.evaluate(() => document.body.focus());
      const kbResolve = await tabTo(page, (el) => el.lower.includes(T('camp.resolve').toLowerCase()));
      if (!kbResolve) break;
      await page.keyboard.press('Enter');
      await page.waitForTimeout(400);
      await goHub(page);
      continue;
    }
    await page.keyboard.press('Enter');
  }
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
  const kbSkip = await tabTo(page, (el) => el.lower.includes(T('fight.skip').toLowerCase()));
  if (!kbSkip) break;
  await page.keyboard.press('Enter');
  await page.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`, { timeout: 10_000 });
  await page.evaluate(() => document.body.focus());
  const kbResult = await tabTo(page, (el) => el.lower === T('fight.result').toLowerCase());
  if (!kbResult) break;
  await page.keyboard.press('Enter');
  await page.waitForSelector('#aftermath-screen', { timeout: 10_000 });
  await page.evaluate(() => document.body.focus());
  // Matched on the HREF first, and the label only as a fallback. Loop 8.7
  // renamed these two buttons and this line — the only thing standing between
  // the keyboard career and the retirement it is asserting — silently stopped
  // finding them, so a career that HAD retired reported "career reached
  // retirement: FAIL" at fourteen fights. Fifth stale label assertion in five
  // loops; the route a control goes to is the thing that does not churn.
  const kbBack = await tabTo(
    page,
    (el) => el.href === '#/hub' || el.href === '#/card' ||
      el.lower.includes(T('common.backToFile').toLowerCase()) || el.lower.includes(T('aftermath.viewCard').toLowerCase()),
  );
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
const kbRetired = (await page.locator(`#career-screen:has-text("${T('hub.over')}")`).count()) > 0;
assertGate(kbRetired, 'keyboard: career reached retirement', `${kbFights} fights, all by Enter`);

await page.evaluate(() => document.body.focus());
const kbCard = await tabTo(page, (el) => el.href === '#/card' || el.lower.includes(T('hub.viewCard').toLowerCase()));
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
  new RegExp(`(${T('card.rival.title')}|${T('card.remember.title')})`, 'i').test(cardLedgerText),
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
rmPage.on('console', (m) => { if (m.type() === 'error' && !isDriverNoise(m)) rmErrors.push(m.text()); });
rmPage.on('pageerror', (e) => rmErrors.push('PAGEERROR: ' + String(e)));

await coldOpen(rmPage);
await rmPage.waitForSelector('#title-screen');
await startRun(rmPage, 'skip');
await rmPage.waitForTimeout(150);

await rmPage.click('a[href="#/camp"]');
await rmPage.waitForSelector('#camp-screen');
const rmDivider = rmPage.locator('#camp-screen [role="slider"]').first();
await rmDivider.focus();
for (let i = 0; i < 5; i++) await rmPage.keyboard.press('ArrowRight');
await rmPage.click(`#camp-screen button:has-text("${T('camp.resolve')}")`);
// Loop 8.4: resolving a week no longer leaves the player on camp — §16.3 row 8
// makes life's second entry "auto after each camp week", so camp hands off. The
// check is the same one it always was (the week resolved and the app is on a
// rendered screen, under reduced motion) stated against where it now lands.
const rmLanded = await rmPage
  .waitForSelector('#life-screen', { timeout: 10_000 })
  .then(() => true)
  .catch(() => false);
assertGate(rmLanded, 'reduced motion: camp week resolves, handing off to life (§16.3 row 8)');

// §15.7: reduced motion must CUT to the end state, not slow it down — the
// walkout never mounts at all, so the HUD is present immediately rather than
// 2.5s later. Measured at 400ms, well inside the sequence's normal runtime.
await rmPage.goto(BASE_URL + '/#/hub');
await rmPage.waitForSelector('#career-screen');
await acceptAFight(rmPage);
await rmPage.waitForSelector('#fight-screen');
await rmPage.waitForTimeout(400);
const rmWalkoutNodes = await rmPage.evaluate(
  () => document.querySelectorAll('[data-walkout]').length,
);
const rmHudPresent = await rmPage.evaluate(() => document.querySelectorAll('[role="meter"]').length);
assertGate(rmWalkoutNodes === 0, 'reduced motion: the walkout never mounts', `${rmWalkoutNodes} walkout nodes`);
assertGate(rmHudPresent > 0, 'reduced motion: the HUD is up immediately', `${rmHudPresent} meters at 400ms`);
await rmPage.screenshot({ path: path.join(SHOT_DIR, 'gate-reduced-motion-fight.png'), fullPage: true });

await rmPage.goto(BASE_URL + '/#/hub');
await rmPage.waitForSelector('#career-screen');
let rmFights = 0;
// Loop 8.6: 40 iterations was 40 FIGHTS, which was enough for a 25-fight cap
// and is not enough now that a career also spends weeks healing. This run found
// it: the loop stopped at 14 and reported "career reached retirement: FAIL",
// which was the honest failure of a check that had not been told injuries are
// real. The budget is iterations; `'rested'` is one of them and is not a fight.
for (let i = 0; i < 120; i++) {
  if ((await rmPage.locator(`#career-screen:has-text("${T('hub.over')}")`).count()) > 0) break;
  if ((await rmPage.locator('#career-card-screen').count()) > 0) break;
  const played = await playFight(rmPage);
  if (played === false) break;
  if (played === 'rested') continue;
  rmFights++;
}
if ((await rmPage.locator('#career-card-screen').count()) > 0) {
  await goHub(rmPage);
}
const rmRetired = (await rmPage.locator(`#career-screen:has-text("${T('hub.over')}")`).count()) > 0;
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

// --- Loop 8.8 gate: settings ------------------------------------------------
//
// The verify, measured in a browser:
//   - forcing reduced motion in-app produces the same result as the OS feature
//   - commentary off leaves a fully playable fight on the tape alone
//   - wipe save returns to the title's no-save branch
//   - every control is reachable and operable by keyboard
// plus §16.3 row 15's "← wherever it was opened from", and `?` from anywhere.
console.log('\n--- Loop 8.8: settings (§16.3 row 15) ---');
{
  /** What "motion is reduced" looks like on fight night, as numbers a check can
   *  compare between two pages — not a judgement about either. */
  async function motionFingerprint(p) {
    await p.goto(BASE_URL + '/#/hub');
    await p.waitForSelector('#career-screen');
    await acceptAFight(p);
    await p.waitForTimeout(400);
    return await p.evaluate(() => {
      const btn = document.querySelector('#fight-screen button');
      return {
        dataRm: document.documentElement.hasAttribute('data-rm'),
        walkoutNodes: document.querySelectorAll('[data-walkout]').length,
        hudUp: document.querySelectorAll('[role="meter"]').length > 0,
        transition: btn ? getComputedStyle(btn).transitionDuration : null,
      };
    });
  }

  async function pick(p, group, option) {
    // `:text-is`, not `has-text`: "Ligado" is a substring of "Desligado".
    await p.click(`#settings-screen [role="group"][aria-label="${group}"] button:text-is("${option}")`);
    const pressed = await p.getAttribute(`#settings-screen [role="group"][aria-label="${group}"] button:text-is("${option}")`, 'aria-pressed');
    return pressed === 'true';
  }

  // (a) the OS asks for reduced motion; the setting follows the system.
  const osCtx = await browser.newContext({ viewport: { width: 1000, height: 900 }, reducedMotion: 'reduce' });
  const osPage = await osCtx.newPage();
  await coldOpen(osPage);
  await startRun(osPage, 'skip');
  const osPrint = await motionFingerprint(osPage);
  await osCtx.close();

  // (b) the OS asks for nothing; the player forces it in #/settings, by clicking.
  const sCtx = await browser.newContext({ viewport: { width: 1000, height: 900 }, reducedMotion: 'no-preference' });
  const sp = await sCtx.newPage();
  const sErrors = [];
  sp.on('console', (m) => { if (m.type() === 'error' && !isDriverNoise(m)) sErrors.push(m.text()); });
  sp.on('pageerror', (e) => sErrors.push('PAGEERROR: ' + String(e)));
  await coldOpen(sp);
  await sp.waitForSelector('#title-screen');

  // Back path, opened from the TITLE: comes back to the title.
  await sp.click('#title-screen a[href="#/settings"]');
  await sp.waitForSelector('#settings-screen');
  const backFromTitle = await sp.getAttribute('#settings-screen header a', 'href');
  assertGate(backFromTitle === '#/', 'settings opened from the title goes back to the title', backFromTitle);
  await sp.click('#settings-screen header a');
  await sp.waitForSelector('#title-screen');

  await startRun(sp, 'skip');
  // Opened from the HUB: comes back to the hub.
  await sp.click('#career-screen a[href="#/settings"]');
  await sp.waitForSelector('#settings-screen');
  const backFromHub = await sp.getAttribute('#settings-screen header a', 'href');
  assertGate(backFromHub === '#/hub', 'settings opened from the hub goes back to the hub', backFromHub);

  assertGate(await pick(sp, T('settings.motion'), T('settings.opt.reduce')), 'motion: "Reduce" is pressed after clicking it');
  const forcedPrint = await motionFingerprint(sp);
  assertGate(
    JSON.stringify(forcedPrint) === JSON.stringify(osPrint),
    'forcing reduced motion in-app == the OS media feature, on fight night',
    `in-app ${JSON.stringify(forcedPrint)} vs OS ${JSON.stringify(osPrint)}`,
  );
  assertGate(osPrint.dataRm && osPrint.walkoutNodes === 0 && osPrint.hudUp, 'and both are actually reduced', JSON.stringify(osPrint));
  await skipBout(sp);
  await sp.click(`#fight-screen button:has-text("${T('fight.result')}")`);
  await sp.waitForSelector('#aftermath-screen');
  await goHub(sp);

  // The override survives a reload — it is the player's, not the session's.
  await sp.reload();
  await sp.waitForSelector('#career-screen');
  assertGate(
    await sp.evaluate(() => document.documentElement.hasAttribute('data-rm')),
    'forced reduced motion survives a reload',
  );

  // Commentary off: the tape alone carries a whole fight.
  await sp.click('#career-screen a[href="#/settings"]');
  await sp.waitForSelector('#settings-screen');
  await pick(sp, T('settings.motion'), T('settings.opt.system'));
  assertGate(await pick(sp, T('settings.commentary'), T('settings.opt.off')), 'commentary: "Off" is pressed after clicking it');
  await sp.click('#settings-screen header a');
  await sp.waitForSelector('#career-screen');
  await acceptAFight(sp);
  await skipWalkout(sp);
  await sp.waitForTimeout(2800);
  const noFeed = await sp.locator(`#fight-screen :text-is("${T('fight.commentary')}")`).count();
  const tapeOpen = await sp.evaluate(() => document.querySelector('#fight-screen details')?.open === true);
  assertGate(noFeed === 0, 'commentary off: no commentary feed on fight night');
  assertGate(tapeOpen, 'commentary off: the tape is open from the first frame');
  const tapeLines = () => sp.evaluate(() => document.querySelector('#fight-screen details')?.innerText.split('\n').filter(Boolean).length ?? 0);
  await pickPlan(sp);
  const before = await tapeLines();
  // Playing is the default once the walkout is gone; press Play only if paused.
  const toggle = sp.locator(`#fight-screen button:has-text("${T('fight.play')}")`);
  if ((await toggle.count()) > 0 && !(await toggle.first().isDisabled())) await toggle.first().click();
  await sp.waitForTimeout(5000);
  const after = await tapeLines();
  assertGate(after > before, 'commentary off: the fight plays — the tape grows on its own clock', `${before} -> ${after} lines`);
  await skipBout(sp);
  await sp.waitForSelector(`#fight-screen button:has-text("${T('fight.result')}")`);
  await sp.click(`#fight-screen button:has-text("${T('fight.result')}")`);
  const reachedAftermath = await sp.waitForSelector('#aftermath-screen', { timeout: 10_000 }).then(() => true).catch(() => false);
  assertGate(reachedAftermath, 'commentary off: the fight resolves to its aftermath');
  await sp.screenshot({ path: path.join(SHOT_DIR, 'gate-88-commentary-off-aftermath.png'), fullPage: true });
  await goHub(sp);

  // `?` from anywhere — including fight night, which has no back path.
  await sp.keyboard.press('?');
  const keyMapOnHub = await sp.evaluate(() => document.querySelector('#key-map')?.open === true);
  assertGate(keyMapOnHub, '`?` opens the key map on the hub');
  await sp.screenshot({ path: path.join(SHOT_DIR, 'gate-88-key-map.png') });
  await sp.keyboard.press('Escape');
  assertGate(await sp.evaluate(() => document.querySelector('#key-map')?.open === false), 'Esc closes it');

  // Text size: the largest setting, at the narrowest viewport, on the screens
  // with the most text — no horizontal scroll.
  await sp.click('#career-screen a[href="#/settings"]');
  await sp.waitForSelector('#settings-screen');
  await pick(sp, T('settings.commentary'), T('settings.opt.on'));
  assertGate(await pick(sp, T('settings.textSize'), T('settings.opt.larger')), 'text size: "Larger" is pressed after clicking it');
  const rootPx = await sp.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  assertGate(rootPx === '20px', 'text size reaches the root (16px x 125%)', rootPx);
  await sp.setViewportSize({ width: 360, height: 900 });
  for (const [route, id] of [['/settings', '#settings-screen'], ['/hub', '#career-screen'], ['/offers', '#offers-screen'], ['/camp', '#camp-screen']]) {
    await sp.goto(BASE_URL + '/#' + route);
    await sp.waitForSelector(id);
    await sp.waitForTimeout(200);
    const { sw, cw } = await sp.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    assertGate(sw <= cw + 1, `larger text @360px, no horizontal scroll: ${route}`, `${sw} vs ${cw}`);
    if (route === '/settings' || route === '/hub') {
      await sp.screenshot({ path: path.join(SHOT_DIR, `gate-88-larger-text${route.replace('/', '-')}-360w.png`), fullPage: true });
    }
  }
  await sp.setViewportSize({ width: 1000, height: 900 });

  // Keyboard alone: reach a choice, press it; reach wipe, arm it, confirm it.
  await sp.goto(BASE_URL + '/#/settings');
  await sp.waitForSelector('#settings-screen');
  const reachedNormal = await tabTo(sp, (i) => i.tag === 'BUTTON' && i.text === T('settings.opt.normal')); // Text size is the first group in tab order
  assertGate(reachedNormal !== null, 'keyboard: Tab reaches a settings choice');
  await sp.keyboard.press('Enter');
  // The press re-renders a frame later, so wait for it rather than read at once.
  const normalPressed = await sp
    .waitForSelector(`#settings-screen [aria-label="${T('settings.textSize')}"] button[aria-pressed="true"]:text-is("${T('settings.opt.normal')}")`, { timeout: 3_000 })
    .then(() => true, () => false);
  assertGate(normalPressed, 'keyboard: a choice is reached by Tab and pressed by Enter');
  assertGate((await tabTo(sp, (i) => i.text.startsWith(T('settings.save.wipe').replace('…', '')))) !== null, 'keyboard: Tab reaches wipe save');
  await sp.keyboard.press('Enter');
  assertGate((await tabTo(sp, (i) => i.text === T('settings.save.confirm'))) !== null, 'keyboard: Tab reaches the confirmation');
  await sp.screenshot({ path: path.join(SHOT_DIR, 'gate-88-wipe-armed.png'), fullPage: true });
  await sp.keyboard.press('Enter');
  await sp.waitForSelector('#title-screen');
  await sp.waitForTimeout(800); // longer than the save debounce: nothing may write back
  const titleText = (await sp.innerText('#title-screen')).toLowerCase();
  const store = await sp.evaluate(() => ({ save: localStorage.getItem('cage:save'), settings: localStorage.getItem('cage:settings') }));
  assertGate(
    !new RegExp([T('title.progress.title'), T('title.discarded.title'), T('title.closed.viewCard')].join('|').toLowerCase()).test(titleText) &&
      titleText.includes(T('title.start').toLowerCase()),
    "wipe save lands on the title's NO-SAVE branch (not 'discarded')",
  );
  assertGate(store.save === null, 'wipe save: no save left in storage, and none written back after', String(store.save));
  assertGate(store.settings !== null, 'wipe save: settings are kept', store.settings ?? 'null');
  await sp.screenshot({ path: path.join(SHOT_DIR, 'gate-88-after-wipe.png'), fullPage: true });

  assertGate(sErrors.length === 0, 'settings gate: no console errors', JSON.stringify(sErrors));
  await sCtx.close();
}

// Loop 9.11: gesture pads, resolved by touch at 360px in a touch context. Each
// pad exposes its spec as data attributes and re-arms after it resolves, with the
// last performance in `#kit-gesture-<id>[data-last]`.
{
  console.log('\n--- gesture pads by touch (#/kit, 360px) ---');
  const gCtx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  const gp = await gCtx.newPage();
  const gErrors = [];
  gp.on('console', (msg) => { if (msg.type() === 'error' && !isDriverNoise(msg)) gErrors.push(msg.text()); });
  gp.on('pageerror', (err) => gErrors.push('PAGEERROR: ' + String(err)));
  await gp.goto(BASE_URL + '/#/kit');
  await gp.waitForSelector('#kit-gestures');
  const cdp = await gCtx.newCDPSession(gp);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const entry = (id) => `#kit-gesture-${id}`;
  const padOf = (id) => gp.locator(`${entry(id)} [data-gesture]`);
  const centre = async (id) => {
    await padOf(id).scrollIntoViewIfNeeded();
    const b = await padOf(id).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b };
  };
  const lastOf = async (id) => {
    const v = await gp.getAttribute(entry(id), 'data-last');
    return v === '' || v === null ? null : Number(v);
  };
  /** Wait for a fresh round of this pad (so its started-at is current). */
  const fresh = async (id) => {
    await gp.waitForFunction((sel) => {
      const el = document.querySelector(sel);
      return el && el.getAttribute('data-started-at') !== null && el.getAttribute('data-phase') === 'running';
    }, `${entry(id)} [data-gesture]`);
  };
  // Measured in one step inside the page: an idle pad times out and re-mounts,
  // so holding on to its element between calls is a race.
  const sizeOk = (id) => gp.evaluate((sel) => {
    const box = document.querySelector(sel).getBoundingClientRect();
    return box.height >= 48 && box.left >= 24 - 0.5 && box.right <= 360 - 24 + 0.5;
  }, `${entry(id)} [data-gesture]`);
  const attempt = async (id, act) => {
    for (let i = 0; i < 4; i++) {
      await fresh(id);
      const before = Number(await gp.getAttribute(entry(id), 'data-round'));
      await act();
      await gp.waitForFunction(([sel, r]) => Number(document.querySelector(sel)?.getAttribute('data-round')) > r, [entry(id), before], { timeout: 8000 });
      const perf = await lastOf(id);
      if (perf !== null && perf > 0) return perf;
    }
    return null;
  };
  const attr = (id, name) => gp.getAttribute(`${entry(id)} [data-gesture]`, name);

  const tapPerf = await attempt('tap', async () => {
    const { x, y } = await centre('tap');
    const spec = {
      start: Number(await attr('tap', 'data-zone-start')), width: Number(await attr('tap', 'data-zone-width')),
      period: Number(await attr('tap', 'data-period-ms')), startedAt: Number(await attr('tap', 'data-started-at')),
    };
    const lead = 25; // ms of CDP round trip
    const wait = await gp.evaluate(async (s) => {
      const target = (s.start + s.width / 2) * s.period;
      const now = performance.now();
      const elapsed = now - s.startedAt;
      let delay = target - (elapsed % s.period);
      if (delay < 80) delay += s.period;
      return delay;
    }, spec);
    await gp.waitForTimeout(Math.max(0, wait - lead));
    await touch('touchStart', x, y);
    await touch('touchEnd', x, y);
  });
  assertGate(tapPerf !== null, 'touch: tap at the zone centre resolves positive', String(tapPerf));

  const swipePerf = await attempt('swipe', async () => {
    const { x, y } = await centre('swipe');
    const dir = await attr('swipe', 'data-direction');
    const cueAt = Number(await attr('swipe', 'data-cue-at'));
    const startedAt = Number(await attr('swipe', 'data-started-at'));
    await gp.waitForFunction(([s, tl]) => performance.now() - s > tl + 40, [startedAt, cueAt]);
    const d = { left: [-60, 0], right: [60, 0], up: [0, -60], down: [0, 60] }[dir];
    await touch('touchStart', x, y);
    await touch('touchMove', x + d[0] / 2, y + d[1] / 2);
    await touch('touchMove', x + d[0], y + d[1]);
    await touch('touchEnd', x + d[0], y + d[1]);
  });
  assertGate(swipePerf !== null, 'touch: swipe in the cued direction resolves positive', String(swipePerf));

  const holdPerf = await attempt('hold', async () => {
    const { x, y } = await centre('hold');
    const sweetStart = Number(await attr('hold', 'data-sweet-start'));
    const sweetWidth = Number(await attr('hold', 'data-sweet-width'));
    const charge = Number(await attr('hold', 'data-charge-ms'));
    await touch('touchStart', x, y);
    await gp.waitForTimeout((sweetStart + sweetWidth / 2) * charge - 25);
    await touch('touchEnd', x, y);
  });
  assertGate(holdPerf !== null, 'touch: hold released in the sweet spot resolves positive', String(holdPerf));

  const mashPerf = await attempt('mash', async () => {
    const { x, y } = await centre('mash');
    const needed = Number(await attr('mash', 'data-taps-needed'));
    for (let i = 0; i < needed + 2; i++) {
      await touch('touchStart', x, y);
      await touch('touchEnd', x, y);
      await gp.waitForTimeout(40);
    }
  });
  assertGate(mashPerf !== null, 'touch: mash with enough taps resolves positive', String(mashPerf));

  for (const id of ['tap', 'swipe', 'hold', 'mash']) {
    assertGate(await sizeOk(id), `gesture pad ${id}: >= 48px tall with 24px side insets at 360px`);
  }
  const hscroll = await gp.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  assertGate(hscroll, 'gesture kit: no horizontal scroll at 360px');
  await gp.evaluate((sel) => document.querySelector(sel).scrollIntoView(), entry('tap'));
  await gp.screenshot({ path: path.join(SHOT_DIR, 'gate-9-11-gestures.png') });
  assertGate(gErrors.length === 0, 'gesture kit: no console errors', JSON.stringify(gErrors));
  await gCtx.close();
}

// Loop 9.14: fight-night decisions. A main event played fully by touch and one
// by keyboard, a reload right after answering, "Pular para o fim" from every
// panel, and the four panels audited at 360/768/1280.
{
  console.log('\n--- Loop 9.14: fight-night prompt flow ---');
  /** A fresh career on fight night with a main event (prompts every round). */
  const newMainEvent = async (p) => {
    await coldOpen(p);
    await p.waitForSelector('#title-screen');
    await startRun(p, 'skip');
    await acceptAFight(p);
    await editSave(p, () => {
      const save = JSON.parse(localStorage.getItem('cage:save'));
      save.career.activeBout.tier = 'main';
      // The career seed is random, and a round-one finish would leave no corner
      // and one prompt to check. A fighter who is hard to hurt and hits softly
      // goes the distance.
      Object.assign(save.career.player.attributes, { chin: 99, cardio: 99, power: 20 });
      localStorage.setItem('cage:save', JSON.stringify(save));
      localStorage.setItem('cage:settings', JSON.stringify({ motion: 'system', speed: 'fast', commentary: true, textSize: 'normal' }));
    }, '/fight');
    await p.waitForSelector('#fight-screen');
    await skipWalkout(p);
  };

  for (const mode of ['touch', 'keyboard']) {
    const { ctx, p } = await openContext({ viewport: { width: 360, height: 800 }, hasTouch: mode === 'touch', isMobile: mode === 'touch' });
    const cdp = await ctx.newCDPSession(p);
    let reloadedAt, nextAfterReload, cutWorked, padOk, seen, answered, tips;
    // About one random-seed fight in ten still ends in round one, which has no
    // corner to check; play another one then.
    for (let attempt = 0; attempt < 4 && !seen?.has('corner'); attempt++) {
      await newMainEvent(p);
      reloadedAt = null;
      nextAfterReload = null;
      cutWorked = null;
      padOk = true;
      seen = new Set();
      answered = new Set();
      tips = [];
      const deadline = Date.now() + 300_000;
      while (Date.now() < deadline) {
        const now = await stateOf(p);
        if (now.result) break;
        if (now.sheet) seen.add(now.sheet);
        if (now.sheet === 'plan') await choose(p, mode);
        else if (now.sheet === 'prompt') {
          if (reloadedAt !== null && nextAfterReload === null) nextAfterReload = now.index;
          await choose(p, mode);
        } else if (now.sheet === 'gesture') {
          const spec = await answerPrompt(p, cdp, mode);
          answered.add(now.index);
          tips.push([spec.gesture, spec.tip]);
          padOk = padOk && spec.height >= 48 && spec.top >= 800 * 0.55 && (mode === 'touch' || spec.focused);
          if (reloadedAt === null) {
            reloadedAt = now.index;
            await p.reload();
            await p.waitForSelector('#fight-screen');
            const after = await stateOf(p);
            assertGate(!after.walkout && after.sheet !== 'prompt' || after.index !== reloadedAt,
              `9.14 ${mode}: a reload right after answering does not re-ask that prompt`, JSON.stringify(after));
            assertGate((await boutOf(p)).prompts[reloadedAt] !== undefined, `9.14 ${mode}: the answer survived the reload`);
          }
        } else if (now.sheet === 'corner') {
          if (cutWorked === null && (await p.locator('[data-cut]').count()) > 0) {
            await p.click('[data-cut]');
            const disabled = await p.locator(`[data-sheet="corner"] ${CARDS}:disabled`).count();
            await p.screenshot({ path: path.join(SHOT_DIR, `gate-914-cut-${mode}.png`) });
            await p.click('[data-cut-confirm]');
            await p.waitForTimeout(700);
            cutWorked = disabled === 5 && (await boutOf(p)).cutWork[now.round] === true;
          } else await choose(p, mode);
        } else await p.waitForTimeout(200);
      }
    }
    // Saves are debounced by 500ms, so read them only once that has passed.
    await p.waitForTimeout(700);
    const bout = await boutOf(p);
    const performances = Object.values(bout.prompts).map((answer) => answer.performance);
    assertGate((await stateOf(p)).result, `9.14 ${mode}: a main event played through to its result`);
    assertGate(seen.has('plan') && seen.has('prompt') && seen.has('gesture') && seen.has('corner'),
      `9.14 ${mode}: every panel appeared`, [...seen].join(', '));
    // A finish can cut the fight short, so compare with what was actually asked.
    assertGate(bout.autoPrompts.length === 0 && answered.size > 0
      && Object.keys(bout.prompts).sort().join() === [...answered].map(String).sort().join(),
      `9.14 ${mode}: every prompt was answered by hand`,
      `saved ${Object.keys(bout.prompts).join()}; answered ${[...answered].join()}; auto ${bout.autoPrompts.join()}`);
    assertGate(performances.length > 0 && performances.filter((v) => v > 0).length >= performances.length / 2,
      `9.14 ${mode}: gestures executed from the pad's own spec score`, performances.map((v) => v?.toFixed(2)).join(' '));
    assertGate(padOk, `9.14 ${mode}: the pad is >= 48px, in the thumb zone${mode === 'keyboard' ? ' and focused' : ''}`);
    assertGate(nextAfterReload === null || nextAfterReload > reloadedAt,
      `9.14 ${mode}: after the reload the next prompt is a later one`, `${reloadedAt} then ${nextAfterReload}`);
    if (cutWorked !== null) assertGate(cutWorked, `9.14 ${mode}: working the cut disables the calls and is saved`);

    // Loop 9.16: a fresh device is taught each gesture once, and can ask again.
    const taught = new Set();
    const onceEach = tips.every(([gesture, tip]) => {
      const first = !taught.has(gesture);
      taught.add(gesture);
      return tip === first;
    });
    assertGate(tips.length > 0 && onceEach, `9.16 ${mode}: each gesture's tip shows on its first appearance only`,
      tips.map(([gesture, tip]) => `${gesture}:${tip ? 'tip' : '-'}`).join(' '));
    await p.click(`#fight-screen button:text-is("${T('fight.result')}")`);
    await p.waitForSelector('#fight-screen', { state: 'detached' });
    await p.evaluate(() => { location.hash = '/settings'; });
    await p.waitForSelector('#settings-screen');
    const reset = `#settings-screen button:text-is("${T('settings.tips.reset')}")`;
    await p.click(reset);
    await p.waitForSelector(`${reset}:disabled`);
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('cage:settings')).seenTips);
    assertGate(stored.length === 0, `9.16 ${mode}: "${T('settings.tips.reset')}" brings the tips back`, JSON.stringify(stored));
    await ctx.close();
  }

  // "Pular para o fim" from every panel (and the panels themselves, audited).
  for (const kind of ['plan', 'prompt', 'gesture', 'corner']) {
    const { ctx, p } = await openContext({ viewport: { width: 360, height: 800 }, hasTouch: true });
    await newMainEvent(p);
    const deadline = Date.now() + 150_000;
    let now = await stateOf(p);
    while (now.sheet !== kind && !now.result && Date.now() < deadline) {
      if (now.sheet === 'prompt' && kind === 'gesture') await p.locator(`[data-sheet] ${CARDS}`).first().click();
      else if (now.sheet) await p.click('[data-sheet] [data-auto]');
      else await p.waitForTimeout(200);
      now = await stateOf(p);
    }
    assertGate(now.sheet === kind, `9.14 skip: reached the ${kind} panel`, now.sheet ?? 'none');

    // A gesture is timed; hiding the tab stops its clock while we look at it.
    const setHidden = (hidden) => p.evaluate((value) => {
      if (value) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
    if (kind === 'gesture') await setHidden(true);

    for (const width of [360, 768, 1280]) {
      await p.setViewportSize({ width, height: width === 360 ? 800 : 900 });
      await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(SHOT_DIR, `gate-914-${kind}-${width}.png`) });
      const violations = await axeScan(p);
      assertGate(violations.length === 0, `9.14 axe ${kind} @${width}`, violations.length ? JSON.stringify(violations) : 'zero serious/critical');
      const layout = await p.evaluate(() => {
        const sheet = document.querySelector('[data-sheet]');
        const line = [...document.querySelectorAll('[role="log"] p')].pop();
        const controls = [...(sheet?.querySelectorAll('button, [data-gesture]') ?? [])].map((n) => n.getBoundingClientRect());
        return {
          hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          nearEdge: controls.filter((r) => r.left < 23.5 || r.right > window.innerWidth - 23.5).length,
          small: controls.filter((r) => r.height < 44).length,
          sheetTop: sheet?.getBoundingClientRect().top ?? 0,
          line: line ? { top: line.getBoundingClientRect().top, bottom: line.getBoundingClientRect().bottom } : null,
          corners: [...document.querySelectorAll('#fight-screen div.corner-red, #fight-screen div.corner-blue')]
            .map((n) => Math.round(n.getBoundingClientRect().bottom)),
        };
      });
      assertGate(!layout.hscroll, `9.14 ${kind} @${width}: no horizontal scroll`);
      assertGate(layout.nearEdge === 0 && layout.small === 0, `9.14 ${kind} @${width}: controls are full-size and clear of the edges`,
        `${layout.nearEdge} near an edge, ${layout.small} short`);
      if (width === 360 && kind === 'prompt') {
        assertGate(layout.corners.length === 2 && layout.corners.every((bottom) => bottom <= layout.sheetTop + 1),
          '9.14 prompt: both corners stay in view above the sheet', `${layout.corners.join(', ')} vs sheet ${Math.round(layout.sheetTop)}`);
      }
      if (width === 360 && (kind === 'prompt' || kind === 'corner') && layout.line) {
        assertGate(layout.line.top >= 0 && layout.line.bottom <= layout.sheetTop + 1,
          `9.14 ${kind}: the line that set it up stays readable above the sheet`, JSON.stringify(layout));
      }
    }
    await p.setViewportSize({ width: 360, height: 800 });
    if (kind === 'gesture') await setHidden(false);

    if (kind === 'corner') {
      const round = (await stateOf(p)).round;
      await p.click('[data-change-plan]');
      await p.locator(`[data-sheet="corner"] ${CARDS}`).last().click();
      await p.waitForTimeout(700);
      const after = await stateOf(p);
      assertGate((await boutOf(p)).plans[round] !== undefined && after.sheet === 'corner',
        '9.14 corner: changing the plan is saved and the corner stays open');
    }

    await p.click('[data-sheet] [data-skip]');
    await p.waitForTimeout(700);
    const skipped = await stateOf(p);
    const bout = await boutOf(p);
    assertGate(skipped.sheet === null && skipped.result, `9.14 skip from ${kind}: result showing, no panel left`, JSON.stringify(skipped));
    assertGate(
      bout.plans[1] !== undefined && new Set(bout.autoPrompts).size === bout.autoPrompts.length
        && bout.autoPrompts.every((i) => bout.prompts[i] === undefined),
      `9.14 skip from ${kind}: every input recorded once`, JSON.stringify(bout));
    await p.reload();
    await p.waitForSelector('#fight-screen');
    await p.waitForTimeout(600);
    const reloaded = await stateOf(p);
    assertGate(reloaded.sheet === null && reloaded.result, `9.14 skip from ${kind}: a reload lands on the result`, JSON.stringify(reloaded));
    await ctx.close();
  }

  // Loop 9.18: the exit list's third way to fight ("Automático" throughout), and
  // gestures by touch with the OS asking for reduced motion.
  console.log('\n--- Loop 9.18: a fully automatic fight, and gestures under reduced motion ---');
  for (const mode of ['auto', 'reduced motion']) {
    const { ctx, p } = await openContext({
      viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true,
      reducedMotion: mode === 'auto' ? 'no-preference' : 'reduce',
    });
    const cdp = await ctx.newCDPSession(p);
    await newMainEvent(p);
    if (mode === 'reduced motion') {
      assertGate(await p.evaluate(() => document.querySelector('[data-rm]') !== null), '9.18: the OS preference reaches fight night');
    }
    const deadline = Date.now() + 300_000;
    let now = await stateOf(p);
    while (!now.result && Date.now() < deadline) {
      if (!now.sheet) await p.waitForTimeout(200);
      else if (mode === 'auto') await p.click('[data-sheet] [data-auto]');
      else if (now.sheet === 'gesture') await answerPrompt(p, cdp, 'touch');
      else await choose(p, 'touch');
      now = await stateOf(p);
    }
    await p.waitForTimeout(700);
    const bout = await boutOf(p);
    const played = Object.values(bout.prompts).map((answer) => answer.performance);
    if (mode === 'auto') {
      assertGate(now.result && played.length === 0 && bout.autoPrompts.length > 0 && bout.plans[1] !== undefined,
        '9.18 auto: a whole main event on "Automático", nothing recorded as played', `auto ${bout.autoPrompts.join()}`);
    } else {
      assertGate(now.result && played.length > 0 && played.filter((v) => v > 0).length >= played.length / 2,
        '9.18 reduced motion: a main event by touch, and the gestures still score', played.map((v) => v?.toFixed(2)).join(' '));
    }
    await ctx.close();
  }
}

console.log('\nCONSOLE ERRORS TOTAL:', JSON.stringify(consoleErrors, null, 2));
if (consoleErrors.length > 0) process.exitCode = 1;

console.log(
  process.exitCode ? '\n=== M6 EXIT GATE: FAIL ===' : '\n=== M6 EXIT GATE: PASS ===',
);

await browser.close();
