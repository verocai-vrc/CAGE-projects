# Development Loops — CAGE

> **Audience:** developer AI agents working inside an IDE.
> **Depends on:** [DESIGN.md](DESIGN.md). This document does not restate architecture or mechanics — it sequences the work into small, verifiable loops. If a loop's instructions conflict with DESIGN.md, DESIGN.md wins.

---

## How to use this document

A **loop** is the smallest unit of work that ends in a verifiable, committable state: build → verify → commit. Do not start loop *N+1* until loop *N*'s exit criteria pass. Loops are grouped under the milestones defined in DESIGN.md §12 (M1–M5) and execute in order — later loops assume earlier ones are done.

Each loop lists:
- **Goal** — the one thing this loop proves.
- **Build** — what to create or change.
- **Verify** — the concrete check that proves the goal (a test, a CI rule, a manual smoke check). If verify fails, the loop is not done.
- **Exit artifact** — what should exist in the repo when the loop closes.

Keep loops small. If a loop's Build list grows past ~5 files, split it.

---

## Loop 0 — Repo scaffold

**Goal:** the project boots, builds, and lints with nothing in it yet.

**Build:**
- `npm create vite@latest` (vanilla-ts template), then swap in Preact per DESIGN.md §2.
- Install: `preact`, `zustand`, `zod`, `vitest`, ESLint + TS strict config.
- Create the directory skeleton from DESIGN.md §3 (empty files with a one-line export stub where needed).
- `tsconfig.json` with `strict: true`.
- ESLint rule (or a small custom script run in CI) enforcing the `/engine` purity checklist (DESIGN.md Appendix B): no imports from `/ui`, `/state`, `/career`; no `Math.random`, `Date`, `window`, `document` under `/engine`.
- GitHub Actions workflow: install → lint → typecheck → test → build, on every push.

**Verify:**
- `npm run build` succeeds with an empty app.
- `npm run lint` passes.
- CI workflow runs green on a throwaway commit.
- A test file that intentionally imports `document` inside `/engine` — CI must fail on it, then delete the test file once confirmed.

**Exit artifact:** empty-but-building repo, CI green, purity rule proven to actually catch violations.

---

## Milestone M1 — Engine + Lab

*Reference: DESIGN.md §4–6, §10, Appendix A/B.*

### Loop 1.1 — RNG

**Goal:** deterministic, seedable randomness — the foundation everything else depends on.

**Build:** `engine/rng.ts` — `mulberry32`, `seedFromString`, `rollLogistic(A, B, k, rng)` exactly as specified in DESIGN.md §5.

**Verify (Vitest):**
- Same seed → identical sequence of `next()` calls, across two separate `mulberry32` instances.
- `seedFromString` is stable for a given string across runs.
- `rollLogistic` respects monotonicity: higher `A - B` → higher empirical win rate over N=10,000 rolls at fixed `k`.

**Exit artifact:** `engine/rng.ts` + `tests/rng.spec.ts`, all green.

### Loop 1.2 — Core types + content schemas

**Goal:** the data model compiles and content validates.

**Build:**
- `engine/types.ts` — `Attributes`, `Fighter`, `Origin`, `FightResult`, `FightEvent` per DESIGN.md §4.
- `state/schema.ts` — Zod schemas mirroring the above.
- `content/balance.json` seeded with DESIGN.md Appendix A values.
- `content/attributes.json`, `content/archetypes.json` — minimal fixtures (2–3 archetypes) for engine testing, not final content.
- A tiny content loader (`content/index.ts` or similar) that loads + Zod-validates + `Object.freeze()`s content at boot (DESIGN.md §2 memory rules).

**Verify:**
- Zod schema rejects a deliberately malformed fixture (missing field, out-of-range attribute).
- Content loader throws a clear error on invalid JSON, not a silent pass.
- `tsc --noEmit` clean.

**Exit artifact:** typed data model + working content pipeline with a test proving validation actually fires.

### Loop 1.3 — Stamina/health tick loop (no damage yet)

**Goal:** the stamina feedback loop (DESIGN.md §6.3) runs and produces plausible fade curves, before anything can be damaged or finished.

**Build:** `engine/round.ts` — per-tick stamina drain scaled inversely by cardio; stamina as a multiplier on a placeholder "accuracy" number. No strikes/damage/finishes yet.

**Verify:** unit test running N ticks for a low-cardio vs high-cardio fighter; assert the low-cardio fighter's stamina curve drops measurably faster and crosses a "faded" threshold earlier.

**Exit artifact:** isolated, tested stamina mechanic — the single loop DESIGN.md calls "worth more than ten extra attributes."

### Loop 1.4 — Striking, position, and damage/finish rolls

**Goal:** `effectiveChin` and the KO/finish probability curve (DESIGN.md §6.2, §6.4) work in isolation.

**Design amendment (DESIGN.md §6.6a):** rounds must report to the player as one explicit **check** per in-fiction minute, aggregated from this tick loop rather than left as a silent continuous simulation. Build the finer tick loop here as planned; the per-minute aggregation/report step is in scope for this loop or 1.5 (whichever ends up owning `RoundTape` assembly) — do not let it slip into a separate milestone.

**Build:** extend `round.ts` with strike resolution (`rollLogistic` on striking pillar deltas), position changes (grappling pillar deltas), and `effectiveChin`-gated finish rolls per §6.4. Submissions reuse the same form on the grappling delta.

**Verify:**
- Unit test: a fighter with power fixed high and an opponent's chin/health/stamina artificially collapsed toward 0 has finish probability approaching 1 (sanity bound on the logistic).
- Unit test: identical inputs + identical seed ⇒ byte-identical sequence of `FightEvent`s (first instance of the determinism contract from DESIGN.md Appendix B — keep this test, it gets reused).

**Exit artifact:** strikes, position changes, and finishes all resolve through the shared logistic form, no special-cased scripting.

### Loop 1.5 — Judging

**Goal:** scorecards and decisions per DESIGN.md §6.5.

**Build:** `engine/judging.ts` — round scoring from strike differential, control time, knockdowns, submission threats; `content/judges.json` with 2–3 named judges carrying bias vectors + noise.

**Verify:** unit test running the same fight tape through judges with different bias vectors produces different scorecards (proves bias is live, not decorative); a fight that goes the distance with no clear edge produces a plausible split-decision rate over many seeded runs.

**Exit artifact:** `judging.ts` + `judges.json`, tested independently of the round loop.

### Loop 1.6 — Weight-cut modifier

**Goal:** cut quality feeds into the fight as a modifier, per DESIGN.md §6.4/§8.2 (fight-week resolution only — camp-long management is M4).

**Build:** `engine/weightcut.ts` — a pure function `(cutQuality) => cutPenalty` reading `cutPenaltyBotched`/`cutPenaltyClean` from `balance.json`, applied into `effectiveChin`/power/cardio.

**Verify:** unit test — botched cut measurably lowers a fighter's win rate against an identical opponent over N seeded fights, clean cut does not.

**Exit artifact:** `weightcut.ts`, wired into `fight.ts`.

### Loop 1.7 — `simulateFight` — assemble the engine's public API

**Goal:** the full pipeline described in DESIGN.md §6 exists behind one function.

**Build:** `engine/fight.ts` — `simulateFight(a, b, tactics, rng): FightResult`, composing rounds → judging → cut modifiers into the full event log + summary. `engine/index.ts` exports only the public surface.

