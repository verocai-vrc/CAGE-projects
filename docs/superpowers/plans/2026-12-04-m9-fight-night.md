# M9 — Fight Night (and the Language Layer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close M8, then rebuild fight night so the player makes decisions during a fight and carries them out with touch or keyboard gestures, on top of a Brazilian Portuguese language layer.

**Architecture:** The engine stays a pure one-shot function. Each prompt is an *exchange* both corners take part in: the player's action is a recorded input, and the opponent's is its game plan's default. The screen re-simulates with every recorded input after each answer, the way corner calls already work. Gesture difficulty and scoring are pure functions in a new `src/fight/` folder; the gesture components in `/ui` are thin. All player-facing text goes through `t()` and a pt-BR catalog.

**Tech Stack:** TypeScript (strict), Preact, Zustand, Zod, Vitest, Vite; the Playwright driver at `.claude/skills/run-cage/driver.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-04-cage-revamp-design.md` (§4, §5.2, §6 M9, §7). Background: DESIGN.md §6 (engine), §7 (moments), §16.1–16.6 (reachability, seeds, routes, narration).

Loop numbers: Task 0 is Loop 8.9; Tasks 1–19 are Loops 9.0–9.18 in DEVELOPMENT_LOOPS.md.

## Global Constraints

- Player-facing text is pt-BR only, through `t()` and `tn()` (Task 2). Code, comments, docs, tests and commit messages are in English.
- Determinism: no `Math.random`, and no `Date` outside `todayDateString()` (`tests/purity.spec.ts`). The same seed and the same recorded inputs must give an identical `FightResult`, beats and narration.
- `/engine` and `/narration` stay pure (ESLint purity rules, DESIGN.md Appendix B). The new `src/fight/` folder follows the same rules: no DOM, no clock, no `Math.random`.
- Auto-resolve: an unanswered prompt is the plan's default action at performance 0.
- Touch-first at 360px with keyboard parity. Gesture targets are at least 48px. Gestures happen only inside the bottom ~40% of the screen (the "thumb zone"), which has `touch-action: none`, and nothing interactive sits within 24px of the left or right screen edge.
- Fight night keeps no back path; every other screen keeps one (`tests/routes.spec.ts`).
- Budgets (set in Task 1) are enforced by `npm run budget`. Axe must report zero serious or critical findings, and no screen may scroll horizontally at 360px.
- `SAVE_VERSION` may be bumped, discarding careers in progress (pre-launch rule, spec §7).
- The driver runs against the production build served under `/CAGE-projects/` (DEVELOPMENT_LOOPS, note after Loop 8.3). Set `CHROMIUM_PATH` when the Playwright browser cache doesn't match the pinned build.
- Git: work on branch `m9-fight-night`, cut from `master`. Before the first commit, confirm with the user that per-task commits are wanted. Never push without asking. Commit messages carry no `Co-Authored-By` or other Claude attribution line (the user's CLAUDE.md).
- Every task ends with `npm test`, `npm run typecheck` and `npm run lint` passing.

## Review Focus

1. **Reload between answering a prompt and the debounced save.** Resume must neither re-ask an answered prompt nor skip an unanswered one. Pinned by Task 13 (`resumeBeat` tests) and Task 15 (driver: answer, reload at once, assert the next prompt).
2. **An interrupted touch gesture** (`pointercancel` from an OS gesture or an incoming call). The gesture resets and re-arms; it is never scored as a fail. Pinned by Task 12.
3. **The tab hidden mid-gesture.** The gesture's clock pauses and resumes; returning to the tab never causes an instant timeout. Pinned by Task 12.
4. **Key auto-repeat and double taps.** A held Space is one press for `tap`, a charge for `hold`, and counts once per physical press for `mash` (`event.repeat` is ignored). Pinned by Task 12.
5. **"Skip to end" with a panel open** (plan picker, prompt, gesture or corner). Everything left auto-resolves exactly once: no input recorded twice, no panel left on screen. Pinned by Task 15 (`skipToEnd` test plus driver).

---

### Task 0: Close M8 (Loop 8.9)

**Files:**
- Test: `tests/shareCard.spec.ts`
- Modify: `.claude/skills/run-cage/driver.mjs` (reload sweep), `DEVELOPMENT_LOOPS.md` (Loop 8.9 outcome), `README.md` (M8 ticked)

**Interfaces:**
- Consumes: `computeCareerCardData(career)`, `formatShareText(card, playerName)` (`src/career/shareCard.ts`), `buildDailySetup`, `startCareer`, `runBout`; the driver's `SCREENS`, `ensureCareer`, `clearBout`, `ensureBout`, `assertGate`.
- Produces: nothing later tasks use.

- [ ] **Step 1: Branch and commit the pending Loop 8.8 work.** `git checkout -b m9-fight-night`, then commit the uncommitted Loop 8.8 changes (the life-deck cut and Settings) as one commit, "Loop 8.8: life-deck cut and settings". Run `git status`: the tree is clean.

- [ ] **Step 2: Pin the daily card's reproducibility (handed forward from Loop 8.7).**

```ts
it('two players who play the same daily the same way get identical share text', () => {
  const play = () => { /* startCareer from buildDailySetup('2026-08-15', …); 6 bouts via runBout, all auto; return formatShareText(computeCareerCardData(career)!, 'Lutador') */ };
  expect(play()).toBe(play());
});
```

Run `npx vitest run tests/shareCard.spec.ts`. Expected: PASS. It pins existing behaviour.

- [ ] **Step 3: Add the driver's reload sweep.** After the viewport sweep, for every non-dev `SCREENS` entry: set up its state, open the route, wait for its id, `page.reload()`, then `assertGate(…, 'reload at <label> lands on <route>')`. Every route must land on itself, except `/aftermath`, which is session-only and lands on `/hub`, and `/fight`, which resumes the bout.

- [ ] **Step 4: Run the whole gate.** Run `npm run build`, serve `dist/`, then run the driver. Expected: `0 failures`, exit 0. `npm run budget` passes 7/7 and `npm test` is green.

- [ ] **Step 5: Record it.** Add Loop 8.9's outcome table to DEVELOPMENT_LOOPS.md, covering every §16.3 row present, the reload sweep, the keyboard-only and reduced-motion careers, 360px, axe, budgets and tests. Tick M8 in README.md.

- [ ] **Step 6: Commit.** `git commit -m "Loop 8.9: M8 gate"`

---

### Task 1: Design pass, doc alignment, new budgets (Loop 9.0)

**Files:**
- Modify: `DESIGN.md`, `scripts/check-budgets.mjs`, `DEVELOPMENT_LOOPS.md`

**Interfaces:**
- Produces: `BUDGETS` keys `cssRaw`, `cssGzip`, `fontsTotal`, `m9JsDeltaRaw`, `narrationChunkGzip`, `totalGzip`, `rasterTotal`, and `M8_BASELINE_JS_BYTES`.

- [ ] **Step 1: Mockups (human step).** Show the user 2–3 layouts for fight night's prompt flow at 360px: the plan picker, the decision cards, the gesture thumb zone and the "Automático" control. Use the visual companion or the browser pane. **Stop until they choose.** Record the choice, and any change they make to Task 7's catalogue, in Loop 9.0's outcome.

- [ ] **Step 2: Settle M8 and set M9's ceilings.** In `check-budgets.mjs`:
  - add `M8_BASELINE_JS_BYTES` = the eager JS bytes measured at Task 0's close;
  - report M8's delta as settled;
  - replace `BUDGETS` with `cssRaw: 40*KB, cssGzip: 10*KB, fontsTotal: 60*KB, m9JsDeltaRaw: 60*KB` (since M8), `narrationChunkGzip: 24*KB, totalGzip: 220*KB, rasterTotal: 200*KB`;
  - turn the raster check into a byte total, favicon excepted.

  Run `npm run build && npm run budget`. Expected: PASS, with the M9 delta near 0KB.

- [ ] **Step 3: Align DESIGN.md.** Add a top note pointing to the revamp spec. In pillar 3, pillar 6, §7, §12 and §15.9, add one paragraph each: "Amended by the revamp — see the spec, §4." The spec stays the source; do not restate it.

- [ ] **Step 4: Commit.** `git commit -m "Loop 9.0: revamp design pass, DESIGN.md pointers, M9 budgets"`

---

### Task 2: Language core (Loop 9.1)

**Files:**
- Create: `src/i18n/index.ts`, `src/i18n/pt-BR/common.json`
- Modify: `index.html` (`<html lang="pt-BR">`)
- Test: `tests/i18n.spec.ts`

**Interfaces:**
- Produces:
  - `type MessageKey`: the union of keys across every catalog file. Each catalog is imported statically in `src/i18n/index.ts`, and every later catalog file is added to that import list.
  - `t(key: MessageKey, vars?: Record<string, string | number>): string`. `{name}` placeholders; a placeholder with no matching var throws.
  - `tn(base: string, count: number, vars?): string`. Picks `${base}.zero` for 0 when that key exists, otherwise `${base}.${new Intl.PluralRules('pt-BR').select(count)}`. `{count}` is filled automatically.
  - `formatNumber(n: number): string` → `"12.800"`; `formatMoney(n: number): string` → `"US$ 12.800"`; `formatDate(iso: string): string` → `"04/12/2026"`.
  - A duplicate key across catalog files throws when the module loads.

- [ ] **Step 1: Write the failing tests.**

```ts
expect(t('common.week', { n: 3 })).toBe('Semana 3');
expect(() => t('common.week')).toThrow(/n/);
expect(tn('common.fights', 0)).toBe('nenhuma luta');
expect(tn('common.fights', 1)).toBe('1 luta');
expect(tn('common.fights', 2)).toBe('2 lutas');
expect(formatNumber(12800)).toBe('12.800');
expect(formatMoney(12800)).toBe('US$ 12.800');
expect(formatDate('2026-12-04')).toBe('04/12/2026');
expect(() => mergeCatalogs([{ 'a.b': 'x' }, { 'a.b': 'y' }])).toThrow(/a\.b/);
expect(readFileSync('index.html', 'utf8')).toMatch(/<html lang="pt-BR"/);
```

- [ ] **Step 2: Run them.** `npx vitest run tests/i18n.spec.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement** `src/i18n/index.ts` and `common.json` (`"common.week": "Semana {n}"`, `"common.fights.zero": "nenhuma luta"`, `"common.fights.one": "{count} luta"`, `"common.fights.other": "{count} lutas"`). Export `mergeCatalogs(parts: Record<string, string>[]): Record<string, string>` for the duplicate check. Set `lang="pt-BR"` in `index.html`.

- [ ] **Step 4: Run.** `npx vitest run tests/i18n.spec.ts`. Expected: PASS. Then run the full test suite, typecheck and lint.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.1: language layer core (t, tn, pt-BR formatting)"`

---

### Task 3: Fonts cover pt-BR (Loop 9.2)

**Files:**
- Create: `src/ui/styles/fonts/coverage.json` (`{ "unicodes": "<the UNI line>" }`)
- Modify: `src/ui/styles/fonts/README.md` (add `U+00AA,U+00BA` to `UNI`), the three `.woff2` subsets (rebuilt with the README's `fontTools.subset` commands)
- Test: `tests/fontCoverage.spec.ts`

**Interfaces:**
- Produces: `coverage.json`. Task 16's content is checked against it.

- [ ] **Step 1: Write the failing tests.**

```ts
it('coverage.json matches the README UNI line exactly', …);
it('covers ª and º', () => { expect(covered('ª')).toBe(true); expect(covered('º')).toBe(true); });
it('covers every character in every pt-BR catalog and pt-BR content file', () => {
  for (const ch of charactersIn(['src/i18n/pt-BR/*.json', 'src/content/**/pt-BR/**/*.json'])) expect(covered(ch), ch).toBe(true);
});
```

- [ ] **Step 2: Run them.** Expected: FAIL on `ª`/`º` and on the missing `coverage.json`.

- [ ] **Step 3: Implement.** Update the README's `UNI`, rebuild the three subsets per README §3 (Python `fontTools` plus the source fonts the README names), and write `coverage.json`.

- [ ] **Step 4: Run.** Expected: PASS. Then `npm run build && npm run budget`: fonts stay ≤ 60KB.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.2: font subsets cover pt-BR ordinals; coverage test"`

---

### Task 4: The raw-text rule, and front-of-house screens in pt-BR (Loop 9.3)

**Files:**
- Create: `tests/i18n-source.spec.ts`; catalogs `src/i18n/pt-BR/{title,newrun,hub,settings,keys,chargen,reveal,app}.json`
- Modify: `TitleScreen.tsx`, `NewRunScreen.tsx`, `CareerScreen.tsx`, `SettingsScreen.tsx`, `ChargenWrapper.tsx`, `RevealScreen.tsx`, `KeyMap.tsx`, `PortraitEditor.tsx` and `features.ts` (`FEATURE_LABELS` become catalog keys), `src/app.tsx` (deferred loading and error copy), `src/i18n/index.ts` (imports), `driver.mjs`

**Interfaces:**
- Produces: in the driver, `const T = (key) => catalog[key]`, loaded from the same JSON files, and every selector for a converted screen written as `has-text("${T('…')}")`.
- Produces: `PENDING_FILES`, the list in `tests/i18n-source.spec.ts` that Task 5 empties.

- [ ] **Step 1: Write the rule test.** Use the TypeScript compiler API (`typescript` is already a devDependency) to walk every `src/**/*.tsx` except `src/lab/**` and `KitScreen.tsx`. Fail with file:line on:
  - (a) any `JsxText` matching `/\p{L}/u`;
  - (b) a string-literal JSX attribute containing a letter, for `title`, `label`, `eyebrow`, `caption`, `consequence`, `instruction`, `aria-label`, `placeholder` and `alt`;
  - (c) a string or template literal containing a letter directly inside a JSX expression container.

  Files listed in `PENDING_FILES` are skipped.

- [ ] **Step 2: Run it.** Expected: FAIL, listing the hits in the files above.

- [ ] **Step 3: Convert.** Move each listed screen's copy into its catalog in natural pt-BR, then switch the driver's selectors for these screens to `T()`.

- [ ] **Step 4: Run.** The rule test passes (only Task 5's files remain in `PENDING_FILES`). Build, serve `dist/`, and run the driver: its title, new-run, hub, settings, chargen and reveal sections pass.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.3: raw-text rule; front-of-house screens in pt-BR"`

---

### Task 5: The rest of the menus, fight-night chrome, content display text and share text (Loop 9.4)

**Files:**
- Create: catalogs `src/i18n/pt-BR/{camp,life,offers,scout,ladder,aftermath,card,fight,content,share}.json`; `src/i18n/pending.json`; `tests/i18n-pending.spec.ts`
- Modify: `CampScreen`, `LifeScreen`, `OffersScreen`, `ScoutScreen`, `LadderScreen`, `AftermathScreen`, `CareerCardScreen`, `FightScreen` and every component they render (`Walkout`, `TaleOfTheTape`, `Scorecard`, `PlayByPlay`, `CommentaryFeed`, `Ledger`, `FighterIdentity`, `ScoutCard`, `BudgetSplit`, `Meter` labels); `src/career/shareCard.ts`, `src/career/retirement.ts`, `src/career/identity.ts` (descriptor labels become keys); `driver.mjs`
- Keep in `PENDING_FILES`: `MomentBar.tsx` (deleted in Task 8) and `CornerChoice.tsx` (replaced in Task 15)

**Interfaces:**
- Produces: content display keys `content.archetype.<id>.name`, `content.attribute.<key>.label`, `content.weakness.<id>.text`, `content.judge.<id>.name`, `content.judge.<id>.tendency`, `content.descriptor.<id>`, `tier.<prelim|main|title>`.
- Rule *(spec, M9-A)*: structural JSON keeps ids and numbers. Any field shown to the player as prose moves to `content.*` keys. Proper names (people, gyms) stay as they are.
- Produces: `src/i18n/pending.json`, shaped `{ "files": string[] }`. It starts as `["src/content/events/life.json", "src/content/events/amateur.json", "src/content/narration", "src/content/names/nicknames.json"]`.

- [ ] **Step 1: Write the failing tests.** `PENDING_FILES` holds only `MomentBar.tsx` and `CornerChoice.tsx`. In `i18n-pending.spec.ts`: every listed path exists, and the list is a subset of `ALLOWED_PENDING`, a constant equal to the starting list that later milestones shrink. Then: `formatShareText(…)` contains no ASCII-only English words from a denylist (`/\b(Record|Wins|Losses|Grade)\b/`) and renders `US$` purses.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Convert** the files above and update the driver's selectors for them.

- [ ] **Step 4: Run.** The unit tests pass; the full driver passes.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.4: menus, fight-night chrome, content text and share text in pt-BR"`

---

### Task 6: Fight tiers (Loop 9.5)

**Files:**
- Modify: `src/engine/types.ts`, `src/engine/fight.ts`, `src/engine/index.ts`, `src/content/balance.json`, `src/state/schema.ts` (`BalanceSchema`), `src/career/offers.ts`, `OffersScreen.tsx`, `ScoutCard.tsx`, and every reader of `balance.roundsPerFight` (`FightScreen.tsx`, `narration/beats.ts`, `src/lab/*`)
- Test: `tests/tiers.spec.ts`; update `tests/fight.spec.ts`, `tests/offers.spec.ts`

**Interfaces:**
- Produces:
  - `type FightTier = 'prelim' | 'main' | 'title'`
  - `roundsFor(tier: FightTier): number`, which is `balance.tiers[tier].promptsPerRound.length`
  - `promptBudget(tier: FightTier, round: number): number`, which is `balance.tiers[tier].promptsPerRound[round - 1] ?? 0`
  - `tierFor(opponentRanking: number | null, playerHype: number): FightTier`. Returns `'main'` when the opponent is ranked at `balance.mainEventMaxRanking` or better, or when `playerHype ≥ balance.mainEventMinHype`; otherwise `'prelim'`. It never returns `'title'` in M9.
  - `Offer.tier: FightTier`
  - `simulateFight(a, b, tactics, rng, options?: FightOptions)` with `FightOptions = { tier?: FightTier; momentOverrides?: MomentOverrides }` for now. The tier defaults to `'main'`. Task 8 replaces `momentOverrides`.
- `balance.json`: remove `roundsPerFight`; add `"tiers": { "prelim": { "promptsPerRound": [1,1,1] }, "main": { "promptsPerRound": [2,2,3] }, "title": { "promptsPerRound": [3,3,3,3,3] } }`, `"mainEventMaxRanking": 6`, `"mainEventMinHype": 60`.

- [ ] **Step 1: Write the failing tests.**

```ts
expect(roundsFor('prelim')).toBe(3); expect(roundsFor('main')).toBe(3); expect(roundsFor('title')).toBe(5);
expect(promptBudget('main', 3)).toBe(3); expect(promptBudget('prelim', 4)).toBe(0);
expect(tierFor(6, 0)).toBe('main'); expect(tierFor(7, 59)).toBe('prelim');
expect(tierFor(null, 60)).toBe('main'); expect(tierFor(null, 59)).toBe('prelim');
// a title-tier decision goes five rounds, scored five times
const r = decisionFightFor('title'); expect(r.endRound).toBe(5); expect(r.scorecards[0].roundScores).toHaveLength(5);
// every slate offer carries the tier tierFor gives it
for (const o of slateFor(input)) expect(o.tier).toBe(tierFor(o.ranking, input.career.hype));
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.** The engine loops `roundsFor(options.tier ?? 'main')` rounds; judging scores however many rounds were fought; offers carry `tier`; the offer and scout screens show `t('tier.' + tier)`.

- [ ] **Step 4: Run.** All tests pass, including the lab's M1 gates, since main is still three rounds.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.5: fight tiers"`

---

### Task 7: The situation and action catalogue, and the game plans, as data (Loop 9.6)

**Files:**
- Create: `src/content/actions.json`, `src/content/plans.json`
- Modify: `src/engine/types.ts`, `src/state/schema.ts` (`ActionCatalogSchema`, `GamePlansSchema`), `src/content/index.ts` (exports `actions`, `gamePlans`)
- Test: `tests/catalog.spec.ts`

**Interfaces:**
- Produces (in `engine/types.ts`):

```ts
export type PromptSituation = 'feetOffence' | 'feetDefence' | 'takedownTheirs' | 'takedownYours'
  | 'groundTop' | 'groundBottom' | 'subTheirs' | 'subYours' | 'hurtYou' | 'hurtThem';
export type Gesture = 'tap' | 'swipe' | 'hold' | 'mash' | 'none';
export type GamePlanId = 'groundEarly' | 'distance' | 'pressure' | 'counter';
export type Immediate = 'takedown' | 'defendTakedown' | 'escape' | 'sub' | 'defendSub' | 'abandon';
export interface WindowMods { ticks: number; ownStriking?: number; ownDefence?: number; power?: number;
  drain?: number; takedownChance?: number; groundStriking?: number; control?: number; escape?: number }
export interface ActionDef { id: string; situation: PromptSituation; gesture: Gesture; pillar: Pillar; base: number;
  immediate?: Immediate; strikeOnSuccess?: true; standOnSuccess?: true; onSuccess: WindowMods; onFail: WindowMods }
export interface GamePlan { id: GamePlanId; tactics: TacticId[]; defaults: Record<PromptSituation, string>; fitsArchetypes: string[] }
```

`WindowMods` fields belong to the acting side. `ownStriking` adds to its strikes; `ownDefence` adds to its striking defence (standing and ground); `power` multiplies its power; `drain` adds to its per-tick stamina drain; `takedownChance` overrides its per-tick takedown chance; `groundStriking` adds to its strikes from top; `control` resists the opponent's escapes while it is on top; `escape` adds to its own escapes from bottom. The engine ignores `gesture`.

- Starting catalogue (Task 10 tunes the numbers). Every window lasts `ticks: 8` unless marked 16.

| Situation | Action | Gesture | Pillar | Base | Immediate | On success | On fail |
|---|---|---|---|---|---|---|---|
| feetOffence | `pressure` | tap | striking | 0 | — | ownStriking +12, drain +0.15 | ownStriking +4, ownDefence −6, drain +0.15 |
| feetOffence | `counter` | swipe | striking | 0 | — | ownDefence +10, ownStriking +4 | ownDefence −4 |
| feetOffence | `shoot` | hold | grappling | 0 | takedown | — | drain +0.1 |
| feetDefence | `slip` | swipe | striking | 0 | — | ownDefence +10, ownStriking +4 | ownDefence −6 |
| feetDefence | `cover` | hold | durability | +4 | — | ownDefence +14, ownStriking −8 | ownDefence +6, ownStriking −8 |
| feetDefence | `clinch` | tap | grappling | 0 | — | ownStriking −10, ownDefence +10, takedownChance 0.08 | ownDefence −4 |
| takedownTheirs | `sprawl` | swipe | grappling | +6 | defendTakedown | — | — |
| takedownTheirs | `counterKnee` (strikeOnSuccess) | tap | striking | −4 | defendTakedown | power ×1.2 | drain +0.1 |
| takedownYours | `drive` | mash | grappling | +6 | takedown | — | drain +0.15 |
| takedownYours | `abort` | none | grappling | 0 | abandon | — | — |
| groundTop | `groundAndPound` | mash | striking | 0 | — | groundStriking +12, control −6 | groundStriking +4, control −10 |
| groundTop | `hunt` | hold | grappling | 0 | sub | — | control −8 |
| groundTop | `stayHeavy` | tap | grappling | +4 | — | control +10, groundStriking −6 | control +4, groundStriking −6 |
| groundBottom | `getUp` | mash | grappling | +4 | escape | — | drain +0.15 |
| groundBottom | `tieUp` | hold | grappling | +4 | — | ownDefence +12, escape −4 | ownDefence +4 |
| groundBottom | `subFromGuard` | tap | grappling | −10 | sub | — | ownDefence −6 |
| subTheirs | `defend` | hold | grappling | +6 | defendSub | — | — |
| subTheirs | `scrambleOut` (standOnSuccess) | mash | grappling | 0 | defendSub | — | drain +0.1 |
| subYours | `tighten` | hold | grappling | +4 | sub | — | — |
| subYours | `release` | none | grappling | 0 | abandon | control +4 | — |
| hurtYou (16) | `shell` | hold | durability | +6 | — | ownDefence +16, ownStriking −10 | ownDefence +6, ownStriking −10 |
| hurtYou (16) | `clinchUp` | tap | grappling | 0 | — | ownStriking −12, ownDefence +12, drain −0.1 | ownDefence −4 |
| hurtYou (16) | `fireBack` | tap | striking | −4 | — | ownStriking +12, power ×1.15, ownDefence −10 | ownDefence −14 |
| hurtThem | `swarm` | mash | striking | 0 | — | ownStriking +14, power ×1.3, drain +0.3 | ownStriking +6, ownDefence −8, drain +0.3 |
| hurtThem | `patient` | tap | striking | +4 | — | ownStriking +4, power ×1.1 | — |

| Plan | Tactics by round (the last one repeats) | Fits | Defaults, in situation order (feetOffence, feetDefence, takedownTheirs, takedownYours, groundTop, groundBottom, subTheirs, subYours, hurtYou, hurtThem) |
|---|---|---|---|
| `groundEarly` | shootTakedowns, balanced | wrestler | shoot, clinch, sprawl, drive, stayHeavy, getUp, defend, tighten, clinchUp, swarm |
| `distance` | balanced | allrounder | counter, slip, sprawl, abort, groundAndPound, getUp, scrambleOut, tighten, shell, patient |
| `pressure` | pressPace | striker | pressure, slip, counterKnee, drive, groundAndPound, getUp, scrambleOut, tighten, fireBack, swarm |
| `counter` | protectLead, balanced | — | counter, slip, sprawl, abort, stayHeavy, tieUp, defend, tighten, shell, patient |

- [ ] **Step 1: Write the failing tests.** Every situation has 2–3 actions; action ids are unique; gesture `none` appears only on `abandon` actions; every plan default names an action of that situation; each archetype id in `archetypes.json` appears in exactly one plan's `fitsArchetypes`; every `ticks` is greater than 0; `strikeOnSuccess` only with `defendTakedown`; `standOnSuccess` only with `defendSub`.

- [ ] **Step 2: Run them.** Expected: FAIL (no files).

- [ ] **Step 3: Write the two JSON files from the tables, plus their Zod schemas, and load them through `loadContent`.**

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.6: situation/action catalogue and game plans as data"`

---

### Task 8: Prompts in the engine; moments retire (Loop 9.7)

**Files:**
- Create: `src/engine/prompts.ts` (situation detection, exchange resolution, window bookkeeping), `tests/prompts.spec.ts`
- Modify: `src/engine/fight.ts`, `src/engine/types.ts`, `src/engine/index.ts`, `balance.json` and its schema, `src/career/bout.ts`, `src/narration/types.ts`, `src/narration/beats.ts`, `src/narration/manifest.ts`, `src/content/narration/fallback.json` (pt-BR fallback lines for the three new beat kinds), `FightScreen.tsx` (compile only: every prompt auto-resolves, `MomentBar` removed), `src/lab/simulate.ts`
- Delete: `src/ui/components/MomentBar.tsx`, its module CSS, `tests/moment.spec.ts`, and `MomentBar.tsx` from `PENDING_FILES`

**Interfaces:**
- Produces (`engine/types.ts`, `engine/index.ts`):

```ts
export interface PromptInput { action: string; performance: number }   // performance clamped to [-1, 1]
export type PromptInputs = Record<number, PromptInput>;                 // by prompt index, 0-based, fight-wide
export interface FightOptions {
  tier?: FightTier;                                                     // default 'main'
  plans?: Record<string, Record<number, GamePlanId>>;                   // fighter id -> round -> plan (round 1 = pre-fight)
  prompts?: PromptInputs;                                               // side a's recorded answers
  policy?: (situation: PromptSituation, defaultAction: string) => PromptInput | null; // lab hook for unrecorded prompts
  cutWork?: Record<number, boolean>;                                    // used from Task 9
}
// new FightEvent variants
| { t: 'gamePlan'; round: number; who: string; planId: GamePlanId }
| { t: 'prompt'; round: number; index: number; situation: PromptSituation; action: string; opponentAction: string;
    outcome: 'success' | 'fail'; played: boolean; self: { stamina: number; hurt: boolean; cut: number } }
export function defaultPlanFor(archetype: string): GamePlanId           // via plans.json fitsArchetypes
export function actionById(id: string): ActionDef
```

- Removed: `MomentKind`, `MomentOutcome`, `MomentPerformance`, `MomentOverrides`, the `playerMoment` event, `maybeMoment`, `resolveMoment`; and from balance `maxMomentsPerFight`, `momentTriggerChance`, `kMoment`, `momentSkillSwing`, `momentSuccessStrikingBonus`, `momentFailStrikingPenalty`.
- Added to balance: `"kPrompt": 16`, `"promptSkillSwing": 12`, `"promptSubBonus": 15`.
- `RunBoutInput` loses `momentOverrides` and gains `tier`, `plans: Record<number, GamePlanId>` (the player's) and `prompts`.
- Beat kinds: `'moment'` is removed; `'plan'`, `'promptSetup'` and `'promptOutcome'` are added, and all three are mandatory. A `prompt` event yields a `promptSetup` beat (`throughEvent` = the prompt's event index − 1) and a `promptOutcome` beat (`throughEvent` = the prompt's event index).

**Engine rules** (the implementer cannot infer these):
1. **Plans.** The plan for side *s* in round *r* is the latest `plans[s.id][k]` with k ≤ r, falling back to `defaultPlanFor(archetype)`. The effective tactic is `tactics[s.id].rounds[r]`, else `plan.tactics[min(r, len) − 1]`. Emit `gamePlan` for side a in round 1 and at the start of any round where its plan changes.
2. **Check-boundary prompts.** At every tick with `tick % ticksPerCheck === 0` before a finish, draw `rng.next()` **unconditionally**. With `budgetLeft = promptBudget(tier, round) − promptsThisRound` and `checksLeft = ticksPerRound / ticksPerCheck − checksDoneThisRound`, a prompt fires when `budgetLeft > 0 && draw < budgetLeft / checksLeft`. The situation:
   - standing: `feetOffence` if side a has the initiative, else `feetDefence`. Initiative goes to the previous check's winner in this round; on `'even'` or at a round's start, a fresh draw `< 0.5` gives it to side a;
   - side a on top: `groundTop`;
   - side b on top: `groundBottom`.
3. **Event prompts.** When a takedown attempt or a submission attempt is about to resolve and `budgetLeft > 0`, it becomes a prompt (`takedownYours`/`takedownTheirs`, `subYours`/`subTheirs`) that consumes one budget, and the exchange replaces the default roll. With no budget left, the attempt rolls exactly as today, minus the old moment tilt.
4. **Hurt prompts.** When `rocked` flips to true for either side, emit a mandatory prompt that consumes no budget: `hurtYou` if side a is rocked, else `hurtThem`.
5. **The exchange.**
   - `actionA` is the recorded input's action, else `policy`'s, else the plan default; `perf` is the input's performance, else 0.
   - `actionB` is side b's plan default for the mirrored situation (feetOffence↔feetDefence, takedownTheirs↔takedownYours, groundTop↔groundBottom, subTheirs↔subYours, hurtYou↔hurtThem).
   - Exactly one draw: `success = rollLogistic(pillarA·staminaA/100 + actionA.base + perf·promptSkillSwing, pillarB·staminaB/100 + actionB.base, kPrompt, rng)`.
   - Push the `prompt` event, then apply: side a takes `actionA.onSuccess` (or `onFail`); side b takes `actionB.onFail` (or `onSuccess`). A side's new window replaces its old one.
   - Then the immediate effect:

   | Immediate | On success | On fail |
   |---|---|---|
   | `takedown` (a attacks) | a is on top: `takedown` success event, then `position: topControl` | `takedown` fail event |
   | `defendTakedown` (b attacks) | b's takedown fails; with `strikeOnSuccess`, a lands a free `applyStrike` | b takes top position |
   | `escape` | position becomes standing, with its event | nothing |
   | `sub` (a attacks) | `rollFinish(subAttack + promptSubBonus, subDefense, kFinish)` | `submissionAttempt` with `escaped: true`, no finish roll |
   | `defendSub` (b attacks) | `submissionAttempt` with `escaped: true`; with `standOnSuccess`, position becomes standing | the usual finish roll |
   | `abandon` | no attempt event at all | — |

6. **Windows.** Apply them in the contested rolls:
   - standing strike: attacker `ownStriking`, defender `ownDefence`;
   - ground strike: top `groundStriking`, bottom `ownDefence`;
   - escape roll: bottom `escape` against top `control`;
   - `takedownChance` replaces the per-tick takedown chance;
   - `power` multiplies alongside the tactic's power multiplier;
   - `drain` adds to the per-tick drain, never below zero.
7. **`played`** is true only when `prompts[index]` exists. The `self` field records side a's stamina, rocked state and cut level (0 until Task 9) at the moment of the prompt.

- [ ] **Step 1: Write the failing tests** (`tests/prompts.spec.ts`):

```ts
it('same seed and inputs give identical events, twice', …);
it('an input never changes anything before its prompt', () => {
  // auto run; for each prompt k: re-run with {k: {action: <another action of that situation>, performance: 1}}
  // expect(events.slice(0, iK)).toEqual(autoEvents.slice(0, iK)) where iK = index of prompt k's event
});
it('auto equals the default action at performance 0, except played', …);
it('check-boundary and event prompts per round never exceed promptBudget(tier, round)', …); // hurt prompts excluded
it('a hurt prompt follows every knockdown, even with the round budget spent', …);
it('no prompt after a finish', …);
it('an abandon action emits no takedown or submission event', …);
it('a prompt event comes before its consequence events', …);  // e.g. drive success -> takedown, then position
it('a takedown or sub attempt with no budget left emits no prompt', …);
```

  Update `tests/fight.spec.ts` (determinism), `tests/reachability.spec.ts` (new variants `gamePlan` and `prompt:<situation>:<success|fail>:<played|auto>`; the `playerMoment:*` variants are removed), and `tests/beats.spec.ts` (the new beat kinds).

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement** the engine rules in `src/engine/prompts.ts`, wired from `fight.ts`. Delete the moment code. Update `bout.ts`, beats, the manifest, the fallback lines (pt-BR, at least 2 per new kind), the lab, and `FightScreen` so it compiles and plays every prompt as auto.

- [ ] **Step 4: Run.** `npm test`. Expected: PASS, except the lab's M1 gates may fail, because auto prompts change the balance. If they do, mark the three M1 gate tests `it.fails`, each with a `// re-enabled in Task 10` comment, and Task 10 must re-enable them.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.7: prompts in the engine; moments retire"`

---

### Task 9: Cuts and the corner's new inputs (Loop 9.8)

**Files:**
- Modify: `src/engine/prompts.ts` or `fight.ts`, `types.ts`, `balance.json` and its schema, `narration/beats.ts`, `narration/manifest.ts`, `narration/types.ts`
- Test: `tests/cuts.spec.ts`

**Interfaces:**
- Produces: the events `{ t: 'cut'; round; who; level }` and `{ t: 'cutWork'; round; who; level }` (the level after the work); the beat kind `'cut'` (optional, salience 40); the corner beat's fact `workCut: boolean`.
- Balance: `"cutMinDamage": 3`, `"cutChance": 0.05`, `"cutDefencePenalty": 3`, `"cutWorkAutoLevel": 2`.

**Rules:**
- Each landed strike with `damage ≥ cutMinDamage` draws `rng.next() < cutChance` and, on a hit, raises the defender's cut level by one (maximum 3, emitting a `cut` event).
- A cut fighter's `ownDefence` drops by `cutDefencePenalty × level`.
- At the start of every round r > 1: side a works the cut if `cutWork[r]` is recorded as true, or, when nothing is recorded, if its cut level ≥ `cutWorkAutoLevel`. Side b always follows the automatic rule.
- Working a cut with level > 0 lowers it by one and emits `cutWork`.
- When side a works its cut in round r, its tactic for round r is the previous round's effective tactic, and any recorded `tactics.rounds[r]` is ignored (instructions forgone).
- The `prompt` event's `self.cut` carries side a's level.

- [ ] **Step 1: Write the failing tests.** Cuts happen only on landed strikes with damage ≥ 3; the level never exceeds 3; working a cut lowers it by one and emits `cutWork`; the automatic rule works a cut at level 2; recorded cut work overrides that round's tactic call; determinism; the reachability manifest includes `cut` and `cutWork`.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.8: cuts and corner cut work"`

---

### Task 10: Lab policies, skill gates, retune (Loop 9.9)

**Files:**
- Modify: `src/lab/simulate.ts`, `src/lab/report.ts`, `src/lab/LabScreen.tsx`, `src/content/balance.json` and `actions.json` (tuning), `tests/lab.spec.ts`

**Interfaces:**
- Produces: `PairingOptions` gains `policy?: 'auto' | 'perfect' | 'worst'` (side a's prompts take the default action at performance 0, +1 or −1, through `FightOptions.policy`), `mirror?: boolean` (each pairing runs with each archetype as side a), and `boost?: number` (side b's attributes +N, clamped to 100). `report.ts` gains `skillSwing(records)` and `decisionSwing(records)`; the second is reported, not gated.

- [ ] **Step 1: Write the failing gates** (n = 4000 per cell, fixed seeds):

```ts
it('M1 gates hold with auto prompts, mirrored', …);                 // the three existing gates, re-enabled
it('auto prompts are neutral: mirror win rate for side a is within 47–53%', …);
it('perfect play between equal fighters wins at most 75%', …);
it('worst play between equal fighters still wins at least 25%', …);
it('perfect play against a +15 opponent wins at most 40%', …);
```

- [ ] **Step 2: Run them.** Expected: some FAIL.

- [ ] **Step 3: Tune.** Edit only `balance.json` and the numbers in `actions.json` (pillar 5: never engine code), re-running the lab until every gate passes. Show the skill-swing and decision-swing tables on `#/lab`.

- [ ] **Step 4: Run.** `npx vitest run tests/lab.spec.ts`. Expected: PASS. Record the measured table in Loop 9.9's outcome.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.9: lab prompt policies, skill gates, retune"`

---

### Task 11: Gesture difficulty and scoring, pure (Loop 9.10)

**Files:**
- Create: `src/fight/qte.ts`, `tests/qte.spec.ts`
- Modify: `balance.json` (`qte` block) and its schema

**Interfaces:**
- Produces:

```ts
export type Dir = 'left' | 'right' | 'up' | 'down';
export type GestureSpec =
  | { gesture: 'tap'; zoneStart: number; zoneWidth: number; periodMs: number }
  | { gesture: 'swipe'; direction: Dir; windowMs: number; tellMs: number }
  | { gesture: 'hold'; sweetStart: number; sweetWidth: number; chargeMs: number }
  | { gesture: 'mash'; tapsNeeded: number; timeMs: number }
  | { gesture: 'none' };
export interface QteInput { action: ActionDef; player: Attributes; opponent: Attributes;
  self: { stamina: number; hurt: boolean; cut: number }; firstTime: boolean; seed: string }
export function qteSpec(input: QteInput): GestureSpec
export function scoreTap(position: number | null, spec: TapSpec): number     // position of the marker in [0,1] at the tap
export function scoreSwipe(dir: Dir | null, reactionMs: number, spec: SwipeSpec): number
export function scoreHold(charge: number | null, spec: HoldSpec): number    // charge in [0,1] at release
export function scoreMash(taps: number, spec: MashSpec): number
```

- **Difficulty** *(starting values in `balance.qte`)*. The state multiplier is `m = (stamina < 30 ? 0.8 : 1) × (hurt ? 0.8 : 1) × (1 − 0.08·cut) × (firstTime ? 1.5 : 1)`. It applies to tap `zoneWidth`, swipe `windowMs`, hold `sweetWidth` and mash `timeMs`, before clamping.

| Gesture | Formula | Clamp |
|---|---|---|
| tap | `zoneWidth = 0.18 + ((technique+speed)/2 − 50)·0.003 − (opponent.speed − 50)·0.002`; `periodMs = 1300` | width [0.10, 0.40] |
| swipe | `windowMs = 650 + (speed − 50)·4 + (fightIQ − 50)·2`; `tellMs = (fightIQ − 30)·5` | window [450, 900]; tell [0, 300] |
| hold | `sweetWidth = 0.16 + (stat − 50)·0.003`, where stat is power (striking), max(wrestling, groundControl) (grappling) or chin (durability); `chargeMs = 1200` | width [0.10, 0.30] |
| mash | `tapsNeeded = round(12 + (oppStat − ownStat)·0.12)`, using wrestling against wrestling (grappling) or opponent chin against own power (striking); `timeMs = 2500·(0.6 + 0.4·stamina/100)` | taps [6, 20] |

- **Seeded parts**, from `mulberry32(seedFromString(seed))`, where `seed` is `${boutSeed}:prompt:${index}`: tap `zoneStart` is drawn in [0.2, 0.8 − width]; hold `sweetStart` in [0.45, 0.9 − width]; the swipe direction is `down` for `sprawl`, `up` for `getUp`, and otherwise drawn from the four directions.
- **Scoring:**

| Gesture | Inside the target | Outside or failed |
|---|---|---|
| tap | `1 − 0.5·|pos − centre|/(width/2)`, so [0.5, 1] | `−min(1, distance/0.25)`; no tap is −1 |
| swipe | correct direction within the window: `1 − 0.5·reaction/window` | wrong direction, a timeout or a swipe before the cue: −1 |
| hold | inside the sweet spot: `1 − 0.5·|c − mid|/(w/2)` | early release: `−min(1, (start − c)/start)`; reaching charge 1 or never releasing: −1 |
| mash | `clamp(2·taps/needed − 1, −1, 1)` | — |

- [ ] **Step 1: Write the failing tests.**

```ts
expect(scoreTap(spec.zoneStart + spec.zoneWidth / 2, spec)).toBe(1);
expect(scoreTap(spec.zoneStart, spec)).toBeCloseTo(0.5);
expect(scoreTap(null, spec)).toBe(-1);
expect(scoreMash(0, m)).toBe(-1); expect(scoreMash(m.tapsNeeded / 2, m)).toBeCloseTo(0); expect(scoreMash(m.tapsNeeded, m)).toBe(1);
expect(scoreHold(1, h)).toBe(-1); expect(scoreSwipe('left', 100, { ...s, direction: 'right' })).toBe(-1);
// monotonic: more speed widens the tap zone and the swipe window; more fight IQ lengthens the tell
// clamps hold at attribute 0 and 100; stamina 20 shrinks the window by 0.8x; firstTime widens it by 1.5x before clamping
// the same seed gives the same spec, and sprawl always cues 'down'
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement** `qte.ts` and the `qte` block in balance.

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.10: gesture difficulty and scoring"`

---

### Task 12: Gesture components (Loop 9.11)

**Files:**
- Create: `src/fight/gestures.ts` (the pure state machine), `src/ui/gestures/GesturePad.tsx`, `src/ui/gestures/GesturePad.module.css`, `tests/gestures.spec.ts`

**Interfaces:**
- Produces:

```ts
// src/fight/gestures.ts — pure, no DOM, no clock; times are passed in
export type GestureEvent =
  | { type: 'start'; t: number } | { type: 'down'; t: number } | { type: 'up'; t: number }
  | { type: 'swipe'; dir: Dir; t: number } | { type: 'press'; t: number; repeat: boolean }
  | { type: 'cancel' } | { type: 'hide'; t: number } | { type: 'show'; t: number } | { type: 'tick'; t: number };
export interface GestureState { phase: 'armed' | 'running' | 'done'; startedAt: number; pausedAt: number | null;
  pausedMs: number; taps: number; downAt: number | null; result: number | null }
export function initialGesture(): GestureState
export function stepGesture(spec: GestureSpec, state: GestureState, event: GestureEvent): GestureState
// src/ui/gestures/GesturePad.tsx
export function GesturePad(props: { spec: GestureSpec; onResolve: (performance: number) => void }): JSX.Element
```

- **The machine:**
  - Elapsed time = `t − startedAt − pausedMs`.
  - A `tap` scores the marker position `((elapsed % periodMs) / periodMs)` at its first `down` or `press`.
  - A `swipe` scores its direction against the cue, counting reaction from `tellMs`.
  - A `hold` charges from `down` (or a non-repeat Space `press`) to `up`.
  - A `mash` counts `down` and non-repeat `press` events until `timeMs`.
  - `tick` past the time limit finishes with the scoring function's timeout value.
  - `cancel` returns to `armed` with no result.
  - `hide` and `show` add to `pausedMs`.
  - Events after `done` are ignored.
- **The pad:** it renders in the thumb zone (bottom 40%, `touch-action: none`, 24px side insets, targets ≥ 48px) and maps pointer, keyboard (Space and Enter, arrows) and `visibilitychange` events into the machine, with `requestAnimationFrame` sending `tick`. The sweeping marker stays under `[data-rm]`, as essential motion.
- **For the driver:** the pad's root carries `data-gesture` plus that gesture's spec fields as attributes (`data-zone-start`, `data-zone-width`, `data-period-ms`, `data-direction`, `data-window-ms`, `data-tell-ms`, `data-sweet-start`, `data-sweet-width`, `data-charge-ms`, `data-taps-needed`, `data-time-ms`) and `data-started-at` (the `performance.now()` value at start). Task 15's `answerPrompt` reads these to act at the right moment.

- [ ] **Step 1: Write the failing tests** (`tests/gestures.spec.ts`, pure). The first three pin Review Focus 2–4:

```ts
it('cancel resets to armed with no result', …);                                           // Review Focus 2
it('time while hidden does not count toward the limit', …);                               // Review Focus 3
it('a repeated keydown does not count for mash and does not end a hold', …);              // Review Focus 4
it('a second tap after done is ignored', …);
it('timing out scores the timeout value (-1)', …);
it('each gesture resolves with its scoring function output', …);
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement** the machine and the pad. Add a `#/kit` gallery entry for each gesture so the driver can screenshot them.

- [ ] **Step 4: Run.** Unit tests pass. In the driver, at 360px on a touch context (`hasTouch: true`), each gesture resolves through `#/kit`: tap at the zone's centre, swipe the cued direction, release the hold at the sweet spot, mash enough taps.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.11: gesture state machine and pad"`

---

### Task 13: The saved bout, version 11, and resume (Loop 9.12)

**Files:**
- Modify: `src/career/bout.ts`, `src/state/schema.ts`, `src/state/persist.ts` (`SAVE_VERSION = 11`), `OffersScreen.tsx` and `ScoutScreen.tsx` (pass `offer.tier`)
- Create: `src/fight/resume.ts`, `tests/resume.spec.ts`
- Test: update `tests/bout.spec.ts`, `tests/persist.spec.ts`

**Interfaces:**
- Produces:

```ts
export interface ActiveBout {
  index: number; slot: number; tier: FightTier;
  plans: Record<number, GamePlanId>;   // the player's plan by round; 1 = pre-fight
  tactics: Record<number, TacticId>;   // corner tactic calls by round
  cutWork: Record<number, boolean>;    // corner cut work by round
  prompts: PromptInputs;               // answered prompts by index
  autoPrompts: number[];               // prompt indexes resolved with "Automático"
  roundsRevealed: number;
}
export function newActiveBout(index: number, slot: number, tier: FightTier): ActiveBout
export interface RunBoutInput { careerSeed: string; index: number; player: Fighter; opponent: Fighter; cutQuality: CutQuality;
  tier: FightTier; plans: Record<number, GamePlanId>; tactics: Record<number, TacticId>; cutWork: Record<number, boolean>; prompts: PromptInputs }
// src/fight/resume.ts
export function resumeBeat(beats: Beat[], bout: Pick<ActiveBout, 'prompts' | 'autoPrompts' | 'roundsRevealed'>, events: FightEvent[]): number
```

- `resumeBeat` returns the index of the first beat not yet seen: the later of "the first beat after the last fully revealed round" and "the beat after the `promptOutcome` of the highest handled prompt index". A prompt is handled when its index is in `prompts` or `autoPrompts`. It never returns a position past an unhandled prompt's `promptSetup`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('resumes right after the last handled prompt\'s outcome', …);
it('never skips an unhandled prompt', …);                       // Review Focus 1
it('a version-10 envelope loads as discarded', …);
it('a version-11 bout round-trips through save and load', …);
it('booking an offer copies its tier into the bout', …);
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.12: saved bout v11 and resume"`

---

### Task 14: Plan options from the scouting report (Loop 9.13)

**Files:**
- Create: `src/career/plans.ts`, `tests/plans.spec.ts`

**Interfaces:**
- Consumes: `tendenciesFor(opponent, playerFightIQ, rng)` (`src/career/identity.ts`), `defaultPlanFor`, `gamePlans`.
- Produces:

```ts
export interface PlanOption { plan: GamePlan; recommended: boolean; reason: DescriptorId | null }
export function planOptions(player: Fighter, opponent: Fighter, rng: RNG): PlanOption[]   // all four plans, in plans.json order
```

- **Rules:** the player's `defaultPlanFor(archetype)` is always recommended, with reason `null`. The first shown tendency that maps to a different plan is recommended too, with that tendency as its reason. Never more than two are recommended. The rng is `careerRng(seed, 'bout', index)`-derived and passed in by the caller.

  The mapping: `suspect-chin`→pressure, `chain-wrestler`→distance, `top-control-grinder`→distance, `front-runner`→counter, `pressure-striker`→counter, `technician`→groundEarly, `late-rounds-grinder`→pressure, `granite`→groundEarly, `reads-the-fight`→distance.

  Because the reason comes from `tendenciesFor`, a low-IQ fighter can be shown a false reason (§16.5's honesty rule).

- [ ] **Step 1: Write the failing tests.** The own default is always recommended; at most two are recommended; at fight IQ ≥ 70 the reason is always a true tendency; there is a seeded case under 45 IQ where the reason is false; the result is deterministic for a given rng seed.

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run.** Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.13: plan options from the scouting report"`

---

### Task 15: Fight-night flow: plan picker, prompts, corner, auto, skip (Loop 9.14)

**Files:**
- Create: `src/ui/components/PlanPicker.tsx`, `src/ui/components/PromptPanel.tsx`, `src/ui/components/CornerPanel.tsx` (with module CSS if needed), `src/fight/pending.ts`, `src/fight/chips.ts`, `src/i18n/pt-BR/prompts.json`, `tests/pending.spec.ts`, `tests/chips.spec.ts`
- Modify: `FightScreen.tsx`, `driver.mjs`
- Delete: `src/ui/components/CornerChoice.tsx` (and from `PENDING_FILES`, which ends empty)

**Interfaces:**
- Consumes: `ActiveBout` v11, `runBout`, `resumeBeat`, `planOptions`, `qteSpec`, `GesturePad`, `cornerAdvice`.
- Produces:

```ts
// src/fight/pending.ts
export function pendingPlan(bout: ActiveBout): boolean                                    // plans[1] === undefined
export function pendingPrompt(beats: Beat[], revealed: number, events: FightEvent[], bout: ActiveBout): number | null // the prompt index whose setup beat is next and unhandled
export function skipToEnd(bout: ActiveBout, events: FightEvent[], defaultPlan: GamePlanId): ActiveBout // fills plans[1], adds every unhandled prompt to autoPrompts exactly once
// src/fight/chips.ts
export function actionChip(action: ActionDef): string    // e.g. pressure -> "+ ataque · − fôlego"; drive -> "queda · − fôlego se falhar"
```

- **The flow:**
  1. After the walkout, when `pendingPlan`, show the `PlanPicker`: four `ChoiceCard`s with name, pitch and chip, a "Recomendado" mark and its reason line, and "Automático" for the default plan. The choice sets `plans[1]`, re-simulates and saves.
  2. When `pendingPrompt` returns k, pause after its setup line and show the `PromptPanel`: the situation title, 2–3 `ChoiceCard`s with `actionChip`, and "Automático". A choice opens the `GesturePad` with `qteSpec` (`firstTime` is false until Task 17); gesture `none` resolves at once with performance 0. `onResolve` records `prompts[k]`, re-simulates and saves. "Automático" adds k to `autoPrompts` and saves; there is nothing to re-simulate.
  3. Between rounds the `CornerPanel` shows the tactic cards with the coach's advice, "Cuidar do corte" when the player's cut is above 0 (which disables the tactic cards), and "Mudar o plano". "Automático" takes the coach's recommendation and the automatic cut rule.
  4. "Pular para o fim" applies `skipToEnd` and reveals everything. No panel stays mounted.
  5. While a panel is open, playback's Space and → are disabled. Panels work with Tab and Enter; gestures use their own keys.
  6. Every input is saved through `updateCareer` the moment it's made, and on mount the screen resumes at `resumeBeat`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('pendingPrompt returns k only when its setup beat is next and k is unhandled', …);
it('skipToEnd adds each unhandled prompt exactly once and records no input twice', …);  // Review Focus 5
it('pendingPlan is true until plans[1] is set', …);
it('actionChip summarises the action from its own data', () => { expect(actionChip(actionById('pressure'))).toBe('+ ataque · − fôlego'); });
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement** the components and the flow; write `prompts.json` (situation titles, action labels, chip words, plan names and pitches, corner copy).

- [ ] **Step 4: Driver.**
  - Add a touch context at 360×800 (`hasTouch: true, isMobile: true`) with `answerPrompt(page, mode: 'touch' | 'keyboard')`, which reads the pad's `data-` attributes for the zone, sweet spot and cue, and acts on them.
  - Play a main event fully by touch and another by keyboard.
  - Reload immediately after answering a prompt, then assert the next pending prompt (Review Focus 1).
  - Press "Pular para o fim" with each panel open (Review Focus 5).
  - Update `playFight` and `acceptAFight` to use "Automático" and "Pular para o fim".
  - Take screenshots of the plan picker, prompt, gesture and corner at 360/768/1280, and run axe on each.

- [ ] **Step 5: Run.** `npm test`, then build, serve `dist/` and run the driver. Expected: everything passes; zero serious or critical axe findings; no horizontal scroll at 360px.

- [ ] **Step 6: Commit.** `git commit -m "Loop 9.14: fight-night prompt flow"`

---

### Task 16: Commentary in pt-BR (Loop 9.15)

**Files:**
- Create: `src/content/narration/pt-BR/{action,frame,corner,fallback,prompts}.json`, `src/content/names/pt-BR/nicknames.json`
- Delete: `src/content/narration/*.json` (the English pool, kept in git history as reference) and `src/content/names/nicknames.json`
- Modify: `src/content/narration.ts` (glob `./narration/pt-BR/*.json`), `src/narration/beats.ts` (facts), `src/narration/select.ts` and `src/state/schema.ts` (predicates on the new facts), `src/career/identity.ts` (pt-BR nickname grammar), `scripts/check-content.mjs` (denylist), `tests/coverage.spec.ts` (floors), `src/i18n/pending.json` (remove narration and nicknames)

**Interfaces:**
- Produces beat facts: `plan` → `{ planId }`; `promptSetup` → `{ situation, tier }`; `promptOutcome` → `{ situation, action, opponentAction, outcome, played }`; `cut` → `{ who: 'a' | 'b', level }`; corner → adds `{ workCut, planSwitch }`.
- Nickname content: `nouns: { text, gender: 'm' | 'f', weight… }[]`, `adjectives: { m, f, weight… }[]`, `order: 'nounAdjective'`. `nicknameFor` composes `noun + adjective[gender]` (for example "Martelo Pesado", "Muralha Calada"), plus a standalone pool.
- Floors (new, in `coverage.spec.ts`):
  - `plan` ≥ 2 per plan;
  - `promptSetup` ≥ 3 per situation;
  - `promptOutcome` ≥ 2 per (action, outcome) for actions with a gesture, ≥ 1 per abandon action;
  - `cut` ≥ 6; corner lines with `workCut` ≥ 4;
  - every pre-existing kind keeps at least its current floor (the existing table; 204 lines in total, 60 `colour` lines).
- Denylist additions (`scripts/check-content.mjs`):
  - marks: `jungle fight`, `shooto`, `pfl`, `rizin`, `cage warriors`, `lfa`, `one fc`, `it's time`, `haja coração`;
  - monikers: `minotauro`, `minotouro`, `shogun`, `spider`, `aranha`, `cigano`, `bigfoot`, `pezão`, `jacaré`, `poatan`, `do bronx`, `thug rose`, `cyborg`, `lyoto`, `machida`.

  The rule stays: never widen the denylist to make a hit go away.

- [ ] **Step 1: Write the failing floors and fact tests.** Each new kind is at or above its floor; every line is reached across a seeded sample of bouts (the existing reachability-of-lines check); no line uses a slot it can't fill; the pt-BR pool passes `check-content` and the font-coverage test (Task 3); `nicknameFor` agrees gender for both noun genders.

- [ ] **Step 2: Run them.** Expected: FAIL (no pt-BR pool).

- [ ] **Step 3: Write the pool.** Write it **natively in a Brazilian fight-broadcast voice**, with two voices, the narrator (`pbp`) and the commentator (`colour`), and with no real broadcaster's catchphrase. The English pool is a reference for which beats need covering, never a source to translate.

- [ ] **Step 4: Run.** All tests pass. `npm run budget` shows the narration chunk within `narrationChunkGzip` (24KB).

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.15: commentary and nicknames in pt-BR"`

---

### Task 17: The first fight teaches itself (Loop 9.16)

**Files:**
- Modify: `src/state/settings.ts` (`seenTips: string[]` with `.catch([])`), `src/state/store.ts` (`markTipSeen(gesture: Gesture): void`, `resetTips(): void`), `GesturePad.tsx` (one-line tip on first appearance), `PromptPanel.tsx` (`firstTime` into `qteSpec`), `SettingsScreen.tsx` ("Rever dicas" button), `src/i18n/pt-BR/prompts.json` (`tips.<gesture>`)
- Test: `tests/settings.spec.ts`, `tests/qte.spec.ts`

**Interfaces:**
- Produces: `Settings.seenTips: string[]` (persisted per device in `cage:settings`); `markTipSeen`, `resetTips`.

- [ ] **Step 1: Write the failing tests.**

```ts
it('a gesture tip shows until marked seen, then never again on this device', …);
it('resetTips clears seen tips; a wipe save keeps them', …);
it('firstTime widens the window 1.5x before clamping', …);   // qte.spec
it('a settings envelope with no seenTips loads with []', …);
```

- [ ] **Step 2: Run them.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run.** Expected: PASS. In the driver, a fresh device's first fight shows each gesture's tip once, and "Rever dicas" brings them back.

- [ ] **Step 5: Commit.** `git commit -m "Loop 9.16: first-fight gesture tips"`

---

### Task 18: Pace calibration (Loop 9.17)

**Files:**
- Modify: `driver.mjs` (`timeFight(page, tier)`), `balance.json` (`tiers.*.promptsPerRound`), `FightScreen.tsx` (the beat interval constants, if needed), `DEVELOPMENT_LOOPS.md`

**Interfaces:**
- Produces: `timeFight` measures wall time from the plan picker to "Resultado", with a bot that answers each prompt after a 1.5s decision and then performs its gesture at the spec's ideal point. A title-tier fixture is forced through `editSave` (`activeBout.tier = 'title'`).

- [ ] **Step 1: Measure.** Time three fights per tier. Targets: prelim ≤ 2:30, main ≤ 4:30, title ≤ 8:00, each against a target midpoint of 2, 4 and 7 minutes.

- [ ] **Step 2: Tune** `promptsPerRound`, and the beat interval only if prompts alone can't reach the targets. Re-run the lab (Task 10's gates must still pass).

- [ ] **Step 3: Record** the measurements in Loop 9.17's outcome.

- [ ] **Step 4: Commit.** `git commit -m "Loop 9.17: fight pace calibrated per tier"`

---

### Task 19: M9 gate (Loop 9.18)

**Files:**
- Modify: `DEVELOPMENT_LOOPS.md` (Loop 9.18 outcome), `README.md` (M9 status)

- [ ] **Step 1: Run every check.** All tests; `npm run budget`; the full driver at 360/768/1280 on touch and keyboard contexts and under `reducedMotion: 'reduce'`. Assert the spec's M9 exit list:
  - a fight played by touch, by keyboard, and fully auto;
  - determinism and prefix stability;
  - the M1 gates and skill gates;
  - pace per tier;
  - no English in the menus or on fight night (`i18n-source` and `i18n-pending` pass, and the pending list holds only life events and amateur moments);
  - budgets; zero serious or critical axe findings; no horizontal scroll at 360px.

- [ ] **Step 2: Human steps.** Ask the user, or a playtester, to play one prelim and one main event on a real phone and confirm the gestures feel right. Ask a native speaker to review the commentary and menus. Record both, with any fixes made.

- [ ] **Step 3: Record** Loop 9.18's outcome table and update README's status.

- [ ] **Step 4: Commit.** `git commit -m "Loop 9.18: M9 gate"`