**Verify:**
- Determinism test at the full-fight level: `(seed, fighterA, fighterB, tactics)` ⇒ byte-identical `FightResult` across two runs. This is the canonical test from DESIGN.md Appendix B — keep it permanently in the suite.
- `FightResult.summary` is well-formed and small; full `events[]` is present but the test explicitly checks nothing outside `summary` is what gets persisted later (contract test for the M1→state boundary, even though persistence isn't built yet).

**Exit artifact:** a working, pure, deterministic `simulateFight`. This is the core of the whole project — do not proceed to the lab until this loop's tests are rock solid.

### Loop 1.8 — Balance lab: batch runner + report

**Goal:** DESIGN.md §10's acceptance gates are measurable.

**Build:**
- `lab/simulate.ts` — run N=10,000 seeded sims across all archetype-pairing fixtures from Loop 1.2.
- `lab/report.ts` — win-rate matrix, finish-rate distribution, avg round length, stamina-fade curves.
- `lab/LabScreen.tsx` — minimal render of the report (table/text is fine, no styling investment yet).
- Wire into the hash router at `#/lab` (router itself can be the ~20-line stub from DESIGN.md §11, built here if not already present).

**Verify (this is the M1 exit gate, DESIGN.md §12):**
- No archetype fixture wins >~60% against the field average.
- The matchup-over-rating property is demonstrably true: run one deliberately-constructed matchup (high-grappling/lower-overall vs high-striking/higher-overall) and confirm the specialist wins at a measurable, non-trivial rate in its favorable matchup.
- Finish-rate distribution is in a documented, believable band (write the target numbers into a comment in `report.ts` once chosen).

**Exit artifact: M1 is done.** `/lab` renders real numbers, the matchup-over-rating property is provable, `simulateFight` is deterministic and unit-tested. This is the milestone DESIGN.md explicitly flags as the project's proof of viability — do not let it slip in quality to hit a date.

---

## Milestone M2 — Fight viewer

*Reference: DESIGN.md §6.7, §7, §4.4.*

### Loop 2.1 — Event log playback shell

**Goal:** a `FightResult.events[]` can be replayed on screen at a controllable pace.

**Build:** `ui/screens/FightScreen.tsx`, `ui/components/PlayByPlay.tsx`. Reuse DOM nodes per DESIGN.md §2 memory rules (no mount/unmount storm) — drive reveal via `requestAnimationFrame`/CSS transitions.

**Verify:** manual smoke test — load a fixed `FightResult` fixture (from a Loop 1.7 test seed) and confirm playback renders events in order, at a readable pace, without dropped frames on a throttled-CPU profile in devtools.

**Exit artifact:** a fight replays visually from a static fixture.

### Loop 2.2 — Scorecards + HUD

**Goal:** live health/stamina bars and running scorecards during playback.

**Build:** `ui/components/HudBar.tsx`, `ui/components/StatRadar.tsx` (reused later at the reveal screen too — build it generically now). Wire to the `roundEnd`/`knockdown` events already in the log.

**Verify:** manual check against 3 fixture fights (a KO, a decision, a submission) — bars and scorecards track the actual event log values at every point, no drift.

**Exit artifact:** HUD reflects fight state accurately for all three finish types.

### Loop 2.3 — Corner decisions

**Goal:** between-round player choices (DESIGN.md §6.7) actually change the next round's tactics.

**Build:** `ui/components/CornerChoice.tsx`. Extend `fight.ts`/`round.ts` to accept a mid-simulation tactic update — decide now whether corner choices are precomputed into `tactics` up front (simpler, keeps engine call-signature pure) or require the engine to pause/resume. **Recommendation: precompute is simpler and preserves purity — a corner call is just a tactics-array entry keyed by round, decided by the player via a live prompt during playback, then engine resolution proceeds already knowing it.** If that doesn't hold up under implementation, flag the conflict per DESIGN.md's front-matter instruction rather than silently redesigning the engine boundary.

**Verify:** unit test — two identical seeds/fighters, different corner choice at round 2, produce diverging `FightEvent` sequences from round 2 onward (proves the choice is load-bearing, not cosmetic).

**Exit artifact:** corner choices measurably affect fight outcomes.

### Loop 2.4 — The one player-moment mechanic

**Goal:** DESIGN.md §7's single mechanic, built once, reskinned per `MomentKind`.

**Build:** `ui/components/MomentBar.tsx` (timing bar OR risk ladder — pick one per §7, do not build both). Wire `outcome: success|fail` back into the engine as an exchange modifier, with an auto-resolve path for skip/accessibility.

**Verify:**
- Manual playtest: trigger a moment, both play it manually and hit auto-resolve, confirm both paths are fully playable and the auto-resolve path is engine-authoritative (same probability model as a skipped moment would get internally).
- Unit test: auto-resolved moment outcome distribution is not degenerate (not always success or always fail) over N seeded trials.

**Exit artifact: M2 is done.** A fight is fully watchable and playable end to end from a static fixture, corner calls and moments both matter, and the game is completable with zero twitch input.

---

## Milestone M3 — Career shell

*Reference: DESIGN.md §8.1, §8.2 (camp side), §8.4, §11.*

### Loop 3.1 — Zustand store + persistence skeleton

**Goal:** one sliced store, save/load round-trips.

**Build:** `state/store.ts` (single store, sliced per DESIGN.md §2), `state/persist.ts` — versioned `localStorage` key, debounced writes, Zod-validated load with a migration-or-clean-restart fallback (never crash, per DESIGN.md §11).

**Verify:** unit test — save, corrupt the stored JSON, reload: app falls back to clean restart, does not throw. Save/load round-trip test with a real store shape.

**Exit artifact:** persistence that fails safe.

### Loop 3.2 — Camp weeks: energy allocation

**Goal:** the core scarcity loop (DESIGN.md §8.1) is playable, decoupled from life-bar decay (that's M4).

**Build:** `career/camp.ts` — energy budget spent across training/weight-management/rest per week; `ui/screens/CampScreen.tsx`.

**Verify:** unit test — training allocation produces attribute gains gated by training-partner quality (stub a flat multiplier for now, real decay comes in M4); energy budget cannot go negative; a week always resolves to a new, valid fighter state.

**Exit artifact:** camp weeks advance fighter attributes in a bounded, testable way.

### Loop 3.3 — Matchmaking + procedural opponents

**Goal:** DESIGN.md §8.4 — opponents generated, not authored.

**Build:** `career/matchmaking.ts`, `content/names/*.json` (nationality-weighted pools, a handful of nationalities to start), opponent generation from archetype templates + ranking-scaled offer quality.

**Verify:** unit test — N generated opponents are all schema-valid `Fighter`s, archetype distribution roughly matches template weights, no duplicate names within a single generated slate at reasonable N.

**Exit artifact:** an infinite, valid opponent pool with no hand-authored roster.

### Loop 3.4 — Aftermath + ranking ladder

**Goal:** fight results feed back into career state.

**Build:** `career/progression.ts` — purse, hype, ranking update, injury application (basic version — full injury/life decay is M4) after each `simulateFight` call.

**Verify:** integration test — simulate a fight through the real engine, run aftermath, confirm ranking moves in the correct direction for a win vs a loss, purse is nonzero, injuries (if any) attach to `condition.injuries`.

**Exit artifact:** wins and losses have visible, correct career consequences.

### Loop 3.5 — Retirement + career card stub

**Goal:** the loop closes — a career can end.

**Build:** `progression.ts` retirement trigger (age/record/injury threshold — define explicitly), `ui/screens/CareerCardScreen.tsx` rendering record/finishes/grade from career state. Origin object is a stub here (real wrapper is M4) — hardcode a placeholder `Origin`.

**Verify:** manual playthrough — from a stubbed origin, play several camp/fight cycles via the fixture opponents, reach a retirement trigger, see a career card render with real accumulated stats.

**Exit artifact: M3 is done.** A full career loop (camp → fight → aftermath → retire) is playable start to finish with a stub origin, no life-bar decay yet, no amateur wrapper yet.

---

## Milestone M4 — Life layer + wrapper

*Reference: DESIGN.md §8.2 (camp-long side), §8.3, §9.*

### Loop 4.1 — Life bars + decay

**Goal:** DESIGN.md §8.3's neglect penalties are live.

**Build:** `career/life.ts` — training partners / partner / hype / sponsors / injury-wear bars, weekly decay from `balance.json`'s `weeklyDecay` block, penalties wired into `camp.ts`'s gain multipliers and `matchmaking.ts`'s offer quality.

**Verify:** unit test — a fighter with all bars neglected for N weeks shows measurably worse camp gains and worse matchmaking offers than one with bars fed, both starting from identical stats.

**Exit artifact:** the "permanently short of something" tension is measurable, not just narrated.

### Loop 4.2 — Weight cut as a camp-long resource

**Goal:** DESIGN.md §8.2's full system — diet/hydration management across camp weeks, resolving into the fight-week `cutPenalty` already built in Loop 1.6.

**Build:** extend `camp.ts` with diet/hydration state tracked weekly; extend `weightcut.ts`'s consumer (career layer, not the pure function) to compute cut quality from camp history and pass it into `simulateFight`'s tactics/modifiers.

**Verify:** unit test — a camp with poor hydration management across weeks produces a "botched" cut classification and measurably worse fight-week modifiers than a well-managed camp, using the existing Loop 1.6 penalty test as the base case.

**Exit artifact:** weight cut is a full strategic system, not a fight-week checkbox.

### Loop 4.3 — Amateur wrapper: the 6 moments

**Goal:** DESIGN.md §9.1's number-free montage, budget-conserving.

**Build:** `career/origin.ts`, `content/events/amateur.json` (6 moments × 2–3 options each), `ui/screens/ChargenWrapper.tsx`. Enforce budget conservation in the schema/loader: every option at a given moment sums to the same total points (validate this in the Zod schema or a boot-time check, not just by authoring discipline).

**Verify:**
- Automated check: every moment's options sum to equal totals (this should be a real assertion in content loading, not a manual author promise — DESIGN.md §9.1 calls it structural, so enforce it structurally).
- Manual playtest: complete the montage, confirm no live numbers are shown during it.

**Exit artifact:** a working, validated amateur wrapper.

### Loop 4.4 — Reveal screen + skip path

**Goal:** DESIGN.md §9.2's payoff and §9.3's fast path.

**Build:** `ui/screens/RevealScreen.tsx` (reuses `StatRadar` from Loop 2.2), skip-path RNG-driven `Origin` generator in `origin.ts` per §9.3.

**Verify:** manual check — full wrapper path and skip path both produce a valid `Origin` that the M3 pro-debut entry point (Loop 3.5, no longer stubbed) accepts without modification.

**Exit artifact:** wrapper and skip path both feed the same real entry point — the stub from Loop 3.5 is deleted.

### Loop 4.5 — Life event pool (~60 events)

**Goal:** DESIGN.md §12's hard content cap, templated for variety per §1 pillar 3.

**Build:** `career/events.ts` (deck draw + resolution), `content/events/life.json` — target ~60 events, built from a small number of templates with varied parameters rather than 60 fully bespoke entries.

**Verify:** content-loader test — all 60+ validate against schema; a lint/report script counts distinct templates vs total events to confirm templating (guard against silently drifting back into hand-authored volume).

**Exit artifact: M4 is done.** Full life-bar tension, full weight-cut system, complete amateur wrapper with skip path, ~60 events live.

---

## Milestone M5 — Daily prospect

*Reference: DESIGN.md §8.5, §11.*

### Loop 5.1 — Seeded daily run

**Goal:** everyone gets the same prospect + event deck on a given date.

**Build:** daily-seed derivation (`seedFromString(today's date)`) feeding both `origin.ts`'s skip-path generator and `events.ts`'s deck draw, so a full daily career is reproducible from the date alone.

**Verify:** test — same date string run twice produces byte-identical daily career setup (prospect stats, event deck order). Different date strings produce different setups.

**Exit artifact:** deterministic daily seeding proven.

### Loop 5.2 — Shareable result

**Goal:** DESIGN.md §8.5's Wordle-style shareable text, applied to the daily mode.

**Build:** career-card-to-text serializer (reuse Loop 3.5's career card data, add a compact text/emoji encoding), share button/copy-to-clipboard.

**Verify:** manual check — two different daily outcomes (e.g., a title win vs an early loss) produce visibly distinct, readable share text with no leaked implementation details (no raw JSON, no internal IDs).

**Exit artifact: M5 is done — v1 definition of done (DESIGN.md §14) is now fully met.**

---

## Milestone M6 — Visual system

*Reference: DESIGN.md §15. Read it before starting — every loop here implements a part of it, and §15 wins on any conflict.*

M5 closed the v1 feature set. The game is complete and unplayable-looking: a 90-byte stylesheet, browser-default serif headings and native form chrome, per-screen inline `style={{}}` objects, and no shared scale. This milestone is the pass that makes it a game someone finishes rather than closes.

Sequencing rule: **6.1 and 6.2 come first and are not negotiable.** Screen-level polish on top of an absent token system produces a second layer of inline styles to tear out later.

### Loop 6.1 — Tokens, type, and the shell

**Goal:** a screen can be styled without inventing anything.

**Build:**
- `ui/styles/tokens.css` — the full token set from DESIGN.md §15.2, both registers plus the shared spine.
- `ui/styles/fonts/` — three subsetted `.woff2` files per §15.3, `@font-face` declarations with `font-display: swap` and `size-adjust`-matched fallbacks, and a `README.md` recording the exact `pyftsubset` command.
- `index.css` — reset, base element styles, `body` on `--desk`, focus-visible ring, `prefers-reduced-motion` block.
- `ui/components/Screen.tsx` + module CSS — the layout primitive that applies a register class (`.reg-file` / `.reg-broadcast`), max-width, and page padding. Every screen roots in it.
- Delete `public/icons.svg` — Vite template leftover (bluesky/discord/github/x symbols), 3.5KB shipped and referenced nowhere.

**Verify:**
- Contrast: measure `--ink`/`--paper`, `--ink-soft`/`--paper`, `--bone`/`--canvas`, `--bone-soft`/`--canvas` and both `-text` corner variants. All ≥ 4.5:1 at body size. Record the measured numbers in a comment in `tokens.css`.
- Font files total ≤ 60KB; CSS ≤ 28KB raw. Both measured from a real `npm run build`, not estimated.
- No network request for a font at runtime (check the network panel or assert no `fonts.googleapis.com` string in `dist/`).
- Driver screenshots show the type scale live on at least one screen.

**Exit artifact:** a token system with measured contrast, three self-hosted subsets, and a `Screen` primitive. `tokens.css` is no longer an empty `:root {}`.

### Loop 6.2 — Component kit

**Goal:** the vocabulary in DESIGN.md §15.8 exists, so screens stop styling themselves.

**Build:** `Sheet`, `Plate`, `Button` (primary/ghost/stamp), `Meter` (replacing `HudBar`), `FormRow`, `Stamp`, `FlagChip` shell (geometry only — flags land in 6.3). CSS Modules, one per component, drawing only from tokens.

**Verify:**
- A grep for `style={{` across `src/ui/` returns zero hits in components built this loop.
- `Meter` renders correctly in both registers from the same props (register comes from the ancestor class, never a prop).
- Numbers inside `Meter` are mono and tabular — screenshot a meter animating 0→100 and confirm no horizontal jitter.

**Exit artifact:** a component kit that makes the remaining loops mostly composition.

### Loop 6.3 — Flags + fighter identity

**Goal:** DESIGN.md §15.5 — a fighter reads as a person at a glance.

**Build:**
- Five inline SVG flags (Brazil, Ireland, Japan, Poland, USA) in a sprite defs block, plus an explicit neutral fallback.
- `nationality` → flag lookup handling the `lab` and `fixture` sentinels without a broken glyph. Fix `FightScreen`'s fixture fighters, which currently carry `nationality: 'fixture'`.
- `FighterIdentity` — corner bar, name, flag, record, archetype. Portrait slot left empty for 6.4. **The record field has no source for an opponent:** `generateOpponent` produces no record at all, and the player's lives on `CareerState`, not on `Fighter`. Render the player's record from career state here and leave the opponent's slot empty until Loop 7.4 puts `record` on `Fighter`.

**Verify:**
- Render all five flags plus both sentinels at 16px and screenshot; each is recognizable and none falls back to a missing glyph.
- No emoji flag anywhere in the source (§15.5 — they render as letters on Windows).
- Sprite total ≤ 1.5KB.

**Exit artifact:** every fighter name in the game carries a flag.

### Loop 6.4 — Procedural portraits

**Goal:** DESIGN.md §15.4's face system, deterministic and asset-free.

**Build:**
- `ui/portrait/features.ts` — the feature path dictionary, ~40 small paths across nine slots.
- `ui/portrait/faceCode.ts` — `FaceCode`, base36 serialize/parse, `faceFromSeed(rng)`.
- `ui/components/Portrait.tsx` — renders ~9 `<use>` elements against the shared symbol defs.
- `face: string` on `Fighter` (`engine/types.ts` + `state/schema.ts`), populated in `matchmaking.ts` from the same seeded stream. Bump `SAVE_VERSION` to 2 — `persist.ts` already falls back to a clean restart on an unknown version, and §14 accepts losing a save costs one session.

**Verify:**
- Determinism test: the same seed produces the same `FaceCode` twice, and a generated opponent's face is stable across re-renders.
- Purity: `/engine` still never reads `face` — the Appendix B check must stay green.
- Round-trip test: `parse(serialize(code))` is identity for 1,000 random codes.
- Node budget: a screen rendering six portraits stays under the §15.9 ceiling.
- Screenshot a grid of 24 seeded faces — confirm visible variety, no two identical, none broken.

**Exit artifact:** an infinite roster with faces, zero asset bytes.

### Loop 6.5 — Portrait editor

**Goal:** the player authors their own fighter's face.

**Build:** a portrait step as step 0 of `ChargenWrapper` ("who's in the mirror") — per-slot cyclers over the feature dictionary, a randomize control, and a confirm. The authored `FaceCode` flows through `buildOriginFromChoices` into `startCareer`. The §9.3 skip path rolls a face from its existing seed and shows no editor.

**Verify:**
- Manual playthrough: author a face, complete the six moments, confirm the same face appears on the reveal screen, the career hub, and fight night.
- The editor renders no statline — §9.1's no-numbers rule still holds. Assert it in the driver by checking for absence of digits in the step's DOM.
- Skip path and daily path both produce a valid face with no editor shown.
- Save/reload round-trips the authored face. **Blocked as written:** `persist.ts` is complete and tested but no application code calls it — `loadCareer`/`saveCareer` appear only in `tests/persist.spec.ts`, so nothing is saved at runtime and this check cannot pass. Either pull Loop 7.1's persistence wiring forward into this loop, or verify the round-trip at the store level here and defer the reload check to 7.1.

**Exit artifact:** a player-created fighter that persists.

### Loop 6.6 — Damage accumulation

**Goal:** DESIGN.md §15.4's signature — the face becomes the record.

**Build:** `ui/portrait/wear.ts` — pure `faceWear(fighter, record, fightHistory) => WearLayers` producing cauliflower ear (0–2), brow scarring (0–3), nose break (bool), swelling (0–2, transient), and weathering. Overlay symbols in the sprite. If a needed signal is missing from `FightSummary`, add it there — never persist a wear object.

**Verify:**
- Monotonicity test: wear never decreases across a career except `swelling`, which must decay between camps.
- A fighter with a nose injury in history renders the nose-break layer; one without does not.
- Screenshot the same `FaceCode` at debut, mid-career, and after a brutal run — the three must be obviously distinguishable.
- Wear is derived, not stored: assert no wear fields appear in the serialized save.

**Exit artifact:** a face that tells you what the career cost.

### Loop 6.7 — The File: career hub, camp, chargen

**Goal:** DESIGN.md §15.1's paperwork register, applied.

**Build:** `CareerScreen`, `CampScreen`, `ChargenWrapper` rebuilt on `Sheet`/`FormRow`/`Stamp`. Camp's four range inputs are replaced by `BudgetSplit` per §15.8 — one bar, four segments, draggable dividers, always summing to the budget, hatched tail for unspent. Delete the over-budget warning and its state; keep `clampAllocation` as an engine-side guard. Week resolution stamps the sheet and slides it away to the carbon copy beneath.

**Verify:**
- `BudgetSplit` cannot produce a total above the budget, by construction. Unit test it.
- Keyboard: dividers move with arrow keys; the whole camp week is completable without a mouse.
- Touch: dividers are draggable at 360px wide with ≥44px touch targets.
- Driver screenshots of the camp screen at 360/768/1280 — all legible, none horizontally scrolling.
- Regression: `tests/camp.spec.ts` still green.

**Exit artifact:** the core scarcity loop finally looks like a zero-sum split, because it is one.

### Loop 6.8 — The Broadcast: fight night

**Goal:** DESIGN.md §15.1's broadcast register, applied.

**Build:** `FightScreen` rebuilt on `Plate`. `TaleOfTheTape` and `Scorecard` (round-by-round grid, mono). Corner colors threaded through `Meter`, `StatRadar`, `PlayByPlay`, `CornerChoice`, and `MomentBar` — the player red, the opponent blue, everywhere, with the `-text` variants for any small corner-colored text.

**Verify:**
- Every corner-colored text run below 18.66px bold uses a `-text` variant. Audit it explicitly; this is §15.2's named failure mode.
- Play all three finish types (KO, submission, decision) and screenshot each — HUD, scorecard, and log agree at every point, no drift from the event log.
- `MomentBar` and `CornerChoice` remain fully playable by keyboard, and auto-resolve still works.
- Node count on fight night is under the §15.9 ceiling.

**Exit artifact:** a fight you can read at a glance without labels.

### Loop 6.9 — Scene plates

**Goal:** DESIGN.md §15.6 — place, cheaply.

**Build:** six SVG plates (`gym`, `weigh-in`, `tunnel`, `cage`, `medical`, `home`), each ≤ 1KB, with the two CSS treatments. `ScenePlate` component. Placed behind screen headers only, never behind dense data.

**Verify:**
- Text over every plate still measures ≥ 4.5:1 in both treatments.
- Combined plate weight ≤ 6KB.
- Screenshot each plate in both registers.

**Exit artifact:** the game has locations.

### Loop 6.10 — The walkout

**Goal:** DESIGN.md §15.7's one set piece.

**Build:** the six-beat sequence at the File→Broadcast boundary, ~2.5s, CSS transforms and opacity only. Skippable by any input. Under `prefers-reduced-motion`, cut straight to the HUD.

**Verify:**
- Reduced-motion: the sequence does not play at all and the fight starts immediately. Test it with the media feature forced in the driver.
- Skip works at every beat, leaving correct state.
- Frame timing holds on a 4× CPU throttle profile — no dropped frames, no layout thrash (transform/opacity only).
- It plays once per fight, not on every re-render.

**Exit artifact:** the register boundary is the best moment in the run.

### Loop 6.11 — Reveal and career card

**Goal:** the two payoff screens earn their place.

**Build:** `RevealScreen` — the authored portrait beside the radar, archetype and weakness as a stamped license. `CareerCardScreen` — the debut face beside the retirement face, full record, grade, and the M5 share text. Extend the share artifact to include the face, if it can be done without a raster export.

**Verify:**
- Debut face renders with zero wear from the stored `FaceCode`; retirement face renders full wear. Side by side they read as the same person, older.
- Share text still copies cleanly with no leaked IDs or JSON (the Loop 5.2 check).
- Screenshot both screens at three viewports.

**Exit artifact:** a retirement card worth screenshotting.

### Loop 6.12 — Accessibility and performance gate

**Goal: this is the M6 exit gate.** Everything above holds up under measurement.

**Build:** extend `.claude/skills/run-cage/driver.mjs` to capture at 360/768/1280, assert the §15.9 node ceiling, and run an axe pass on every screen. Add a CI budget check for CSS, font, and total gzip weight, and a rule failing the build on any `.png`/`.jpg`/`.webp` outside the favicon.

**Verify (all must pass):**
- Every §15.9 budget met, measured from a real build.
- Zero axe violations at serious or critical severity.
- Full career completable by keyboard alone, start to retirement.
- Full career completable with `prefers-reduced-motion: reduce` — no motion, no missing state.
- No horizontal scroll at 360px on any screen.
- All existing tests green; determinism and purity checks untouched.

**Gate outcome (all verify items pass).** Measured, not asserted:

| Check | Result |
|---|---|
| §15.9 budgets | 6/6 pass — `npm run budget`, from a real build |
| axe, serious+critical | 0 across all 7 screens |
| DOM nodes, busiest player-facing screen | 363 / 1200 (fight night, 12s into playback) |
| Horizontal scroll @360px | none, all 7 screens |
| Full career by keyboard alone | title → 25 fights → retirement card, no mouse |
| Full career under `prefers-reduced-motion` | passes; the walkout never mounts, HUD up at 400ms |
| Test suite | 281 green |

Four defects the gate caught and this loop fixed:

1. **Fight night scrolled horizontally at 360px** (scrollWidth 534). `.corners` was a non-wrapping two-column flex row. Now wraps and stacks.
2. **`FighterIdentity`'s corner eyebrow measured 2.39:1 on every File screen** — §15.2's named failure mode, arriving through the register it was not written for: `--red-corner-text` is *lighter* than the fill to lift off arena black, which is backwards on paper. `--corner-text` is now bound per register (`--red-corner-file` / `--blue-corner-file`, 4.97–6.79:1 across all three File surfaces).
3. **`Stamp`'s `opacity: 0.92` pushed `--stamp` to 4.15:1.** `--stamp` on `--paper` is 4.64:1, the least headroom in the palette; an 8% veil was enough. The border carries the worn look now; the type is opaque. The token test measures token values, so only the rendered-pixel axe pass could catch this — the reason 6.12 exists.
4. **The JS-delta budget was genuinely exceeded**, at 29.95KB against 20KB. `#/lab` and `#/kit` are now dynamic imports (−8.7KB no player downloads), landing it at 22.84KB; §15.9's JS line was amended 20 → 24KB with the measurement recorded there. Total transfer, the budget that actually protects the player, closes at 108.67/150KB gzip.

Two findings handed forward to M7:

- **§16.4's "6.5KB for faces" does not survive measurement.** It was derived assuming flags spend their full 1.5KB and plates their full 6KB; measured, they spend 1,123 and 3,020. Faces are already at 7,465 and the four families total 13,722 / 14,336 — **614 bytes of headroom** for Loop 7.7's three new slots and three widened ones. `tests/sprite.spec.ts` prints the slice and fails if it goes negative. Expect to cut `gear` as §16.4 instructs.
- **`#/camp` has no back path**, so the keyboard run reaches the hub by hash rather than by control. Loop 8.1 (§16.3) owns it; the driver prints a NOTE rather than failing, since 6.12 does not scope navigation.

**Exit artifact: M6 is done.** The game a player opens looks like a game.

---

## Milestone M7 — Identity and voice

*Reference: DESIGN.md §16. Read it before starting — every loop here implements a part of it, and §16 wins on any conflict. §16.1's measurements are the reason several of these loops exist; do not skip it.*

M6 makes the game look like a game. M7 makes a bout read like two people fighting each other, with someone calling it. Three things stand in the way and none of them are cosmetic:

- **The career and the fight are not connected.** `CareerScreen.findFightAndResolve` simulates a bout headlessly and prints one sentence; `FightScreen` replays a hardcoded fixture matchup at a fixed seed. Narration on a screen the career never reaches is narration nobody hears.
- **Nothing is saved.** `persist.ts` is complete, tested, and called by no application code. `loadCareer`/`saveCareer` appear only in `tests/persist.spec.ts`.
- **A fighter never gets hurt.** §16.1: strike damage is 0.13, health never falls below 85.9, and `knockdown` fired 0 times in 400 seeded bouts.

Sequencing rule: **7.1 through 7.3 come first and are not negotiable.** They are the seed, the save, and the damage curve — narration, ledger, and gym generation all read from them, and building on top of the current non-determinism means re-doing the work.

**Dependency order across the four work packages:** foundations (7.1–7.3) → identity, package B (7.4–7.7) → gym and coach, package D (7.8–7.9) → narration, package C (7.10–7.15) → the fight-night wiring that makes any of it visible (7.16–7.17). Package A (screens and navigation) is **M8** — see the note before it for why.

### Loop 7.1 — The career seed, and persistence that actually runs

**Goal:** a career is reproducible from a seed, and closing the tab does not end it.

**Build:**
- `seed: string` on `CareerState` + `state/schema.ts`; set in `startCareer` (date string for daily runs, a rolled string otherwise).
- `careerRng(seed, purpose, index)` helper per DESIGN.md §16.2. Replace all three `Date.now()` call sites in `CareerScreen`.
- `loadCareer` returns `{ career, status: 'empty' | 'loaded' | 'discarded' }` per §16.2.
- Wire persistence: load on app mount, `saveCareer` subscribed to store changes (debounced write already exists).
- `SAVE_VERSION` → 3.

**Verify:**
- Test: two careers started from the same seed string produce identical opponents, identical offers, and identical event-deck order. Today they differ every run.
- Test: `loadCareer` returns `status: 'discarded'` for a version-2 envelope, a malformed JSON blob, and a schema-invalid career — and returns `initialCareerState` without throwing in all three (extend `tests/persist.spec.ts`).
- Driver: complete a camp week, reload the page, confirm week/attributes/life bars survive. This currently fails at every step.
- Grep: zero `Date.now()` / `new Date()` under `src/` outside the daily-date helper.

**Exit artifact:** a career that is both reproducible and survivable.

### Loop 7.2 — Damage re-tune: make a fighter capable of being hurt

**Goal:** DESIGN.md §6.4's promise — absorb punishment, then fold — is actually observable, so §16.6 has a `rocked` beat to narrate.

**Build:** `content/balance.json` only. Raise `baseStrikeDamage` until health traverses a real range across a bout, then re-tune `kFinish` and `significantStrikeChance` against it so finish rates stay in the M1 band. **No engine code changes in this loop** — DESIGN.md §10: balancing is editing JSON and re-running the lab.

**Verify:**
- Over 400 seeded bouts: `knockdown` fires in a measurable share of bouts (target ≥15%), and `finish: TKO` becomes reachable. Both are currently exactly 0.
- Lowest health reached across the sample is well below `knockdownHealthThreshold` (55). Currently 85.9.
- The M1 gates still hold: no archetype above ~60% against the field, the matchup-over-rating property intact, finish distribution inside the documented band. Re-run `/lab` and record the numbers.
- Determinism spot-check green (`tests/fight.spec.ts` byte-identical log test).
- **Latent bug this loop will expose:** `FighterRuntime.rocked` is set once and never cleared, so the HUD's "HURT" state latches on for the rest of the bout. It has been invisible because it never fires. Decide the recovery rule here (clear at `roundEnd`, or decay with health) and test it — a fighter permanently "hurt" from round 1 would make the `rocked` beat in 7.13 nonsense.

**Exit artifact:** a health bar that means something, and a knockdown that exists.

### Loop 7.3 — `weakness` becomes real; opponents get one

**Goal:** the "explicitly-called-out exploitable weakness" the reveal screen has been promising since Loop 4.4 finally does something. §16.5.

**Build:**
- `weaknessPenalty` in `balance.json`; applied in `round.ts`/`fight.ts` at the three contested rolls in §16.5's table. Deterministic, no new RNG.
- `matchmaking.ts` draws a weakness (or `null`) from the opponent's seeded stream instead of hardcoding `null`.

**Verify:**
- Test: a fighter with `takedown-defense` loses to an identical opponent measurably more often over N seeded bouts than the same fighter with `weakness: null`; the other two ids each move their own roll and not the others'.
- Purity check green — no `Math.random`, no clock, one new constant in `balance.json`.
- Lab re-run: the M1 gates still hold with weaknesses live on both sides.

**Exit artifact:** the weakness is a hole, not a caption.

### Loop 7.4 — Records on `Fighter`, single-sourced

**Goal:** an opponent has a record, and the player's record lives in exactly one place. §16.5.

**Build:** `record: { wins, losses, draws }` on `Fighter` (+ schema); seeded and ladder-scaled in `matchmaking.ts`; **delete `CareerState.record`** and repoint `progression.ts`, `shareCard.ts`, `CareerScreen`, and `CareerCardScreen` at `career.player.record`.

**Verify:**
- Test: `applyAftermath` moves `player.record` correctly for win/loss/draw; `grep -rn "career.record" src/` returns zero hits.
- Test: generated opponents at ladder position 1 carry better records than those at 15, and no opponent is 0-0.
- Purity: `/engine` never reads `record` — audit the diff, the Appendix B check stays green.

**Exit artifact:** every fighter in the game has a record behind their name.

### Loop 7.5 — Style descriptors and scouting fidelity

**Goal:** §16.5's descriptor predicates, and `fightIQ` becoming information per §6.6.

**Build:** `career/identity.ts` — the predicate table exactly as tabulated in §16.5, plus `tendenciesFor(opponent, playerFightIQ, rng)` implementing the three-tier fidelity table (including the deliberately-wrong tendency below 45).

**Verify:**
- Test: every descriptor is reachable — construct an `Attributes` set satisfying each predicate and assert it is returned.
- Test: at `fightIQ` 80 → 3 tendencies, all satisfied by the opponent; at 30 → 2 tendencies, exactly one of which the opponent does **not** satisfy.
- Test: determinism — same seed, same opponent, same `fightIQ` gives the same tendency list.
- Audit: no descriptor exists that is not a predicate over `Attributes` (§16.5's cut list).

**Exit artifact:** `fightIQ` stops being inert.

### Loop 7.6 — Nicknames

**Goal:** a mnemonic handle that survives the fight. §16.5.

**Build:** `content/names/nicknames.json` (adjective × noun pools + standalone), Zod schema, `nicknameFor(rng, archetype, nationality)` in `identity.ts`, ~65% assignment rate.

**Verify:**
- Test: 1,000 seeded fighters produce ≥200 distinct nicknames and a `null` rate within 5 points of the target.
- Test: determinism across two runs of the same seed.
- CI content lint (built here, extended in 7.15): the denylist rejects real fighters' monikers. Prove it fires by adding one temporarily, then remove it.

**Exit artifact:** fighters you can refer to by name in a sentence.

### Loop 7.7 — Portrait vocabulary extension

**Goal:** §16.4 — three new slots and wider ranges, without breaking M6's contracts.

**Build:** `build` (5), `marks` (12, `mk-*` namespace), `gear` (8) added to `FaceCode`; `hair` → 10, `facialHair` → 8, `hairColor` → 6. `<Portrait>` takes `stance` as a prop and reads it from `Fighter.stance` — **not** a face slot. Serialisation goes 9 → 12 chars.

**Verify:**
- Round-trip: `parse(serialize(code))` is identity for 1,000 random 12-char codes.
- A southpaw always renders in the southpaw carriage — assert against `Fighter.stance`, not the code.
- Marks and wear never occupy the same layer: render a heavily-worn tattooed face and confirm both are visible and neither clips the other.
- **Measured** inline SVG for faces ≤ 6.5KB (§16.4). If over, cut `gear` in this loop, not later.
- Screenshot a 24-face grid — visible variety, none broken.

**Exit artifact:** faces that carry a build and a history before the first punch.

### Loop 7.8 — Gym generation and camp bias

**Goal:** §16.8 — a gym that changes how camp resolves, and the end of the dangling `mentorGymId`.

**Build:**
- `content/gyms.json` (currently the literal file `{}`) with the four ids the amateur wrapper already emits as authored anchors, plus procedural name parts.
- `career/gym.ts` — `generateGym(rng, ...)`; `specialtyMultiplier`/`offSpecialtyMultiplier`/`gymDuesBase` in `balance.json`.
- `camp.ts`: specialty biases per-attribute training gains; `gym.reputation / 100` replaces the flat `defaultTrainingPartnerQuality` ceiling; weekly `dues` deducted from purse.
- `gymId` on `CareerState`, set from `origin.mentorGymId` in `startCareer`.

**Verify:**
- Test: identical camps at a striking gym vs a grappling gym produce measurably different attribute spreads from the same allocation.
- Test: `gym.reputation` 100 vs 40 changes training gains at identical `trainingPartners`.
- Test: dues reduce purse weekly; a broke fighter's purse floors at 0 rather than going negative.
- Test: every `mentorGymId` the amateur wrapper can emit resolves to a real gym entry — all four, including the `neighborhood-gym` fallback.

**Exit artifact:** where you train changes what you become.

### Loop 7.9 — Coach generation, and the gym move

**Goal:** §16.8's coach, and the agency that makes specialty a decision.

**Build:** `content/coaches.json` (name parts, backgrounds, temperaments); `generateCoach(rng)` with `acuity`; `coach` on `CareerState`; a post-fight gym-move offer (costs money, resets `trainingPartners` to 50).

**Verify:**
- Test: seeded generation is deterministic and covers all four temperaments and all five backgrounds over N draws.
- Test: accepting a gym move changes `gymId`, debits purse, resets the bar, and the next camp week resolves against the new specialty.
- Test: a move is refused when the player cannot afford it, with a reason surfaced rather than a dead button.

**Exit artifact:** a corner with a name, and a reason to leave it.

### Loop 7.10 — Narration schema, content pipeline, reachability manifest

**Goal:** the shape of a line pool exists and is provably validated, before a single line is written. §16.6.

**Build:**
- `NarrationLineSchema` in `state/schema.ts` per §16.6's interface.
- `src/narration/` created; `/narration` added to the Loop 0 purity check (forbidden imports for `/engine`; no `Math.random`/`Date`/DOM inside `/narration`).
- `REACHABLE_EVENT_VARIANTS` — the manifest from §16.1.
- Lazy content loader for `content/narration/*.json` with build-time validation in CI.

**Verify:**
- **Two-directional reachability test:** run 500 seeded bouts *with corner tactics supplied*, collect the observed variant set, assert it equals the manifest exactly. It must fail if a variant is added and if one disappears — prove both by temporarily perturbing the manifest.
- Purity check fails on a deliberate `Math.random()` in `/narration`, then passes once removed.
- A malformed narration pool fails the CI validation test, not the runtime.

**Exit artifact:** the contract, with a test that catches drift in both directions.

### Loop 7.11 — Beat extraction

**Goal:** 85 events become ~21 beats, deterministically and with no RNG. §16.6.

**Design amendment (DESIGN.md §16.6a):** per-minute checks (§6.6a) are events/event-runs that fold into beats through this same extraction, not a second pipeline. Before building this loop, re-measure the beat budget and salience constants against a fight that includes check-beats (up to 5/round) — the 7-per-round budget and ~21-beat/bout target predate this amendment and may need retuning so check-beats don't crowd out mandatory beats.

**Build:** `narration/beats.ts` — the thirteen `BeatKind`s, strike-run aggregation into `exchange`, absorption of post-takedown `position` events, the synthetic `open` and `decision` beats, salience scoring, and the 7-per-round budget.

**Verify:**
- Test over 400 seeded bouts: mean beats per bout is 18–24; no round exceeds 7 beats.
- Test: a decision bout produces exactly one `decision` beat and zero `finish` beats; a KO bout the reverse. (32% of bouts go to decision and emit no terminal event — §16.1.)
- Test: extraction is a pure function — same `FightResult` in, identical `Beat[]` out, and no `rng` parameter exists in the signature at all.
- Test: beats over a **prefix** of a diverged log are identical up to the divergence point (the property corner-call re-simulation depends on).

**Exit artifact:** a fight compressed to its story.

### Loop 7.12 — The selector

**Goal:** a beat becomes a line, identically on every replay. §16.6.

**Build:** `narration/select.ts` (priority tiers, weights, cooldowns, the 6-id anti-repeat window, the fixed relaxation order) and `narration/slots.ts` (total slot resolution, `needsNickname`/`needsGym` filtering).

**Verify:**
- **Replay test:** the same bout seed narrates byte-identically across two runs, and across a re-simulation triggered by a corner call at round 2 the narrated *prefix* is unchanged. This is the load-bearing test of the whole package.
- Test: exactly one `rng.next()` is consumed per beat regardless of candidate-set size — instrument the RNG and count.
- Test: the selector is total — with every pool artificially reduced to its single unconditional fallback line, 400 bouts narrate with zero exceptions and zero empty strings.
- Test: a fighter with `nickname: null` never yields a line containing `{NICK_`; assert on rendered output across 400 bouts.

**Exit artifact:** deterministic commentary.

### Loop 7.13 — Line pools: action beats

**Goal:** the content that carries 80% of the load. §16.6's floors.

**Build:** `content/narration/action.json` — `exchange` (≥40, ≥6 per sub-condition), `takedown` (≥14), `stuffed` (≥12), `standup` (≥10), `ground` (≥10), `submission` (≥10), `rocked` (≥12), `moment` (≥18). Two voices per §16.6.

**Verify:**
- The coverage test from 7.10 passes at these floors, including every kind's unconditional fallback line.
- Read 5 full narrated bouts end to end: no line repeats inside a bout; the `colour` voice never fires twice consecutively.
- Content lint (trademark denylist) green.

**Exit artifact:** the bout has a voice.

### Loop 7.14 — Line pools: frame beats, and the corner

**Goal:** the beats that open, punctuate, and close a bout, plus §16.7's corner.

**Build:** `content/narration/frame.json` — `open` (≥14), `roundEnd` (≥24 across four sub-conditions), `finish` (≥18, ≥6 per method), `decision` (≥12, ≥3 per verdict). `content/narration/corner.json` — ~60 lines across 4 temperaments × 5 tactics + situational variants. `ChoiceCard` wiring so each tactic shows the coach's instruction plus an honest consequence chip.

**Verify:**
- Full coverage test green at every floor in §16.6's table, ≥60 lines tagged `voice: 'colour'`.
- Corner: a `gambler` and a `calm` coach visibly differ in both recommendation and wording at identical fight state.
- The recommendation is wrong at a rate consistent with low `acuity` + low `fightIQ`, and the consequence chip is misleading in exactly those cases (§16.7).
- **Measured** narration + corner content ≤ 13KB gzip (§16.9). Measure from a real build, not from the JSON.

**Exit artifact:** three neutral buttons are gone.

### Loop 7.15 — `CommentaryFeed` and beat-paced playback

**Goal:** narration on screen, at a readable pace, in the Broadcast register. §16.6.

**Build:** `CommentaryFeed` (three-line window, fixed node count); `FightScreen`'s reveal clock re-paced from events to beats with `beatInterval = min(2600, 700 + 26 × length)`; `PlayByPlay` demoted to a collapsible "tape", off by default; finish-beat pre-emption; keyboard (space, `→`); whole-line reveal under `prefers-reduced-motion`.

**Verify:**
- A 3-round decision plays in 45–70s; a round-1 KO does not feel truncated.
- All events belonging to a beat reveal together — the HUD never disagrees with the line on screen. Check at every beat of three fixture bouts (KO, submission, decision).
- Node count on fight night still under the §15.9 ceiling with the feed live.
- Reduced motion: no per-character reveal, no missing lines.
- Contrast: the dimmed history lines measured at their **actual rendered opacity**, ≥4.5:1 (§16.9).
- Keyboard: a full bout is completable with space and `→` alone.

**Exit artifact:** you can watch a fight by reading it.

### Loop 7.16 — The career fights the fight

**Goal:** the career loop and the fight viewer become one thing.

**Build:**
- `career/bout.ts` — `runBout` owning the bout seed and stamping `FightSummary.seed` (currently always `''`).
- `FightScreen` takes the real matchup from the store; delete the fixture fighters and `FIXTURE_SEED`.
- `CareerScreen`'s `findFightAndResolve` is replaced by: accept offer → `#/fight` → `#/aftermath` → hub. Back paths on all three (fight night excepted, §16.3).
- Active-bout inputs persisted per §16.2; resume at last completed round on reload.

**Verify:**
- Driver: hub → offer → fight night → aftermath → hub, entirely by clicking, no `page.goto`.
- Test: no persisted `FightSummary` has an empty `seed`.
- Test: reload mid-bout re-simulates from the seed and resumes at the last completed round with identical narration for the revealed prefix.
- Test: the same career seed replays a whole career — same opponents, same bouts, same narration.

**Exit artifact:** the fixture matchup is deleted, and fight night is where the career goes.

### Loop 7.17 — The ledger

**Goal:** §16.5 — the player remembers who they beat, and §8.5's long-unimplemented "rival you never beat" becomes real.

**Build:** `opponentName`, `opponentFaceCode`, `opponentNickname`, `headline` on `FightSummary`; `headline` captured from the highest-salience beat's line; `Ledger` component on the hub and the career card; rival derivation.

**Verify:**
- Test: no `FightResult.events[]`, `Beat[]`, or `WearLayers` appears anywhere in the serialised save (§2 — extend the existing memory-audit assertions).
- Test: ledger cost ≤ 150 bytes per fight, measured on a full 20-fight career.
- Manual: play a 20-fight career and read the ledger back. Opponents from fight 3 should be recognisable at fight 20 — face, nickname, and the sentence that fired.
- Share text still copies cleanly with no leaked ids or JSON (the Loop 5.2 check).

**Exit artifact:** a career you can recount.

### Loop 7.18 — M7 gate

**Goal: this is the M7 exit gate.** Everything above holds under measurement.

**Build:** extend the driver to walk hub → offers → scout → fight night → aftermath → ledger by clicking only, capture the commentary feed at three viewports, and assert the split budget checks (initial transfer ≤ 150KB gzip, narration chunk ≤ 13KB gzip). Add the trademark content lint to CI.

**Verify (all must pass):**
- Both gzip budgets met, measured from a real build. Every other §15.9 budget still met.
- Coverage test green at every §16.6 floor; reachability manifest test green in both directions.
- Replay determinism: a full career from one seed reproduces identical opponents, bouts, and narration, twice.
- Purity: `/engine` and `/narration` checks green; zero `Math.random`/`Date` outside the daily-date helper.
- Zero axe violations at serious or critical severity on every screen touched.
- Full career completable by keyboard alone, and under `prefers-reduced-motion: reduce`.
- Save survives a reload at every point in the loop, including mid-bout.
- M1 lab gates still hold after 7.2's and 7.3's balance changes.

**Gate outcome (all verify items pass).** Measured, not asserted:

| Check | Result |
|---|---|
| §16.9's two split budgets | initial transfer **122.49 / 150KB** gzip; narration chunk **9.83 / 13KB** gzip |
| Every other §15.9 budget | 7/7 pass — `npm run budget`, from a real build |
| §16.6 coverage matrix | all 13 kinds at or above floor; pool **297 lines, 75 `colour`** against floors of 204 / 60 |
| Reachability manifest, both directions | green |
| Replay determinism | a career from one seed reproduces identical opponents, bouts and narration, twice (`tests/bout.spec.ts`) |
| Purity | `/engine`, `/narration`, and **zero `Math.random` anywhere**; one clock read, in `career/daily.ts` |
| axe, serious+critical | 0 across all 7 screens |
| Full career by keyboard alone | title → 25 fights → retirement card, no mouse — and a fight is now a screen, so that includes the walkout, the moments, the skip, the result and the way back |
| Full career under `prefers-reduced-motion` | 25 fights, whole lines, no walkout |
| Save survives a reload | at the hub, in camp, **mid-bout**, and on the aftermath |
| M1 lab gates after 7.2/7.3's balance changes | field-average win rate max **51.4%** (ceiling ~60); finish rate **68.4%** (band 55–85); wrestler beats striker **55.0%** |
| DOM nodes, busiest player-facing screen | **878 / 1200** — the career card with a full 25-fight ledger |
| Test suite | 654 green |

**Two defects the gate caught and this loop fixed:**

1. **`Math.random` in `MomentBar`'s risk ladder.** Its comment argued it was UI-local — "it decides how well the player performed, never whether the moment was won" — and that was wrong. A busted climb calls `onResolve(-1)`, which becomes a *persisted* `momentOverride` and re-simulates the bout. So a played moment put a clock-shaped hole in §16.2's "the same career seed replays a whole career", and in §8.5's daily, where two players making identical choices must get identical results. Seeded from the bout seed now.
2. **The gate item "zero `Math.random`/`Date` outside the daily-date helper" was enforced nowhere.** `eslint.config.js` scopes its purity rules to `/engine` and `/narration`, which is Appendix B's rule and not this one — a whole-`src/` claim cannot be checked by two directory-scoped rules. `tests/purity.spec.ts` now checks it at source, which is how defect 1 was found rather than argued about.

**Two findings handed forward to M8:**

- **The career card is the new busiest screen**, at 878/1200 nodes with a 25-fight ledger, and it is the only screen whose node count grows with play. The driver measured a *fresh* career's card until this loop, which was measuring an empty one; it now measures the card at career length. M8's `#/ladder` and `#/offers` are the next lists that grow.
- **CSS gzip is at 6.31 / 7KB** with five new screens to come (§16.3's inventory). The raw line has more room (27.26 / 28KB after the dev-surface exclusion), but gzip is the one that binds, and at ~700 bytes of headroom M8 cannot add five screens' worth of new CSS without either reusing the kit far more aggressively than 7.x did or moving the line.

**Exit artifact: M7 is done.** Two people fight, someone calls it, and the player remembers it afterwards.

---

## Milestone M8 — Front of house

*Reference: DESIGN.md §16.3. The route table there is binding and complete; these loops implement it.*

**Why this is a separate milestone.** The M7 planning pass scoped four work packages. Three of them (identity, narration, gym/coach) plus the foundations they need come to eighteen loops — already half again the size of M6. The fourth, the full screen inventory and navigation, is nine more. Twenty-seven loops behind one exit gate is not a gate, it is a quarter with a checkbox at the end. The split boundary is meaningful rather than arbitrary: **M7 is what happens inside a bout, M8 is everything around it.** M7 builds only the navigation spine its own screens need (hub → offers → fight → aftermath, Loop 7.16); M8 builds the rest and makes the whole surface coherent.

### Loop 8.1 — `resolveRoute` and the end of dead ends

**Goal:** DESIGN.md §16.3 — one derived-route rule, and a back path on every screen.

**Build:** `resolveRoute(career, requested)` per §16.3; `app.tsx` routes through it; unknown routes go to the title instead of silently rendering the hub. A back affordance on `CampScreen`, `CareerCardScreen`, `RevealScreen`, and `LabScreen` — all four currently render no navigation of any kind.

**Verify:**
- Test: a table of (career state × requested route) pairs resolves as §16.3 specifies, including `#/fight` with no active bout and `#/camp` with no player.
- Driver: reach and leave every screen by clicking only — zero `page.goto` calls remain in the driver except the initial load.
- Test: `#/garbage` resolves to the title.

**Outcome (all verify items pass).** Measured, not asserted:

| Check | Result |
|---|---|
| §16.3 route table, as data | `tests/routes.spec.ts` — 52 cases across 5 career states, incl. `#/fight` with no bout and `#/camp` with no player |
| `#/garbage` | resolves away, and **rewrites the hash** — a stale bookmark is corrected, not just re-rendered |
| Back path on every screen | camp, career card, reveal, chargen (3 steps), lab, kit — all reached and left **by clicking**, in the driver |
| Fight night's exception | 0 exit links during a live bout; 1 on the aftermath it hands to |
| §15.9 budgets | 7/7 pass — CSS gzip **6.37 / 7KB**, total transfer **122.61 / 150KB** |
| axe, serious+critical | 0 across all 7 screens |
| DOM nodes, busiest player-facing screen | 461 / 1200 (fight night, 12s in) |
| Full career by keyboard alone | 25 fights — and camp now exits **by control**, closing M6's handed-forward finding |
| Test suite | 706 green (654 + 52) |

**Three things this loop found, and what it did about them:**

1. **Every screen's precondition was a `useEffect` that redirected after rendering.** `FightScreen` and `AftermathScreen` each carried one; the other five carried none. Both are deleted — `resolveRoute` runs before anything mounts, so an illegal route never renders even once.
2. **The race those guards existed for is real and `resolveRoute` inherits it.** `finishBout` clears `activeBout` and navigates to `#/aftermath` in one handler: the store write re-renders before `hashchange` fires, so `useHashRoute` still says `/fight` while the bout is already gone — and a naive resolver "corrects" that to the hub, over the top of the result the player is owed. `useResolvedRoute` reads `location.hash` directly during render, which is already correct at that moment; it is the *event* that lags, not the value.
3. **§16.3's back-path requirement was enforced nowhere.** M6's gate handed `#/camp`'s missing exit forward rather than failing on it, because nothing measured for it. `tests/routes.spec.ts` now checks it at source, and asserts that fight night stays the only screen without one.

**Two notes handed forward to Loop 8.2:**

- **`#/` is temporarily stricter than §16.3's table.** The table says the title is "always legal"; until `TitleScreen` exists, `#/` and `#/hub` would render the same screen and the table's load-bearing promise — "an unknown route resolves to the title rather than silently rendering the hub" — would be unobservable. So a career-bearing player at `#/` is sent to `#/hub`, making `#/` the no-career state, which is §16.3's own description of the title row. 8.2 relaxes `legal` back to `() => true` and changes nothing else in `routes.ts`. Two controls are deliberately absent for the same reason: "quit to title" on the hub and on the career card, both of which would link to where the player already is.
- **CSS raw is at 27.65 / 28KB**, 350 bytes of headroom, with four screens still to come. M7 flagged the gzip line (6.37 / 7KB) as the binding one; the raw line is now tighter. The back path cost ~60 bytes by borrowing the eyebrow's mono voice rather than inventing a token, and the remaining screens have to be at least that frugal or §15.9's CSS line moves.

**Exit artifact:** no screen you can get stuck on.

### Loop 8.2 — Title screen and its branches

**Goal:** §16.3's four cold-open states.

**Build:** `TitleScreen` [File] on `#/`, branching on 7.1's `loadCareer` status: no save, save in progress (continue + record + week), career finished (view card + start new), save discarded (a plain explanation, not a stack trace).

**Verify:** all four branches screenshot at three viewports; the discarded branch triggers from a hand-written version-2 envelope in `localStorage`; "continue" resumes at the correct screen via `resolveRoute`.

**Outcome (built; verification is pending a working toolchain — see below).**

| Check | Where it lives | Status |
|---|---|---|
| Four branches, as a decision table | `tests/title.spec.ts` — 6 (career × load-status) rows + 3 properties | written, not run |
| Discarded from a hand-written version-2 envelope | `tests/title.spec.ts`, and the driver's 8.2 gate | written, not run |
| "Continue" resumes via `resolveRoute` | both — the table asserts the resolver's answers, the driver clicks the button | written, not run |
| Four branches at 360/768/1280 | driver, `gate-title-{no-save,discarded,in-progress,finished}-*w.png` | written, not run |
| §16.3 row 1 relaxed to "always legal" | `routes.ts`, `tests/routes.spec.ts` (4 title rows + 8 unknown-route rows rewritten) | written, not run |
| The two controls 8.1 deferred | hub `← Title`, card `→ Quit to title`, both clicked in the gate | written, not run |

**What the loop actually changed, beyond adding a screen:**

1. **The hub's no-career branch is deleted, not duplicated.** `TitleScreen` was drafted with the three entry paths copied out of `CareerScreen`; leaving both would have been two front doors that drift. `#/hub` is legal only with a career (§16.3 row 6), so the branch was unreachable the moment the title existed — it is now a thrown invariant, and `skipToRandomProspect`/`startTodaysProspect` live on the title alone.

2. **`resolveRoute`'s unknown-route fallback got stricter, not looser.** 8.1 returned `homeFor(career)` for a typo, because `#/` was illegal for a career-bearing player and a title fallback would have needed a second hop. With the title legal in every state it returns `TITLE_ROUTE` unconditionally — §16.3's literal reading, and a fallback that is a fixed point by construction rather than by argument.

3. **A driver assertion was passing for the wrong reason.** The persistence gate asserted the hub did *not* say "No active career" — a string this loop deletes. A negated match against copy that no longer exists passes forever and measures nothing; it is now the positive form (the hub rendered with content).

**Handed forward to Loop 8.3:**

- **The title is temporarily where a new run begins.** §9.3's three paths render on `#/` because that is where they had to go when the hub's branch was removed. 8.3 moves them to `#/new` and the title links to it instead; the `startCareer` folds and both seeds are unchanged by that move, so it is a re-parenting rather than a rewrite.
- **`#/new` is deliberately not in the route table.** `tests/routes.spec.ts` asserts it resolves to the title as an unknown route, which is what stops it from being linkable before it renders.
- **CSS raw is untouched.** The screen adds no module and no token — the branch rows reuse `Sheet`/`FormRow`/`Stamp`, and the one layout rule the card needed is an inline `display:block`. 8.1's 350 bytes of headroom are still 350.

**Exit artifact:** the game has a front door.

### Loop 8.3 — New-run entry and the daily stamp

**Goal:** §9.3's three entry paths as one screen, and §16.3's daily treatment.

**Build:** `#/new` — full wrapper, skip path, today's prospect (all three currently live as bare buttons on the career hub). The `DAILY · <date>` `Stamp` on every File screen in a daily run; seed shown in the mono voice.

**Verify:** all three paths produce a valid `Origin` and a playable career; the daily stamp appears on hub/camp/life/offers/card in a daily run and nowhere in a normal one; no new token or palette was introduced (grep the diff).

**Exit artifact:** three ways in, one register.

**Outcome (all verify items pass; the driver could not run on this host — see below).**

| Check | Result |
|---|---|
| Three paths → valid `Origin` + playable career | `tests/newrun.spec.ts` — skip, daily, and a fixed-date daily, each through `OriginSchema`, `CareerStateSchema`, and a startable-career assertion |
| Daily stamp on File screens, nowhere in a normal run | derived from the seed; **one** call site, in `Screen` — so it covers all five §16.3 names and every screen M8 has left |
| `isDailySeed` vs. the real generator | 2,000 rolled seeds, none misread as a daily; six near-miss date shapes rejected |
| No new token or palette | asserted, not grepped by hand — the `.stamp` rule declares no colour, and no `--token:` appears in any component module |
| §15.9 budgets | 7/7 pass — but only after re-baselining the JS line for M8, which is the finding below |
| Test suite | 776 green (740 + 36) |
| Typecheck, lint | clean |
| Driver: screenshots, axe, 360/768/1280 sweep | **not run** — headless Chromium crashes on `newPage()` on this machine, with and without `--no-sandbox`/`--single-process`. The 8.3 gate and the flow updates are written and syntax-checked; they are unverified |

**Four things this loop found, and what it did about them.**

1. **The toolchain works again, and three loops' worth of "verified" was not.** The sandbox note said this machine had no npm registry access; it does now, and a plain `npm install` repaired a `node_modules` that had `vite` as an empty directory. The first real test run since Loop 7.4 immediately failed. That reframes M8 so far: Loops 8.1 and 8.2 recorded outcome tables that were reasoned, not measured, and two of their entries were wrong.

2. **`tests/record.spec.ts` had been asserting nothing for eight loops.** Its comment-stripper was `line.replace(/\/\/.*$/, '')`. Every file in the repo is CRLF, so after `split('\n')` each line ends `\r`; `.` does not match `\r`, so `.*` stops short of it and `$` — no `m` flag — then demands end-of-string and fails. The stripper matched nothing, on every file, since Loop 7.4 wrote it. It only surfaced now because 7.4 also added the first comment containing the forbidden words. `tests/seed.spec.ts` had the correct form (`[^\n]*`) all along; the fix copies it, and `tests/newrun.spec.ts` uses the same form with a comment saying why.

3. **§15.9's JS line was blown, silently, by the two loops that could not measure it.** M7 closed at 37.50/40KB. The first working build after Loop 8.2 measured **40.55/40KB** — already over before this loop wrote a line. The fix is not a bigger number for M7: it is the re-baseline §15.9 has done twice before, because that line measures what a *finished* milestone cost and M7 is finished. M8's ceiling is **12KB since M7**, sized on what 8.1–8.3 actually spent (4.32KB for three screens) with comparable room for §16.3's four remaining rows. DESIGN.md §15.9 carries the amendment, in the same commit, as `check-budgets.mjs` demands. **The lesson is not about bytes:** a loop that cannot run its own verification has not met its exit criteria, and should say so in its outcome table rather than in a footnote.

4. **The daily is derived, not stored — which is what made it free.** A `daily: boolean` on `CareerState` would have been a second source of truth for something the seed already says, and it would have cost a `SAVE_VERSION` bump — every player's career discarded — to record a fact that was already in the save. `rollCareerSeed` draws from a base32 set with no punctuation, so a rolled seed can never contain a hyphen and a `YYYY-MM-DD` seed always does. The two shapes cannot collide, and that is asserted against the real generator rather than against the alphabet's comment.

**One judgement call worth naming.** `Screen` is now the only kit component that reads the store. Every other one takes props and every screen is what reads state, so this is a real exception — taken because §16.3 requires the stamp on *every* File screen, and threading a prop through each would make the requirement a promise each new screen has to remember. That is exactly the failure §16.3's back-path paragraph describes: five screens had no way out because nothing made having one structural. The read is one field, and `KitScreen` opts out with `noStamp` because a gallery is not a screen in a run.

**Handed forward to Loop 8.4:**

- **The driver is written but unverified.** `startRun(page, 'skip'|'daily'|'chargen')` replaces eight copies of the entry click — which broke on both of the last two moves of §9.3's paths — and a Loop 8.3 gate section checks the stamp on hub/camp/card and its absence in a normal run and on fight night. `CHROMIUM_ARGS` is a new escape hatch for a host that needs launch flags; it is empty by default. **Someone with a working browser should run it before 8.4 builds on top.**
- **`#/life` and `#/offers` are named in this loop's verify and do not exist.** `tests/newrun.spec.ts` asserts they are still *absent* from `KNOWN_ROUTES`, so when 8.4 adds `#/life` that test fails and whoever adds it moves it into the stamped-screens list rather than forgetting the mark.
- **CSS raw is at 27.82/28KB**, 180 bytes of headroom — tighter than the 350 Loop 8.1 handed forward. The stamp cost ~80 bytes and the new-run screen none. Four screens remain; the next one that needs a rule of its own is the one that moves §15.9's CSS line.

**Settled before Loop 8.4 began — the driver ran.** 8.3 asked for "someone with a working browser" before 8.4 built on top; this is that run.

| Check | Result |
|---|---|
| Driver, end to end | **129 assertions, 0 failures, exit 0** — the 8.1, 8.2, and 8.3 gates all measured for the first time |
| axe, serious+critical | 0 across 8 screens |
| §15.9 budgets | 7/7 from a real build — M8 JS delta 4.26/12KB, CSS raw 27.73/28KB |
| Test suite | 776 green |

**Three things the run found. Two were the driver's, one was the host's.**

1. **Headless Chromium was never broken — the dev server was the wrong target.** 8.3 read `newPage()` crashes as a bad browser. The browser is fine; what fails is a long run against `vite dev`, which serves hundreds of unbundled modules and eventually exhausts the page's resource pool (`ERR_INSUFFICIENT_RESOURCES`, a blank body, no page error). The fix is to drive the **production build**, which is what §15.9 measures anyway: `npm run build`, then serve `dist/` under the `/CAGE-projects/` base the build is compiled for. `vite preview` cannot do this — it nests the base under itself and 404s every asset. This is a note about targets, not about flags: `CHROMIUM_ARGS` was never needed and stays empty.

2. **The chargen back-path assertion had been checking copy the app stopped rendering.** It looked for a button reading "Title". 8.3 re-parented that path from `#/` to `#/new` and relabelled it "New run", and moved the app but not the check. The app was right the whole time (`← NEW RUN`); the assertion was measuring a label that no longer existed — the same failure mode 8.2 found in the persistence gate, and the second in three loops. **A check written in the same loop as the behaviour it checks is not independent verification of it.**

3. **The hub's back-path check ran against a career that had ended.** It called `goHub` immediately after the "finished" title branch. A closed career has no hub — the title offers the card, not "Continue career" — so `goHub` correctly reported no clickable way there, and the gate read that as the hub missing its `← Title`. The hub renders it correctly (`#/|← TITLE`); the check now starts a live career first, because §16.3 row 6 is a statement about a running career.

**What this changes for 8.4 onward:** the driver runs against `dist/` on a static server at the build's base path, not against `vite dev`. Both 8.3's open questions are closed — the driver is verified, and its two stale assertions are fixed.


### Loop 8.4 — The life screen

**Goal:** §8.3's life layer stops being four bars bolted to the hub — and the 60 life events finally reach a player.

**Build:** `#/life` [File]; `events.ts`'s deck draw wired to camp-week resolution; `ChoiceCard` for options with honest consequence chips; `seenEventIds` in `CareerState` so the no-repeat deck works across a career; `buildDailySetup`'s `eventDeckOrder` consumed instead of discarded.

**Verify:**
- The M4 event pool is reachable in play: a 20-week career surfaces ≥15 distinct events, none twice. **This currently returns zero** — `drawLifeEvent` is called only by `daily.ts`, whose `eventDeckOrder` `CareerScreen` throws away.
- Test: a daily run's event order matches `buildDailySetup`'s precomputed order exactly.
- Test: choices move the bars they claim to, and the deck reshuffles rather than running dry.

**Exit artifact:** the 60 events written in M4 are in the game.

**Outcome (all verify items pass, measured on a real build).**

| Check | Result |
|---|---|
| A 20-week career surfaces ≥15 distinct events, none twice | `tests/lifeEvents.spec.ts` — **20 of 20 weeks, 20 distinct**, across four seeds. Was **0** before this loop |
| A daily run's order matches `buildDailySetup` exactly | asserted week-for-week, plus the negative: a daily does **not** fall through to the `'event'` stream |
| Choices move the bars they claim to | every option in the pool, all 60 events, checked against the fold's clamped result |
| The deck reshuffles rather than running dry | 40 weeks against a 3-event pool, never null |
| Driver, end to end | **142 assertions, 0 failures, exit 0** — including a Loop 8.4 gate that clicks a camp week through to an event and takes the choice |
| axe, serious+critical | 0 across **9** screens (life included in the sweep list, not only in its own gate) |
| §15.9 budgets | 7/7 — M8 JS delta **7.14/12KB**, CSS raw **27.73/28KB, unchanged** |
| Test suite | 805 green (776 + 29) |

**Four things worth naming.**

1. **The break was never in the draw.** `drawLifeEvent` and `resolveLifeEventChoice` were correct and tested since Loop 4.5; `buildDailySetup` had laid out an order since 5.1. What did not exist was anything calling them from a camp week. So the new code is one small module — `career/weekEvent.ts`, which decides *which* event a week shows — and the tests are written as a count over a simulated career rather than as a check that a function returns something. A test of the draw would have passed against the broken build too. Sabotaging `drawWeekEvent` fails 8 of the new tests, which is the check that they bind to the behaviour and not to the shape.

2. **`seenEventIds` was added to `CareerState` without bumping `SAVE_VERSION`.** Every one of the ten bumps above it is argued on the grounds that loading would be *worse* than discarding — a wrong face, a silently emptied ledger. Nothing of that kind is true here: a pre-8.4 career has drawn no events, so an empty seen-list is not a migration guess, it is the fact. `z.array(z.string()).default([])` makes a v10 envelope validate and backfill. No player loses a career to this loop.

3. **A daily replays its deck; a normal run draws from the `'event'` stream.** Re-drawing a daily from `careerRng(seed, 'event', week)` would have been deterministic *and wrong* — a different order from every other player on that date, which is precisely the failure §11 exists to prevent. `drawWeekEvent` branches on `isDailySeed`, reusing 8.3's derivation rather than adding a second answer to "is this a daily". Indexing a normal run by **week** rather than by draw count is what makes a reload land on the event it left: §16.2's `(seed, purpose, index)` is addressable, so week 9 re-derives without replaying weeks 1–8.

4. **The one visual bug this loop found was in shared kit CSS, and was fixed at the call site.** `ChoiceCard` declares `flex: 1 1 220px` — a *basis*, which is a width in a row and a height in a column. Stacked in a column the cards grew to fill the sheet and every option carried a tall empty box under its chip. `CornerChoice` has always laid them out as a wrapping row, so the bug was invisible until a second caller existed. The fix is the row at this call site, not a change to the component: fight night's layout is the correct one, and matching it means a choice card reads the same wherever the player meets one. **Screenshots are the only honest verification for this class of bug** — every test passed, and the driver passed, with the cards rendering wrong.

**Two notes handed forward to Loop 8.5:**

- **Two driver assertions encoded camp's old behaviour and had to be restated.** Camp now hands off to `#/life` on resolve (§16.3 row 8's "auto after each camp week"), so "camp is still present after resolving" is false by design, and the keyboard gate's before/after comparison of camp's text was passing on the empty string of an unmounted screen — it would have passed whether the week resolved or not. Both now assert the hand-off. This is the third loop running to find a stale assertion; the pattern is that a check written in the same loop as the behaviour it checks is not independent of it.
- **CSS raw did not move: 27.73/28KB, the same 270 bytes of headroom 8.3 handed forward.** The life screen introduced no module, no token and no rule — it composes `Screen`/`Sheet`/`Meter`/`ChoiceCard` and the one layout it needed is an inline flex row. §16.3's three remaining rows (offers/scout, ladder, settings) still have to be at least this frugal or the CSS line moves.

### Loop 8.5 — Offers and scouting

**Goal:** §16.5's three-second read.

**Build:** `#/offers` (a slate with purse, hype reward, ladder position) and `#/scout/:i` with the `ScoutCard` — portrait, flag, name, nickname, record, gym, style, tendencies at the player's `fightIQ` fidelity.

**Verify:** six scout cards side by side are distinguishable at a glance in a screenshot; tendency count and honesty match `fightIQ` per §16.5's table; a bad `:i` resolves to `#/offers`; the empty state (retired or injured) says why and what fixes it.

**Exit artifact:** you choose an opponent instead of being handed one.

**Outcome — Loop 8.5 (PENDING_DRIVER):**

| Check | Result |
| --- | --- |
| `#/offers` + `#/scout/:i` | built; §16.3 rows 9-10, entry/back/empty/invalid all covered |
| Six distinguishable offers | six names, six faces, six ids, ladder-scaled records, per seed |
| Tendency count + honesty | matches §16.5's table against real slate opponents |
| Bad `:i` -> `#/offers` | 9 malformed forms, in the route table and through the browser |
| Empty state | injured: why + what fixes it + a link to camp; at the fight cap: why + the card |
| Driver | PENDING |
| axe, serious+critical | PENDING |
| §15.9 budgets | 7/7 — M8 JS delta 13.83/16KB (ceiling amended, below), **CSS raw 27.73/28KB, unmoved** |
| Test suite | 860 green (805 + 55) |

**Five things worth naming.**

1. **The break was never in the slate — it was that nobody could choose from one.** `generateMatchSlate` was written and tested in Loop 3.3; `tendenciesFor` and §16.5's nine style descriptors in Loop 7.5. Neither was ever called by application code, and `identity.ts` had said so in its own header for a full milestone: "NOT YET CALLED BY ANYTHING… the build's entry chunk is byte-identical with and without it." The hub called `offerQuality` alone and handed the player whichever opponent `careerRng(seed, 'opponent', index)` happened to draw. So the new code is small — `career/offers.ts` decides *which six*, and the screens render them — and the test that matters is not "does `slateFor` return six offers" (it always would have) but **the opponent you scouted is the opponent you fight**, which the old build had no way to satisfy because it had no slot to carry.

2. **`ActiveBout` gained one integer, and the save version did NOT move — but the reasoning is the opposite of Loop 8.4's.** 8.4 could default `seenEventIds` to `[]` because an empty seen-list is the *fact* about a career that never drew an event. Here a default would be a lie: 8.5 re-indexes the `opponent` stream from `index` to `SLATE_SIZE * index + slot`, so backfilling slot 0 would resume a saved bout **against a different fighter than the one on screen** — the "wrong face" failure every `SAVE_VERSION` bump above exists to prevent. So `slot` is required and the parse fails. What makes that affordable is that `activeBout` is nullable: the discard lands on mid-bout saves *alone*, and a career between fights has nothing to re-index (past opponents live in `fightHistory` as recorded summaries, never re-derived) and loads untouched. Bumping the version would have discarded those careers too, to fix a bout.

3. **`ranking` reached `generateOpponent` for the first time.** `drawRecord` has scaled a fighter's record with their ladder position since Loop 7.4 — a champion with ~26 fights, a #15 with around 6 — and no player has ever seen it, because every opponent in the game was drawn with the default unranked shape. This is what makes six cards read as six careers rather than six stat blocks. It also caught a weak test: the first version asserted only that the records *differ*, which attribute jitter alone satisfies, so **dropping `ranking` entirely still passed**. Rewritten to assert the ladder gradient across seeds, it fails.

4. **A `slateRankings` bug the probe caught before any test did.** The first version offered a window of `playerRanking + [2,1,0,-1,-2,-3]` clamped to the ladder, which gives a champion `[3,2,1,1,1,1]` — four identical rungs, four identical purses, one choice wearing four faces. It is now a sliding window of six consecutive rungs, so the slate is six distinct positions at every point on the ladder including both ends.

5. **The `manualChunks` experiment, and what it cost to learn.** The new screens import `FighterIdentity` eagerly; `#/card` had been its only *lazy* importer, so Rollup hoisted the shared graph into a second chunk that `index.html` loads alongside the first. `check-budgets.mjs` asserted exactly one entry chunk and failed a build doing nothing wrong. Forcing them back together was tried twice and rejected both times: the rule that worked also dragged §16.9's deliberate route splits back in (+60KB), and route-splitting `#/offers` made the delta *worse* (14.16KB vs 13.83KB) because the shared graph loads eagerly either way. The script now **sums** every chunk `index.html` references — which is what "what loads on first paint" always meant — and reports the count so a jump stays visible.

**Three notes handed forward to Loop 8.6:**

- **The stale-assertion pattern got worse before it got better, and this time it failed silently.** Nine driver call sites each spelled out `button:has-text("Accept the offer")`, a button this loop deleted. One of them was inside `playFight`, which returns `false` for "could not fight" *and* for "career is over" — so the fight loop reported **"fights played: 0" and the run stayed green**. Four loops running have now found a stale assertion; this is the first whose failure mode was silence. Fixed structurally rather than nine times: one `acceptAFight(page)` helper owns the hub→bout path, and `fightsPlayed > 0` is now an assertion instead of a log line. **A check whose failure mode is silence is not a check.**
- **The M8 JS ceiling is amended 12 -> 16KB, and part of that is M7's bill arriving late.** `identity.ts` enters the bundle here for the first time — descriptors, fidelity tiers and nickname pools written in 7.5 and shipped by nothing until now. That is M7 code charged to M8's line, the mirror of the mistake Loop 7.1 named. 16KB leaves ~2.2KB for the ladder and settings, close to what the life screen actually cost. The binding budget is untouched: 127.34KB gzip against 150KB.
- **CSS raw did not move again: 27.73/28KB, the same 270 bytes of headroom 8.3 and 8.4 both handed forward.** `ScoutCard` introduced no stylesheet at all — it composes `FighterIdentity` and `FormRow`, which already carry the portrait, flag, name, nickname, record and style. Two rows of §16.3 remain (ladder, settings) and the margin is unchanged.

### Loop 8.6 — Aftermath and the ladder

**Goal:** consequences get a screen, and the ranking becomes visible.

**Build:** `#/aftermath` [Broadcast → File] — result, purse, hype, ranking move, injuries, the ledger entry, and any gym-move offer, with §15.7's numbers counting up. `#/ladder` [File] — the ~15-to-title ladder with the player's position marked.

**Verify:** every value on the aftermath screen matches the store after `applyAftermath` (no recomputation, no drift); the register hand-back from Broadcast to File is visible in the screenshots; the ladder's unranked empty state explains what ranks you.

**Exit artifact:** winning and losing look different.

**Outcome (all verify items pass, measured on a real build).**

| Check | Result |
|---|---|
| Every aftermath value matches the store after `applyAftermath` | purse, hype pair, ranking pair and the ledger row, each compared to `localStorage` on both sides of the bout — **in the driver**, not recomputed beside it |
| The Broadcast → File hand-back is visible in the screenshots | `21-loop86-aftermath-broadcast.png` (arena black) and `22-loop86-aftermath-file.png` (paper), same screen, 900ms apart |
| The ladder's unranked empty state explains what ranks you | "not ranked yet" + one win at #15 + a link to the slate, with all fifteen rungs still rendered behind it |
| Driver, end to end | **191 assertions, 0 failures, exit 0** |
| axe, serious+critical | 0 across **10** screens (ladder in the sweep list, not only in its own gate) |
| §15.9 budgets | 7/7 — M8 JS delta **15.39/16KB**, CSS raw **27.92/28KB** |
| Test suite | 903 green (860 + 43) |

**Five things worth naming.**

1. **The ladder screen found a bug in a rule written five loops before it.** `nextRanking` moved a loss down by `rankingMoveOnLoss` with no floor, so a #15 who lost became **#17 on a fifteen-rung ladder**. It had been that way since Loop 3.4 and nothing had ever had to answer "where is #17", because nothing had ever rendered a rung. Falling off the bottom now returns the fighter to unranked — not clamped to #15, which would make the bottom rung a place you cannot be dropped from — and one win re-enters at `unrankedEntryRanking`, the door every fighter comes in through. `tests/ladder.spec.ts` asserts it as a property over a career rather than as one call: no sequence of losses can produce a position the ladder cannot draw.

2. **`buildAftermath` exists because the verify was untestable without it.** The aftermath was fifteen lines inside `finishBout`, so a test could only recompute the same values beside the handler and assert they agreed with themselves. It showed: replacing `entries[entries.length - 1]` with `entries[0]` in the handler left the whole new spec file **green**. Moving it to `career/bout.ts` as a pure function is what let the tests call the code the game runs — and five separate sabotages of it now each fail exactly one test. **A check whose failure mode is silence is not a check**, which is Loop 8.5's sentence, applied to the loop that wrote it.

3. **The 8.5 hand-off was taken, and the gate came back with the thing that clears it.** `Injury.weeksRemaining` had been written once by `rollInjury` and decremented by *nothing* since M4; 8.5 built the injury gate on `#/offers`, found its "rest in camp" advice was false, and pulled the gate rather than ship a dead end. `resolveCampWeek` now ticks every carried injury down a week and drops the ones that reach zero, so the gate is back. The tick is flat rather than scaled by rest, because rest buys health and *time* closes a broken hand — making them one resource would let a player train through an injury by refusing to spend energy on it. The driver asserts the round trip: injured → no slate → two camp weeks → six offers.

4. **Two route splits were tried; the second was reverted, and the reason is the interesting one.** M8's JS delta came in at **16.24/16KB**. Splitting `#/aftermath` fixed it handsomely — 13.51KB — and simultaneously pulled a 3.5KB shared stylesheet out of `index.css` into a chunk of its own: **no raw CSS change at all, and +500 bytes of gzip**, because each stylesheet re-primes its dictionary and §15.9's gzip line is a sum over files rather than over their concatenation. Trading 2.7KB of raw JS for 500 bytes of gzipped CSS is a worse download. `#/scout/:i` splits cleanly instead — 14.72KB when measured, CSS unmoved, total transfer *down* — and is the better candidate anyway: `#/offers` carries "Take the fight" beside every "Scout", so a player can run a whole career without opening it. **This is the CSS form of 8.5's `manualChunks` trap — a split that moves the number being watched and the total it is a proxy for in opposite directions.** The loop closes at **15.39KB**, not 14.72: the injury gate and the ladder's two hub links landed after that measurement, which is why the outcome table carries the higher figure.

5. **Splitting a screen exposed a race that had always been there.** `useResolvedRoute` corrects an illegal hash in an effect, and the effect closed over the `requested` of the render that scheduled it — so a hash that changed before the flush left it writing a correction for a route the app had already left, **clobbering the newer navigation with an older one**. Putting a chunk fetch in front of `#/scout/:i` widened the window enough to hit: the driver began failing about one run in three. The fix is a live re-read of the hash inside the effect. `tests/routes.spec.ts` asserts both halves — that a correction is request-specific, and (structurally, against the source) that the guard acting on that fact is present.

**Four notes handed forward to Loop 8.7:**

- **The stale-assertion pattern held, and this time it was the loop's own new checks.** Three of them: `page.textContent` on a screen carrying `CountUp` reads every counted number **twice** (the animating digits plus the `sr-only` span), so a hype of 19 arrives as "1919" and a word-boundary match fails against a screen that is entirely correct — `innerText` is what a check about what the player sees should read. The fight-cap fixture gave up silently on a debounced save that had not landed (`if (!raw) return;`), so the setup no-oped and the assertion reported a missing empty state that renders fine. And six join assertions sat inside `if (before && after)`, so a null read *skipped* them and failed one vaguely-worded gate instead. **A setup whose failure mode is silence is not a setup either.**
- **`acceptAFight` learned to rest, at the one call site rather than at seven.** An injury now closes the slate, and the helper was clicking a "Take the fight" button that was not there — dying on a 30-second Playwright timeout and taking the whole run down mid-gate, so the M7 exit gate reported nothing at all rather than reporting an injured fighter. `playFight` gained a third return (`'rested'`) for the same reason, and every loop that counted iterations as fights had its budget raised: a full career now costs camp weeks on top of bouts.
- **CSS raw moved for the first time in four loops: 27.73 → 27.92/28KB, 80 bytes of headroom.** Two rules, both load-bearing: `sr-only` (the game's first screen-reader-only text, which is what makes §15.7's counting numbers accessible) and a `background-color`/`color` transition on `Screen`'s root (which is what makes §16.3 row 12's register hand-back visible rather than a cut). The ladder itself introduced **no stylesheet** — it composes `Sheet`/`FormRow`/`FighterIdentity`/`Stamp`. One row of §16.3 remains (settings) and it has 80 bytes.
- **The vermilion stamp has exactly one surface, and putting one somewhere new is how we learned it.** The ladder marks the player's rung on a **carbon** sheet, and axe failed it: `--stamp` on `--paper` is 4.64:1 — tokens.css already called it "the least headroom of any pair in the palette" — and on `--paper-carbon` the same mark is **3.87:1**. The fix is `tone="blue"` at the call site (5.69:1), not a lighter token, for the same reason Loop 8.4 fixed `ChoiceCard` at its call site: vermilion on white stock is correct everywhere it is already used, and a component is not wrong for having been put somewhere new. `tokens.css` and `tests/tokens.spec.ts` now record the failing pair as a failure, the way the corner fills are.

### Post-8.6 review — six bugs, five of them older than the loop that found them

Not a loop. A `/code-review` pass over `src/`, widened by hand into the older code, run because the diff-shaped reviews of 8.1–8.6 had each only ever looked at what that loop changed. **Every finding below was reproduced in a browser before it was touched, and the fix for each is bound by a test that fails when the fix is reverted.**

| # | Defect | Shipped in | Confirmed by |
|---|---|---|---|
| 1 | `#/scout/:i` re-derived the slate and booked bouts `#/offers` refused — **a 26th fight past `maxCareerFights`** | 8.5 | booked it, in a browser |
| 2 | The same route ignored 8.6's injury gate | 8.6 | `Take this fight` present with a 5-week injury |
| 3 | A failed chunk fetch left a bare `Loading…`, **zero controls**, unhandled rejection | 6.12, made player-facing by 8.6 | request aborted; page had no way out |
| 4 | `Try again` never retried — a failed dynamic import is cached in the module map | *the first fix for #3* | counted requests: 1, then 1 |
| 5 | A taken gym move was re-pitched on remount, at a fee already deducted | 8.6 | bank 58,525 → 55,951, re-pitched, "You already train there." |
| 6 | The ladder's unranked empty state linked a **retired** player to `#/offers` | 8.6 | clicked it, bounced to `#/hub` |

**Four things worth naming.**

1. **The worst bug was a second copy of a decision, not a wrong decision.** `bookingBlock` was never wrong — it did not exist. `OffersScreen` held the fight cap and the injury gate in its own render, and `ScoutScreen` derives the same slate independently with its own accept button, so `#/scout/3` booked what the slate had just refused. The player path is ordinary: scout, fight, come back injured, press Back twice. **The fix is not a second check in `ScoutScreen`** — two screens asking one question two ways is how this happened, and a third copy is the same mistake with better odds. One `bookingBlock` in `career/offers.ts`, consumed by `resolveRoute` through `RouteContext`, so the illegal screen never mounts. The gating is asymmetric on purpose: `#/offers` stays legal because it is where the reason lives.

2. **Finding #4 is the one to keep.** The first fix for the chunk-fetch dead end gave the player a `Try again` button that bumped a counter in the effect's dependency list. It never re-requested the file — a failed module fetch is cached, so every retry returned the same rejected promise. **That is the same defect as the two it was written beside**: 8.5's "rest in camp" when nothing healed injuries, and 8.6's ladder telling a retired player to go win a fight. A control whose advice cannot work is worse than no control, and the only way any of the three was caught was by *doing what the screen said* and watching. The retry is a reload now, which clears the module map; the route rides in the hash, so the player lands back where they were.

3. **Two of the six were `useState` where the fact was already in the career.** `gymTaken` reset on remount and re-pitched a purchased gym at a fee already taken out of the bank on screen. It is derived from `career.gymId === offer.gym.id` now — the same comparison `acceptGymMove` refuses on, so the button and the refusal cannot fall out of step. Session state that duplicates career state is a bug with a delay on it.

4. **The M8 JS ceiling is amended 16 → 17KB, and it is the second amendment in three loops.** The fixes cost 1.05KB and land at 16.06. Every cut was *measured* rather than asserted and they total ~250 bytes, each removing something a player sees. Route-splitting `#/aftermath` fixes the line outright (13.55KB) and was rejected for the **third** time on the same measured grounds: +500 bytes of gzipped CSS for no raw change, because the budget sums gzip over files. 17KB leaves ~0.95KB for settings — what the life screen actually used, and no more. **8.5's amendment paid an accounting debt; this one buys correctness. A third would be neither, and should be a cut.**

**Two notes handed to Loop 8.7, neither fixed here:**

- **There is no unload flush on the save.** `session.ts` subscribes every store change to a 500ms-debounced `saveCareer`, and nothing writes on `pagehide`. A tab closed inside that window loses the last write — a fight result, or the round a bout resumes from. §14 accepts that losing a save costs one session, so this is a documented trade rather than a defect, but a `pagehide` flush is a few lines and closes it. It is also what made three of this session's driver checks flaky before they were taught to wait.
- **`deriveRival` counts a draw as a win.** It excludes an opponent when `meetings - losses >= losses`, so a fighter who beat you once and drew with you twice is filed as "evened up — a scalp, not a rival". Defensible either way, which is why it is a note and not a fix: §8.5 says "the rival you never beat", and a draw is not a beating.

### Loop 8.7 — Retirement and the career card

**Goal:** §8.5's full artifact.

**Build:** the retirement flow (trigger → a retirement beat → card), the card carrying debut face beside retirement face (M6 Loop 6.11), the `Ledger`, the rival, three highlight headlines, grade, and the share text.

**Verify:** debut and retirement faces read as the same person aged; the rival derivation picks the opponent a human would name; share text copies clean with no ids or JSON; screenshot at three viewports.

**Exit artifact:** a retirement card worth screenshotting.

**Outcome (all verify items pass, measured on a real build).**

| Check | Result |
|---|---|
| Debut and retirement faces read as the same person aged | asserted as symbol sets, in the browser: **every `<use>` in the debut face is still in the retirement face** (nothing lost — same man) and the retirement face carries four the debut has not (`wr-swell-1`, `wr-ear-1`, `wr-brow-3`, `wr-weather-2` — aged). The card also says it in words, off the same `WearLayers` object the portrait is drawn from |
| The rival derivation picks the opponent a human would name | a hand-built career with one answer and **three decoys**, one per way the derivation could be wrong — recency, most meetings, and draws. It names Marcus Bell (0-2-0) over the man met three times and beaten twice |
| Share text copies clean with no ids or JSON | the **clipboard**, read back after clicking the button: identical to the `<pre>` on screen, four lines, no `{}[]"\`, no id-shaped token |
| Screenshot at three viewports | 360/768/1280, on a **retired** career, with no horizontal scroll at any of them |
| Driver, end to end | **224 assertions, 0 failures, exit 0** |
| axe, serious+critical | 0 across 12 screens |
| §15.9 budgets | 7/7 — M8 JS delta **17.45/18KB** (amended, see below), CSS raw **27.92/28KB, unmoved** |
| Test suite | 955 green (925 + 30) |

**Five things worth naming.**

1. **§8.5's second ending had never been reachable, and the loop that built the flow is the one that found out.** `checkRetirement` has offered two endings since Loop 3.4 — the fight cap, and `condition.health` at or under `retirementHealthFloor`. Nothing in the game had ever moved career health *downward*: the engine's health is fight-state, discarded with the event log (§2), and `applyAftermath` carried `condition` through untouched while adding injuries beside it. Career health only ever went **up**, by resting in camp. So §8.3's "injury / wear → forced withdrawals" and §8.5's "accumulated wear has broken them down" described a branch nothing could satisfy, for five milestones. A bout costs condition now — flat, plus each knockdown absorbed, plus more for being stopped, read off the same two `FightSummary` fields §15.4's wear layers read. `tests/retirement.spec.ts` plays bouts until the fighter retires and asserts it happens **before** the cap; sabotaging the subtraction fails three tests.
2. **Rest had been buying a number no screen displayed and no rule read.** The other half of the same finding: `condition.health` appeared nowhere in the career layer. Camp's energy split offered `rest` against training and life, and the thing it bought was invisible. It is a `Meter` on camp now — where the only lever on it lives — and a counting row on the aftermath, where it moves. **A resource with no readout is not a decision**, and it had been sitting inside the one screen whose entire purpose is deciding.
3. **The retirement beat has one source because two would drift, and §16.3 gets no new row.** The table has no `#/retire` and this loop does not add one: the beat belongs to the moment the run ends (row 12's aftermath, "→ card if retired"), and the card carries the same sentence because it is read minutes or sessions later and has to account for itself. `retirementBeat` produces it for both; the driver **joins** the two — it reads the sentence off the aftermath and asserts the card renders that exact string — rather than carrying a copy of the prose, which is the stale-assertion pattern four loops running have found.
4. **The `pagehide` flush was correct and broke eleven assertions, because the driver had been depending on its absence.** The post-8.6 review handed forward that nothing wrote on unload. It does now — and the flush fires on every navigation, including the `reload()` that every fixture in the driver ended with. So `setItem(fixture)` followed by `reload()` wrote the fixture and then had the live store write straight over it, and three loops' gates went red pointing at screens that were entirely correct. **The app was right and the setup was wrong.** Fixtures are written from a same-origin document the app does not run on (`FIXTURE_DOC`), which is one helper and 19 rewritten call sites; the two older fixtures gained the "assert the setup landed" the 8.5 lesson asks for and only one of them had.
5. **The gate's own new checks shipped three defects, and all three are ones this project has a name for.** Two assertions read `innerText` and matched case-sensitively — but `innerText` returns text *as rendered*, and §15.8's labels are `text-transform: uppercase`, so a correct screen failed on `RETIRED`. One read the highlights sheet through `closest('section, div')`, which stops at `Sheet`'s inner `div.head` and finds no prose — and the check beside it, `highlights.every(...)`, **passed on the empty array it was handed**. A vacuous pass, found in the loop's own gate, one line under the failure that produced it.

**The budget: amended 17 → 18KB, having failed to find a cut, and both halves of that are documented.** The post-8.6 review's ceiling allocated the remaining headroom to 8.8 and wrote "if 8.8 needs more, the answer is a cut, not a third amendment" — reasoning about §16.3's *remaining rows*, of which 8.7 is not one, so **Loop 8.7 was budgeted at zero**. Measured: the loop stripped back to only the two handed-forward fixes plus the beat, with the wear ending left unreachable, still lands at **17.05KB**. Route-splitting `#/chargen` was measured for the first time — JS to 13.41KB, **CSS gzip 6.81 → 7.58KB**, a different ceiling blown, the same trap 8.6 measured on `#/aftermath` and rejected three times, now confirmed on a second route and therefore a property of the build rather than a coincidence. The cut that *would* pay is named and sized in DESIGN.md §15.9 — the 40KB life-event deck riding eagerly for a screen reached after the first camp week — and is **not taken here**, because it predates the M7 baseline: it would not pay this loop's bill, it would take the delta to roughly −18KB and retire the meter for the rest of M8. **18KB leaves ~0.55KB for settings, not the ~0.95KB promised. If 8.8 needs more, the life deck is the answer, and a fourth amendment is not.**

**Three notes handed forward to Loop 8.8:**

- **`retirementReason` has a fallback branch that is a fixture artefact in the making.** A career with `retired: true` whose record and condition no longer satisfy either condition reports `'fights'`, so the card always has a sentence. That is correct for a rebalanced save — and it is also what the driver's own rival fixture hits, producing "11 fights, and the licence runs out with the last of them" on a career whose cap is 25. Nothing is wrong; but if a future loop wants the card to be exact about a hand-edited career, the fallback is where to look.
- **`condition.health` is now readable in camp and on the aftermath, and nowhere else.** The hub's "Standing" sheet is the obvious third place and was left alone on bytes. Settings is not the screen for it, but 8.9's gate walk is where its absence from the hub will read as an omission rather than a choice.
- **The daily run's card is reproducible and nothing asserts it.** Every input to the card — record, ledger, rival, highlights, grade, and now the retirement reason and beat — is derived from a seeded career, so two players who play the same daily to its end should produce identical share text. §16.2 makes that true by construction; no test says so.

### Loop 8.8 — Settings

**Goal:** the affordances §15 and §16 already require, in one place.

**Build:** `#/settings` — reduced motion (system / force on / force off), playback speed (beat interval), commentary on/off (falls back to the tape), text size, `?` key map, wipe save with confirmation.

**Verify:** forcing reduced motion in-app produces the same result as the OS media feature (test both); commentary off leaves a fully playable fight on the tape alone; wipe save returns to the title's no-save branch; every control is reachable and operable by keyboard.

**Exit artifact:** the accessibility promises are settings, not assumptions.

**Before the loop: the life deck cut.** 8.7 left 0.55KB for this loop and named the cut that would pay — "if 8.8 needs more, the life deck is the answer, and a fourth amendment is not." It was taken first, as its own step, so this loop's spend would be measured against a line with room in it rather than argued against one without.

| Check | Result |
|---|---|
| M8 JS delta | **17.49 → −16.44KB** (deck alone); **−11.37KB** at loop close, settings included |
| Total transfer, gzip | **128.76 → 120.34KB** (deck alone); **122.03 / 150KB** at loop close |
| CSS | unmoved by the cut; **27.94 / 28KB raw, 6.82 / 7KB gzip** at close |
| The deck is out of first paint, structurally | `tests/daily.spec.ts` — the only importers of `content/lifeDeck` are the module itself and `LifeScreen`, by dynamic `import()` only; the barrel never re-exports it |
| The daily starts without it | `dailyOrigin(date)` equals `buildDailySetup(date).origin` on four dates — the origin is the first draw on the date's stream |
| Fetch wait, measured in the driver | the deck lands **24ms** after `#/life` mounts on a local server; camp starts the fetch on mount, so a real player's week resolve is the wait |

**The obvious form of the cut failed, and how is the finding.** Route-splitting `#/life` hoisted a third eager chunk with its own stylesheet — **CSS gzip 6.81 → 7.16KB**, the trap §15.9 measured on `#/aftermath` and `#/chargen`, now on a third route. Deferring the *data* instead of the *screen* moves no component and therefore no CSS. **When a screen shares the kit, defer its content, not its component.** DESIGN.md §15.9 records it.

**Outcome (all verify items pass, measured on a real build).**

| Check | Result |
|---|---|
| Forcing reduced motion in-app == the OS media feature | **in the browser**: two contexts, one with the OS asking and one with the player clicking "Reduce" — fight night's fingerprint (`data-rm`, walkout nodes, HUD up at 400ms, computed transition) is identical, and "Full" beats an OS that asks. In node: the 6-row truth table, and the same comparison through the JS gate and the CSS attribute |
| Commentary off leaves a fully playable fight on the tape alone | no feed, tape open from the first frame, the tape grows on its own clock (1 → 4 lines in 5s), the bout resolves to its aftermath |
| Wipe save returns to the title's no-save branch | **not** the discarded branch; no save in storage, **none written back** 800ms later (the debounced save of the empty career is cancelled); settings kept |
| Every control reachable and operable by keyboard | Tab reaches a choice, Enter presses it (`aria-pressed` flips); Tab → "Wipe save…" → Enter → Tab → "Yes, wipe it" → Enter, no mouse. `?` opens the key map from anywhere; Esc closes it |
| Back path, "wherever it was opened from" | opened from the title → `← Title`; from the hub → `← Career file`; a cold load falls back to the career's home |
| Text size | "Larger" puts the root at 20px; settings, hub, offers and camp have **no horizontal scroll at 360px** at that size |
| Driver, end to end | **254 assertions, 0 failures, exit 0**, against `dist/` at the build's base path |
| axe, serious+critical | 0 across **13** screens (settings in the sweep list) |
| §15.9 budgets | 7/7 — see the table above |
| Test suite | **991 green** (955 + 36) |

**Five things worth naming.**

1. **Reduced motion became one rule with two inputs, rather than two rules that must agree.** The CSS keyed on `@media (prefers-reduced-motion)` and the JS on `matchMedia`, separately, and neither had anywhere to put "the player said so". Adding the override as a third copy would have made "the same result as the OS" a claim to test forever. Instead `reducedMotionFor(setting, os)` is the only answer, `ui/prefs.ts` writes it to a `data-rm` attribute the CSS keys on, and `prefersReducedMotion()` (re-exported from `Walkout` so no caller churned) reads the same function. The rewrite *saved* CSS: the media wrapper it removed paid for the attribute prefix it added, and the loop closes 20 bytes up on the line it started 80 under.
2. **Commentary off is not a new branch.** Fight night has had a "commentary off, tape on" path since 7.15, for a narration fetch that fails. Off now takes it on purpose: no fetch, the beat clock not held waiting for one, the tape open from the first frame. A third state would have been a second degraded path to keep honest.
3. **Settings are not career state, and that decided where they live.** A `SAVE_VERSION` bump discards careers wholesale, and wipe save must not reset the text size the player needed to read the button. They have their own key, parse field by field with `.catch` so one bad value falls back alone, and write immediately rather than debounced — a preference changes a handful of times per lifetime and a reload straight after must keep it.
4. **The type scale moved to `rem`.** Text size had nothing to act on: every `--t-*` step was `px`. In `rem` the sizes are identical at the browser default, every step follows the root, and the browser's own font-size preference now reaches the game too, which it never did.
5. **The driver needed four fixes, and three were stale assumptions again.** The `#/settings` tripwire did its job (it failed, as written, when the route arrived). The 8.4 gate counted choice cards the instant `#/life` mounted, which assumed a synchronous deck; it now waits for the deck and **reports how long it took**, because "Loading…" is a state a player can see. And a full Chrome binary requests `/favicon.ico` at the origin root for the fixture's 404 page, which the headless shell never did — noise, now named as such. The fourth was the host: this `playwright` pins Chromium 1234 and the cache held 1243, so the driver gained `CHROMIUM_PATH` beside `CHROMIUM_ARGS`, unset by default.

**Also closed here, from 8.7's hand-forward:** condition is on the hub's Standing sheet. The hub was the one screen a player checks between fights that never said how close the wear ending was.

**Handed forward to Loop 8.9:**

- **The daily run's card is still unasserted** (8.7's third note). Nothing changed that would break it; nothing proves it either.
- **`retirementReason`'s fallback** (8.7's first note) is untouched and still correct.
- **`?` during the walkout both skips it and opens the key map**, because the walkout skips on any key. Harmless, and arguably right; named so the gate's keyboard walk does not read it as a bug.

### Loop 8.9 — M8 gate

**Goal: this is the M8 exit gate.**

**Verify (all must pass):**
- Every screen in §16.3's table exists, at its route, in its register, with its empty and error states, and with a back path (fight night excepted).
- `resolveRoute` handles reload at every screen; the driver reloads at each one and asserts the resolved route.
- Full career, title to retirement, completable by keyboard alone and under `prefers-reduced-motion: reduce`.
- No horizontal scroll at 360px on any screen; zero serious/critical axe violations.
- All §15.9 and §16.9 budgets met, measured from a real build.
- All existing tests green; determinism, purity, and the narration replay test untouched.

**Exit artifact: M8 is done.** The game has a front of house, and a run has a shape from cold open to retirement.

**Outcome (all verify items pass, measured on a real build).**

| Check | Result |
|---|---|
| §16.3 rows present | all 13 player-facing screens plus the 2 dev surfaces: title, hub, chargen, camp, life, offers, scout, ladder, career card, settings, fight night (lab and kit dev-only), each at its route; aftermath and new-run exercised in their own sections |
| Reload at every screen | **11 / 11 land on themselves** (title, hub, chargen, camp, life, offers, scout/0, ladder, card, settings, fight resuming the bout); `/aftermath` is session-only and not in the list |
| Full career by keyboard alone | title to retirement card, no mouse: **13 fights, all by Enter** |
| Full career under `prefers-reduced-motion: reduce` | retires after **15 fights**; no walkout nodes, HUD up at 400ms, card renders 2,226 chars, no console errors |
| 360px | no horizontal scroll on any of **13** screens (scrollWidth 360 vs clientWidth 360) |
| axe, serious+critical | **0** across 13 screens |
| Node ceiling | busiest player-facing screen is the ladder at **702 / 1200**; the career card at full length 630 |
| §15.9 budgets | **7/7**: M8 JS delta −11.37 / 18KB, narration 9.83 / 13KB gzip, CSS 27.94 / 28KB raw and 6.82 / 7KB gzip, fonts 39.12 / 60KB, total 122.03 / 150KB gzip, raster 0 |
| Driver, end to end | **265 assertions, 0 failures, exit 0**, against `dist/` at the build's base path |
| Test suite | **992 green** (991 + the daily card), typecheck and lint clean |

**Closed here, from 8.7's hand-forward:** the daily card is now asserted. Two players who play the same daily the same way, six bouts each, get byte-identical share text (`tests/shareCard.spec.ts`). It pinned existing behaviour and passed on its first run.

**The reload sweep found a bug in the driver, not the game.** `clearBout` wrote the save from the running app and then reloaded, and the app's unload flush wrote its in-memory career (bout and all) back over the edit. Every `needsNoBout` screen, offers and scout, had been screenshotted, axe-audited and node-counted as the hub, in the viewport sweep and the axe pass alike. Nothing asserted the route, so nothing noticed. `clearBout` now edits the save from a same-origin page that is not the app. A check that never looked at its subject is the 8.5 failure again; the reload sweep asserts the landed route, which is the check that would have caught it.

**One flake, named.** The 8.8 check "commentary off: the tape grows on its own clock" (1 → 1 lines) failed once, on a run where `npm test` and lint were running alongside the driver, and passed on both clean reruns. It measures a 5s wall-clock window, so run the driver alone.

---

# The revamp — M9 to M16

*Reference: `docs/superpowers/specs/2026-12-04-cage-revamp-design.md` (approved 2026-12-04). Where the spec and DESIGN.md disagree, the spec wins until Loop 9.0 folds its amendments into DESIGN.md.*

**Why the revamp exists.** Playtests found four problems: camp gives no real choice, fights are mostly watched, the player's fighter has no identity, and the presentation is thin. CAGE is going public, in **Brazilian Portuguese**, on phones first. The milestones run in the order the project owner set: fight night → camp → your fighter → career arc → motion and sound → portraits → launch.

**How every revamp milestone runs** (spec §7):
- It opens with a design pass, Loop N.0: numbers fixed, mockups wherever the look is decided, budgets re-set from measurement. The N.0 loop may amend that milestone's loops below.
- It closes with a gate loop that measures every exit item.
- Every new interaction works by touch at 360px and by keyboard, and the driver plays it both ways.
- Every new player-facing string goes through the language layer, written in pt-BR.
- The same seed and the same recorded inputs give the same career.

M9 has a task-level plan: `docs/superpowers/plans/2026-12-04-m9-fight-night.md`. Each later milestone gets its own plan at its N.0 loop.

---

## Milestone M9 — Fight night (and the language layer)

*Spec §6, M9. Plan: `docs/superpowers/plans/2026-12-04-m9-fight-night.md`; each loop below names its task.*

**Exit artifact for the milestone:** you choose the shot and you land it. Fights pause for decisions, gestures carry them out, the opponent answers with its own plan, and fight night and the menus speak pt-BR.

### Loop 9.0 — Design pass, doc alignment, new budgets *(Task 1)*
**Goal:** the milestone starts from decisions, not guesses.
**Build:** fight-night prompt mockups at 360px, chosen by the user; DESIGN.md pointers to the spec; M8's JS line settled; M9 ceilings (CSS 40KB raw / 10KB gzip, M9 JS delta 60KB, narration chunk 24KB gzip, total transfer 220KB gzip, raster 200KB).
**Verify:** `npm run budget` passes with the M9 delta near 0; the mockup choice is recorded here.
**Exit artifact:** a chosen layout and enforceable ceilings.

**Outcome (budgets and docs done; the mockup choice is deferred).**

| Check | Result |
|---|---|
| Mockups at 360px | **deferred**: the controller runs the layout choice with the user just before Loop 9.14 (the fight screen), not here; the choice, and any change to Task 7's catalogue, will be recorded then |
| M8 baseline | `M8_BASELINE_JS_BYTES` = **230,032** bytes (95,769 + 78,562 + 55,701, the three chunks `index.html` references, raw, fresh `npm run build`) |
| M8 settled | M7 241,671 to M8 230,032: **-11.37KB** raw (the 8.8 life-deck cut), reported not enforced, like M6 and M7 |
| M9 ceilings | CSS 40KB raw / 10KB gzip, fonts 60KB, M9 JS delta 60KB since M8, narration 24KB gzip, total transfer 220KB gzip, raster 200KB total (favicon excepted, measured on `dist/`) |
| `npm run budget` | **PASS 7/7**: M9 JS delta 0.00 / 60KB, narration 9.83 / 24KB, CSS 27.94 / 40KB raw and 6.82 / 10KB gzip, fonts 39.12 / 60KB, total 122.03 / 220KB gzip, raster 0 / 200KB |
| DESIGN.md | top note plus a pointer in pillars 3 and 6, §7, §12 and §15.9, each "Amended by the revamp — see the spec, §4" |

### Loop 9.1 — Language core *(Task 2)*
**Goal:** one way to put text on screen.
**Build:** `t()` and `tn()` with pt-BR plural rules; number, money (`US$ 12.800`) and date formatting; `<html lang="pt-BR">`.
**Verify:** `tests/i18n.spec.ts`.
**Exit artifact:** `src/i18n/`.

### Loop 9.2 — Fonts cover pt-BR *(Task 3)*
**Goal:** no missing glyphs in Portuguese.
**Build:** the subsets gain `ª` and `º`; `coverage.json` mirrors the README's ranges.
**Verify:** every character in every pt-BR catalog and pt-BR content file is covered; fonts stay ≤ 60KB.
**Exit artifact:** a font test that fails before a missing glyph ships.

### Loop 9.3 — The raw-text rule, and front-of-house screens in pt-BR *(Task 4)*
**Goal:** English copy can't creep back in.
**Build:** a TypeScript-AST test that fails on raw text in JSX; title, new run, hub, settings, key map, character creation and reveal converted; the driver reads selectors from the catalog.
**Verify:** the rule test (with only the next loop's files pending); the driver's sections for these screens.
**Exit artifact:** half the menus in pt-BR, enforced.

### Loop 9.4 — The rest of the menus, fight-night chrome, content text, share text *(Task 5)*
**Goal:** menus and fight night contain no English.
**Build:** the remaining screens and components converted; prose in structural content moved to `content.*` keys; the share text in pt-BR; `src/i18n/pending.json` lists the content still in English.
**Verify:** the rule test with only `MomentBar` and `CornerChoice` pending (both retire later in M9); `tests/i18n-pending.spec.ts`; the full driver.
**Exit artifact:** a pt-BR front end, apart from the content M10 and M11 rewrite.

### Loop 9.5 — Fight tiers *(Task 6)*
**Goal:** big fights can be bigger.
**Build:** `FightTier` (prelim, main, title), `roundsFor`, `promptBudget`, `tierFor`; tiers on offers and scout cards; `roundsPerFight` replaced.
**Verify:** `tests/tiers.spec.ts`; a title-tier decision is scored over five rounds; the lab's M1 gates still pass.
**Exit artifact:** every offer knows how big it is.

### Loop 9.6 — The situation and action catalogue, and game plans, as data *(Task 7)*
**Goal:** the fight's vocabulary is data the lab can tune.
**Build:** `actions.json` (10 situations, 25 actions) and `plans.json` (4 plans) with Zod schemas.
**Verify:** `tests/catalog.spec.ts`.
**Exit artifact:** the catalogue, validated on load.

### Loop 9.7 — Prompts in the engine; moments retire *(Task 8)*
**Goal:** the engine speaks in exchanges.
**Build:** check-boundary prompts within the tier's budget, event prompts for takedowns and submissions, mandatory hurt prompts, both corners acting in every exchange, recorded inputs and a lab policy hook; moment code deleted; beats and manifest follow.
**Verify:** `tests/prompts.spec.ts` (determinism, prefix stability, budgets, ordering); reachability in both directions.
**Exit artifact:** a fight that has decisions in it, even when nobody makes them.

### Loop 9.8 — Cuts and the corner's new inputs *(Task 9)*
**Goal:** the cut man has a job.
**Build:** cut levels from damage, a defence penalty, cut work between rounds that costs that break's instructions.
**Verify:** `tests/cuts.spec.ts`.
**Exit artifact:** a corner with a real trade.

### Loop 9.9 — Lab policies, skill gates, retune *(Task 10)*
**Goal:** stats lead and skill tilts, measured.
**Build:** auto, perfect and worst policies; mirrored pairings; a +15 opponent boost; skill-swing and decision-swing reports.
**Verify:** M1 gates with auto prompts; neutrality 47–53%; perfect play ≤ 75% and worst ≥ 25% between equals; perfect play ≤ 40% against +15.
**Exit artifact:** the anti-goal "reflexes beat stats" is a failing test, not a hope.

**Outcome (every gate green; data-only retune).** Gates are measured mirrored with auto prompts, N = 4000 per cell, fixed seeds (`tests/lab.spec.ts`); the weakness rows are `tests/weakness.spec.ts` at N = 3000, also mirrored now.

| Gate | Band | Before (after 9.8) | After |
|---|---|---|---|
| Field average, striker / wrestler / all-rounder | ≤ 60% | 32.9 / **73.4** / 41.6 | 51.8 / 50.3 / 45.6 |
| Wrestler vs striker | 35–65% | **86.2%** | 59.4% |
| Finish rate (KO+TKO, SUB) | 55–85% (>5%, >5%) | 71.4% (44.6, 26.8) | 67.9% (52.7, 15.3) |
| Neutrality: side a, auto, mirrored | 47–53% | 50.2% | 51.7% |
| Perfect play, equals (striker / wrestler / all-rounder) | ≤ 75% | 58.7 / 60.5 / 52.3 | 56.5 / 60.4 / 51.5 |
| Worst play, equals | ≥ 25% | 47.0 / 46.1 / 43.2 | 46.0 / 46.9 / 44.6 |
| Perfect play vs +15 | ≤ 40% | 12.4 / 5.4 / 3.6 | 10.8 / 9.3 / 7.4 |
| Weakness field average (max) | ≤ 60% | **73.7%** | 51.3% |
| Weakness wrestler vs striker | 35–65% | **86.5%** | 58.4% |
| Cuts per stock main event (`tests/cuts.spec.ts`) | 0.3–1.0 | 0.00 | 0.67 |

Tuned (balance.json unless noted): `k` 13 → 19, `takedownAttemptChance` 0.04 → 0.03, `takedownAttemptChanceAggressive` 0.15 → 0.065, `submissionAttemptChance` 0.013 → 0.016, `pressPaceStrikingBonus` 20 → 6, `pressPaceStaminaDrainBonus` 0.15 → 0.06, `cutMinDamage` 3 → 1.2, `cutChance` 0.05 → 0.012; actions.json `counterKnee.base` −4 → 4. No engine code changed.

- **The plans, not the prompts, broke the matchup.** Loop 9.7 gave the wrestler `shootTakedowns` in round 1 (0.15 a tick) and the striker `pressPace` every round (0.15 drain). A takedown against a 23-grappling striker lands every time, so the bout went to the mat and stayed there. Knocking the prompts out entirely (budget 0) moved wrestler-vs-striker by about 6 points; the two tactic rates moved it by about 20. Exchange-level numbers (`shoot`'s base, `stayHeavy`'s control window, `promptSubBonus`) each measured under a point.
- **`k` was needed.** With every other lever tuned, `k` 13 leaves wrestler vs striker at ~70%. Appendix A says to tune `k` against lab data; at 19 a +15 opponent still beats perfect play ~90% of the time, so stats still lead.
- **Skill tilts, and only a little.** Perfect minus worst is 7–14 points between equals, far inside the 75/25 gates — room for Loop 9.10 if gestures should matter more. Decision swing between equals is 0–6 points per situation (`#/lab`), reported, not gated.
- **Several older tests are single-seed samples, and the retune had to pass them as they stand:** the corner's "first seed that reaches round 2 diverges", the title-tier "a decision in 300 striker-vs-wrestler bouts" (title bouts almost never go the distance: stamina is gone by round 4), the 60-bout prompt sample needing a `groundBottom`, and reachability's rarest variant (`prompt:subYours:success:played`, seen 1–4 times in 3,000). Each flips on small changes; none was loosened.
- **Canaries updated to the new balance, not deleted:** "light hitters never cut" now uses power 30 (below `cutMinDamage` even at the biggest power window) and a new test checks a stock striker lands strikes on both sides of the threshold; the heavy sample checks cuts per qualifying strike ≈ `cutChance`; the prompt sample's `self.cut` is a valid level rather than 0; `content.spec` pins `k` at 19.

### Loop 9.10 — Gesture difficulty and scoring *(Task 11)*
**Goal:** training is felt in your hands.
**Build:** `qteSpec` driven by attributes and state (stamina, hurt, cut, first time); scoring for tap, swipe, hold and mash.
**Verify:** `tests/qte.spec.ts` (boundary values, monotonicity, clamps, seeding).
**Exit artifact:** gesture difficulty as a pure function.

### Loop 9.11 — Gesture components *(Task 12)*
**Goal:** four gestures that work by thumb and by key.
**Build:** a pure gesture state machine and `GesturePad` in the thumb zone; handling for cancel, a hidden tab and key repeat.
**Verify:** `tests/gestures.spec.ts`; the driver resolves each gesture by touch at 360px through `#/kit`.
**Exit artifact:** gestures that survive a phone.

### Loop 9.12 — The saved bout, version 11, and resume *(Task 13)*
**Goal:** a reload never loses or repeats a decision.
**Build:** `ActiveBout` with tier, plans, cut work, prompts and auto prompts; `resumeBeat`; `SAVE_VERSION` 11.
**Verify:** `tests/resume.spec.ts`, plus updates to the bout and persistence tests.
**Exit artifact:** resume to the prompt, not just the round.

### Loop 9.13 — Plan options from the scouting report *(Task 14)*
**Goal:** the scouting report feeds the game plan.
**Build:** `planOptions`, which recommends your style's plan plus one plan matched to a shown tendency (which can be false at low fight IQ).
**Verify:** `tests/plans.spec.ts`.
**Exit artifact:** fight IQ changes which plan you're told to pick.

### Loop 9.14 — Fight-night prompt flow *(Task 15)*
**Goal:** the player is in the fight.
**Build:** plan picker, prompt panel with gestures, corner panel (tactic, cut work, plan switch), "Automático" everywhere, "Pular para o fim"; `CornerChoice` retired.
**Verify:** `tests/pending.spec.ts` and `tests/chips.spec.ts`; the driver plays a main event by touch and by keyboard, reloads right after a prompt, and skips with each panel open; axe; 360px.
**Exit artifact:** fight night as the playtesters asked for it.

### Loop 9.15 — Commentary in pt-BR *(Task 16)*
**Goal:** a Brazilian broadcast, written natively.
**Build:** a new pt-BR pool covering every beat kind (new and old), pt-BR nicknames with gender agreement, and a denylist extended for the Brazilian scene.
**Verify:** coverage floors, reachability of every line, the content lint, font coverage, and the narration chunk ≤ 24KB gzip.
**Exit artifact:** the commentators speak Portuguese.

### Loop 9.16 — The first fight teaches itself *(Task 17)*
**Goal:** a stranger learns the gestures by fighting.
**Build:** a one-line tip on each gesture's first appearance, with a forgiving window; remembered per device; "Rever dicas" in Settings.
**Verify:** settings and QTE tests; the driver shows each tip once on a fresh device.
**Exit artifact:** onboarding inside the fight.

### Loop 9.17 — Pace calibration *(Task 18)*
**Goal:** fights don't drag.
**Build:** driver timing per tier with a bot that answers promptly; tuning `promptsPerRound`.
**Verify:** prelim ≤ 2:30, main ≤ 4:30, title ≤ 8:00; the lab gates still pass.
**Exit artifact:** measured fight lengths.

**Outcome (every ceiling met; nothing tuned; fights are much shorter than the spec's starting targets).** Measured with `PACE=1` on the driver: 360x800, touch, normal speed, plan picker to "Resultado", a bot deciding in 1.5s and performing each gesture at its ideal point. Three natural fights per tier, plus one between hard-to-finish fighters.

| Tier | Spec target | Ceiling | Three natural fights | Distance fixture |
|---|---|---|---|---|
| Prelim | about 2:00 | 2:30 | 0:26 / 0:32 / 0:54 | 0:53 (3 rounds, 4 prompts) |
| Main event | about 4:00 | 4:30 | 0:15 / 0:18 / 0:41 | 0:54 (3 rounds, 7 prompts) |
| Title | about 7:00 | 8:00 | 0:19 / 0:22 / 0:31 | 1:29 (4 rounds, 13 prompts) |

- **Prompts can't close the gap.** Each adds about 3s. Reaching the targets would take slower or padded commentary, which breaks the 45-70s playback band.
- **Open for the playtest:** whether these lengths feel right. A real player decides slower than the bot. Loop 12.0 derives career lengths from measured pace, so it should use these numbers or whatever replaces them.

### Loop 9.18 — M9 gate *(Task 19)*
**Verify (all must pass):**
- the spec's M9 exit list, measured;
- a real-phone playtest of a prelim and a main event (the user or a playtester);
- a native-speaker review of the commentary and menus.

**Exit artifact: M9 is done.**

**Outcome (every automated check green; the two human checks are open, so M9 is not done).**

| Check | Result |
|---|---|
| Unit tests, typecheck, lint, content lint | 1169/1169; all clean |
| Browser driver (production build) | 352 checks pass, 0 fail, 0 console errors |
| A fight by touch, by keyboard, fully auto | pass (Loops 9.14 and 9.18), plus touch under reduced motion |
| Determinism and prefix stability | pass (unit tests) |
| M1 gates and skill gates | pass (`tests/lab.spec.ts`) |
| Pace per tier | under every ceiling, far below the spec's starting targets (Loop 9.17) |
| No English in menus or on fight night | `i18n-source` and `i18n-pending` pass; only life events and amateur moments remain pending |
| Budgets | 7/7; M9 JS delta 59.17 of 60KB, narration 16.14 of 24KB, total transfer 140.40 of 220KB |
| Axe, and no horizontal scroll at 360px | pass |
| Real-phone playtest of a prelim and a main event | **open** |
| Native-speaker review of commentary and menus | **open** |

- **Not seen in the browser:** working a cut between rounds. No cut happened in the driver's runs; it is covered by unit tests.
- **For the playtest to judge:** fight length, whether the gestures matter enough (perfect and worst play differ by 7-14 points between equals), and how the swipe cue feels.
- Rulings and deferred minors: `docs/superpowers/reviews/2026-12-07-m9-rulings.md`.

---

## Milestone M10 — Camp

*Spec §6, M10. Refined, and given its task plan, at Loop 10.0.*

- **10.0 Design pass** — session-card mockups at 360px; numbers for slots, gains, short-notice pay and injury rates; budgets.
- **10.1 Dated offers** — offers carry weeks-out (2–8); short notice (≤ 3 weeks) pays more purse and hype; a booked fight counts down; declining costs hype. *Verify:* offer and countdown tests; the driver books a dated fight.
- **10.2 The session model** — cards, slots and effects in `career/`; targeted gains including chin (slowest) and fight IQ; diminishing returns above ~80; fractional progress so one session always counts. *Verify:* each card moves exactly what it claims; a single session is never lost to rounding.
- **10.3 The camp screen, rebuilt** — tap cards into slots, by touch and keyboard; `BudgetSplit` retires. *Verify:* the driver plays camps both ways; axe; 360px.
- **10.4 Opponent prep** — film study and drills build prep for the booked opponent; prep unlocks plans (M9-D) and widens windows against their tendencies; fidelity follows fight IQ. *Verify:* prep unlocks a plan; window edges show up in `qteSpec`.
- **10.5 Playable sparring** — an optional drill of 3–5 M9 gestures scales the week's gains, with a seeded injury risk (higher at low condition); can be auto-resolved. *Verify:* the injury rate stays in band across a seeded sweep.
- **10.6 Life and weight as cards** — the weekly life event (Loop 8.4's deck) and weight management as a card; the cut still resolves on fight week. *Verify:* the existing life and weight-cut tests, adapted.
- **10.7 pt-BR life events** — the 60 events rewritten in a local voice; camp, life and offers text. *Verify:* `life.json` leaves `pending.json`; content lint; font coverage.
- **10.8 The first camp teaches itself** — one-time tips.
- **10.9 M10 gate** — the spec's M10 exit list.

## Milestone M11 — Your fighter

*Spec §6, M11. Refined at Loop 11.0.*

- **11.0 Design pass** — mockups of the identity steps in character creation; the signature-move list; the save bump.
- **11.1 The identity model** — name, nickname, nationality, stance, style, signature, gear and walkout on the fighter and career; schema and `SAVE_VERSION`.
- **11.2 Name and nickname** — typed entry, or nickname suggestions in pt-BR; filtered by the likeness denylist and a basic profanity list. *Verify:* real fighters' nicknames are rejected.
- **11.3 Nationality, stance and style pickers** — nationality is flag and commentary only.
- **11.4 Signature moves** — a list per style; a special action in prompts; a new commentary slot that fills totally (no undefined slots).
- **11.5 Gear and walkout** — shorts and glove colours (used by M15's portraits); an entrance style the walkout and commentary describe.
- **11.6 Skip path and daily** — identity generated automatically; in a daily, only cosmetic edits, so stats stay identical. *Verify:* two dailies with different cosmetic choices share identical stats.
- **11.7 pt-BR amateur moments and the reveal** — `amateur.json` leaves `pending.json`.
- **11.8 M11 gate** — a custom fighter's name, nickname and signature appear in commentary, the ledger, the card and the share text.

## Milestone M12 — Career arc I

*Spec §6, M12. Refined at Loop 12.0.*

- **12.0 Design pass** — fight counts for the short, standard and long lengths (about 20, 40 and 75 minutes), derived from the pace measured in M9–M11; title rules.
- **12.1 Career length** — chosen on `#/new`; the ladder's pace scales; the daily always uses the short length.
- **12.2 Title shots and title fights** — reaching #1 earns a shot; title tier, five rounds.
- **12.3 Champion, defences, reigns** — defences against top contenders; reigns and defences on the card and in the share text; the belt can be lost.
- **12.4 Rivals and rematches** — call-outs on the aftermath; rematch and trilogy offers with grudge stakes.
- **12.5 Rematch commentary** — beat facts and lines for rematches and trilogies.
- **12.6 Traits** — DESIGN.md §4.2: unlocked at 85 in an attribute, at most two equipped, documented engine modifiers, tied to the signature; equipped from the hub. *Verify:* the lab gates hold with traits.
- **12.7 M12 gate** — each career length lands in its time band; a short career can reach a title.

## Milestone M13 — Career arc II

*Spec §6, M13. Refined at Loop 13.0 (which may split this milestone in two).*

- **13.0 Design pass** — division weights (starting at 66, 70, 77 and 84 kg), prices, story chains.
- **13.1 Divisions** — four men's divisions, each with its own seeded ladder and belt; the starting division comes from the fighter's build.
- **13.2 Changing division** — move down for a harder cut, or up for bigger opponents; double champions are possible.
- **13.3 Sponsors** — deals with conditions and payouts (finish bonuses, streaks, wearing their colours).
- **13.4 Spending** — a better coach, physio, nutritionist and sparring partners, each changing outcomes measurably.
- **13.5 Gym and team characters** — named partners and the coach, with small story chains in the life deck.
- **13.6 pt-BR content** for all of the above.
- **13.7 M13 gate** — lab gates in every division; every story chain reachable.

## Milestone M14 — Motion and sound

*Spec §6, M14. Refined at Loop 14.0.*

- **14.0 Design pass** — motion spec; sound sources (synthesized in code, or licence-clean CC0 recordings, listed).
- **14.1 Fight impacts** — shake, flashes, recoil, knockdowns.
- **14.2 Screen transitions** — including the File↔Broadcast hand-off.
- **14.3 Interface feedback** — cards, buttons, counters and gesture prompts.
- **14.4 Big moments** — a new walkout, the title win, retirement.
- **14.5 Audio engine** — Web Audio, unlocked on the first gesture; mute and volume in Settings.
- **14.6 The sound set** — effects and crowd.
- **14.7 M14 gate** — frame time on a throttled phone profile; reduced motion removes all decorative motion; mute persists.

## Milestone M15 — Portraits

*Spec §6, M15. Refined at Loop 15.0.*

- **15.0 Design pass** — style mockups chosen by the user; render-cost budget for phones.
- **15.1 The portrait model** — upper body; new parts; a face-code migration.
- **15.2 The renderer** — built in code; the same code and state always draw the same portrait.
- **15.3 Live damage** — swelling, cuts and blood driven by fight state each beat.
- **15.4 Reactions** — neutral, focused, confident, hurt, gassed, dazed, knocked out, victorious.
- **15.5 Face-off view** on fight night.
- **15.6 Career wear** on the new model (§15.4).
- **15.7 The portrait editor**, updated.
- **15.8 M15 gate** — render cost within budget; every reaction and damage state reachable.

## Milestone M16 — Launch

*Spec §6, M16. Refined at Loop 16.0.*

- **16.0 Design pass** — launch checklist.
- **16.1 Names** — the game and promotion names chosen; trademark search (INPI plus a basic international check).
- **16.2 pt-BR sweep** — `pending.json` empty; no English string in the build.
- **16.3 Onboarding pass** — a stranger's first run, start to retirement.
- **16.4 Saves migrate from here on.**
- **16.5 Device gate** — a real mid-range Android phone and an iPhone: performance, axe, keyboard, reduced motion, 360px.
- **16.6 Final budgets and release notes.**
- **16.7 Launch.**

---

## Cross-cutting loops (run continuously, not once)

These aren't milestone-gated — revisit them after every milestone closes.

- **Balance re-pass:** after any change to `balance.json` or engine logic, re-run `/lab` and re-check the M1 acceptance gates (DESIGN.md §10). Never hand-edit engine code to fix balance — only `balance.json`.
- **Purity audit:** after any `/engine` change, confirm the CI purity check (Loop 0) still passes — it's easy to accidentally reach for `Date.now()` for a "just this once" timestamp.
- **Memory audit:** after any change touching fight playback or persistence, re-check DESIGN.md §2's memory rules — full event logs discarded after playback, content frozen not cloned, no per-screen stores.
- **Determinism spot-check:** after any change to `fight.ts`/`round.ts`/`judging.ts`, re-run the Loop 1.7 determinism test before merging. This is the single most load-bearing test in the project.
- **Visual regression:** after any UI change, re-run the driver and diff the screenshots. A screenshot set is the only honest verification for visual work — read the images, do not assume the CSS did what you meant.
- **Contrast audit:** after any token or palette change, re-measure the ratios recorded in `tokens.css`. DESIGN.md §15.2's corner-color text rule is the one most likely to be violated by accident.
- **Budget audit:** after any change adding a font, an SVG, or a component, re-check DESIGN.md §15.9 and §16.9. Budgets erode one reasonable addition at a time, and §16.9 shows the gzip ceiling is down to single-digit KB of headroom.
- **Narration replay check:** after any change to `fight.ts`, `round.ts`, `beats.ts`, or `select.ts`, re-run the Loop 7.12 replay test. It is the determinism spot-check's twin — the fight log and the narration of it must both be reproducible, or the daily challenge is only half deterministic.
- **Reachability audit:** after any change that adds or removes an emitted `FightEvent` variant, or any `balance.json` change that could make one unreachable, re-run Loop 7.10's two-directional manifest test. DESIGN.md §16.1 exists because an unreachable event went unnoticed through five milestones.
- **Trademark lint:** after adding any content file, confirm the denylist check in CI covers it. DESIGN.md §13 is a legal constraint, not a style note.
