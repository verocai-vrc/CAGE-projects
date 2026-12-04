# CAGE Revamp — Design (M9–M16)

**Date:** 2026-12-04 · **Status:** draft for approval · **Covers:** milestones M9–M16

**Relationship to DESIGN.md.** This document amends DESIGN.md where §4 below says so. From M9 on, where the two conflict, this document wins; Loop 9.0 folds the amendments into DESIGN.md so the project has one source of truth again.

Items marked *(my call)* were decided by Claude while writing this, not in the interview. Every other decision here was made by the project owner.

---

## 1. Why this revamp

M1–M8 built a complete, tested career game. Playtests found four problems:

1. **Camp gives no real choice.** Confirmed in code: the energy bar starts every week with all four drag handles stacked at its left edge, so there is nothing visible to grab. Even when found, "training" raises six attributes by the same amount (`career/camp.ts`), so there is nothing to aim, and a single point of training rounds to zero gain.
2. **Fights are mostly watched.** A three-round bout has two corner calls and up to three player moments, each a 35% roll (`engine/fight.ts`). Playtesters want more quick-time events and decisions during the fight.
3. **The player's fighter has no identity.** Every career is "Your Fighter" from the USA with a generated nickname. The face editor is the only customization.
4. **Presentation is thin.** Animation and transitions are sparse, and the portraits need a real upgrade.

The revamp's purpose is to make CAGE good enough for a **public web release in Brazilian Portuguese**.

### Success: four goals, all required

| # | Goal | What a playtester should be able to say *(phrasing: my call)* |
|---|---|---|
| G1 | **Feels like I'm fighting** — the north star and the first thing built | "I chose that shot and I landed it." |
| G2 | Every choice matters | "My camp and my game plan won that fight." |
| G3 | My fighter is mine | "My name, my style, my signature move." |
| G4 | Polished presentation | "It looks and sounds like a real broadcast." |

---

## 2. Audience, platform, language, release

- **Audience:** strangers, through a public web release. Still a static site on GitHub Pages.
- **Platform:** about 70% phones and 30% desktop. Every interaction is designed **touch-first** with **full keyboard parity**, and layouts are designed at 360px wide first.
- **Language:** **Brazilian Portuguese (pt-BR) only** at launch, maybe English later. All player-facing text goes through a language layer, so a second language can be added without touching screens. Code, comments, docs and tests stay in English *(my call)*.
- **Release:** CAGE goes public only when M9–M16 are all done. Playtesters see every milestone along the way.
- **Names:** "CAGE" and "Vantage Fight League (VFL)" stay as working names until M16, where the final names are chosen and checked.

---

## 3. Goals, non-goals, anti-goals

**In scope:** everything listed under the milestones in §6.

**Non-goals (decided out of this revamp):**

- Women's divisions.
- Media, press conferences and trash talk.
- Unlocks or legacy that carry over between careers.
- English, or any second language, at launch.
- Assist settings for quick-time events (slower timers, bigger windows). Auto-resolve is the only accommodation.
- Music or licensed tracks. Sound means effects and crowd noise only.
- Any backend: no accounts, cloud saves or online leaderboards.
- Hand-drawn or AI-image art pipelines. Portraits are built in code.

**Anti-goals (failures even if everything technically works):**

- **Reflexes beat stats.** A clearly weaker fighter wins because the player is good at quick-time events. Stats lead and skill tilts; the lab enforces it (§6, M9-F).
- **Fights drag.** A prelim feels like a chore, or a career overshoots the length the player chose.
- **Phones fight the game.** Gestures collide with page scrolling or the browser's edge back-swipe, or thumbs cover the action.
- **The daily stops being fair.** Two players with the same date and the same inputs get different results.
- **The Portuguese reads like a translation.** Commentary and events are written for pt-BR, not converted.
- **Every fight feels the same.** Big fights must feel bigger than prelims.
- **Choices without honest information.** Every choice shows what it costs, as `ChoiceCard`'s consequence chip does today.

---

## 4. Ground rules: kept, changed, retired

| Rule (where in DESIGN.md) | Status | Notes |
|---|---|---|
| Seeded and repeatable (pillar 4, §16.2) | **Kept** | Extended: the same seed **plus the same recorded player inputs** gives an identical career, narration included. |
| No backend (§0) | **Kept** | |
| Pure engine, pure `/narration` (pillar 1, Appendix B) | **Kept** *(my call)* | Determinism depends on it. Gestures live in `/ui`; only their results enter the engine, as recorded inputs. |
| Balance lab and its gates (pillar 5, §10) | **Kept, extended** *(my call)* | Auto-resolve is the lab's baseline; new gates bound how much skill can swing a fight (M9-F). |
| Fair to skip (§7) | **Kept** | Every prompt can be auto-resolved at the engine's own odds; "Skip to end" stays. |
| Back path on every screen except fight night (§16.3) | **Kept** | |
| Content is the enemy, hard content caps (pillar 3, §12) | **Changed** | Content is affordable now. Each milestone sets its own content sizes, and every pool keeps coverage floors, a reachability manifest and the likeness denylist. |
| One or two moment mechanics (pillar 6, §7) | **Changed** | Four gestures plus decisions (M9-C, M9-E). |
| Byte budgets (§15.9, §16.9) | **Changed** | Looser ceilings, still enforced in CI, re-set from measurements at the start of each milestone (§7). |
| Zero raster assets, SVG-only art (§15.9) | **Retired** | Image and audio files are allowed. Portraits are still built in code. |
| English UI | **Retired** | pt-BR through a language layer. |
| One weight class, fixed 25-fight career (§8.4, §12) | **Retired** | Divisions in M13; career length chosen by the player in M12. |

---

## 5. Approaches considered

### 5.1 Where the Portuguese rewrite goes — decided: set up first, write as we go

| Option | Trade-off |
|---|---|
| **Set up first, write as we go (chosen)** | M9 opens with the language layer and converts the menus. Each milestone then writes its own text in pt-BR. Nothing is written twice and fight work starts at once. Playtest builds mix languages until the M16 sweep. |
| All Portuguese first | Fully Portuguese playtests sooner, but fight work starts a milestone later, and some commentary is rewritten again when M9 adds new beats. |
| Portuguese at the end | Fastest start on fights, but every new line is written twice, and English-shaped templates (nickname word order, agreement) need rework. |

### 5.2 How in-fight decisions reach the engine — *(my call)*: recorded inputs, re-simulated

| Option | Trade-off |
|---|---|
| **Recorded inputs plus re-simulation (chosen)** | The engine stays a one-shot pure function. Each answered prompt is stored as `{ choice, performance }`; the fight is re-simulated with every input so far, and playback continues from the prompt. Corner calls and moments already work this way: proven, persisted in about 200 bytes, and resumable after a reload. Cost: one re-simulation per prompt, which takes milliseconds. |
| Step-by-step resumable engine | A natural fit for many prompts, but it means a large engine rewrite, a serialized engine state to persist, and determinism to prove again. |
| Prompts that only change the UI | Cheap, but the choice would not change the fight. Rejected: it fails G1 and G2. |

### 5.3 Planning granularity — *(my call)*

One roadmap now: this document plus a list of loops per milestone in DEVELOPMENT_LOOPS.md. Each milestone opens with a short design pass (Loop N.0) that fixes the numbers and shows mockups wherever the look is being decided; it may amend that milestone's loops. M9 is planned in full detail now.

### 5.4 Close M8 first — *(my call)*

Run Loop 8.9, M8's exit gate, before M9, so the revamp starts from a verified baseline.

---

## 6. Milestones

| Milestone | Delivers | Serves |
|---|---|---|
| M8 close-out | Loop 8.9's gate | baseline |
| **M9** Fight night | language layer; fight tiers; prompts (a decision, then a gesture); game plan; hurt and finish calls; richer corner; pt-BR commentary; a first fight that teaches itself | G1, G2 |
| **M10** Camp | dated offers; session cards; targeted training; opponent prep; playable sparring; life and weight; pt-BR life events | G2 |
| **M11** Your fighter | name, nickname, nationality, stance, style, signature move, gear, walkout; pt-BR character creation | G3 |
| **M12** Career arc I | career length; title fights and defences; rivals and rematches; traits | G2, G3 |
| **M13** Career arc II | weight classes; sponsors and spending; gym and team characters | G2 |
| **M14** Motion and sound | impacts, transitions, interface feedback, big moments; effects and crowd | G4, G1 |
| **M15** Portraits | rebuilt in code: upper body, live damage, reactions, face-off view | G4, G3 |
| **M16** Launch | names; pt-BR sweep; onboarding pass; real-device gates; release | all |

### M9 — Fight night

**M9-A Language layer.**
- A `t(key, vars)` function and pt-BR catalogs under `src/i18n/pt-BR/`, grouped by screen. A missing key fails a test; there are no runtime fallback strings (the same rule as narration slots, §16.6).
- Formatting through `Intl` with `pt-BR`: numbers `12.800`, dates `04/12/2026`, purses as `US$ 12.800` *(my call: Brazilian fight coverage reports purses in dollars)*.
- `<html lang="pt-BR">`.
- Text-bearing content (narration, life events, amateur moments, nicknames) gains a locale dimension; structural content (`balance.json`, archetype numbers) stays locale-free.
- Fonts: the subsets already cover Latin-1 accents (`U+00C0–00FF`). Add `U+00AA` and `U+00BA` (ª and º, as in "1º round" and "3ª luta"), and add a test that every character in every pt-BR catalog and content file is inside the subsets' declared ranges.
- A source test forbids raw text in JSX outside the catalog, with an allowlist for symbols such as ←, → and ·.
- M9 converts every string shown in the menus or on fight night, wherever it lives today: JSX, the share text, and the display text inside structural content (archetype names, attribute labels, weakness descriptions, judges, gym and coach names and descriptions). The 60 life events wait for M10 and the amateur moments for M11 *(my call)*.
- English content still in use is listed in a *pending pt-BR* manifest. M10, M11 and M13 burn it down, and it must be empty at M16's gate.
- Settings shows no language selector until a second language exists *(my call)*.

**M9-B Fight tiers.**
- `FightTier = 'prelim' | 'main' | 'title'`, decided deterministically when an offer is generated, from ranking and hype (exact rule in Loop 9.0). It is shown on the offer and the scout card.
- Rounds: prelim 3, main 3, title 5. The title tier stays unused until M12.
- In-round prompts per round: prelim 1, main 2–3, title 3, set in `balance.json`. A corner between every round in every tier.
- Starting pace targets, calibrated in Loop 9.16, for a player who answers promptly: prelim about 2 minutes, main about 4, title about 7.

**M9-C Prompts: a decision, then a gesture.**
- A prompt is a **situation** ("he's backed to the fence", "he shoots!", "you're rocked"), **2–3 actions**, each shown as a `ChoiceCard` with an honest consequence chip, and a **gesture** that carries out the chosen action.
- Starting set of situations, finalized in Loop 9.0: an opening on the feet, defending an attack, the clinch, a takedown attempt (yours or theirs), top position, bottom position, a submission (attacking or defending), a scramble, you're hurt, they're hurt.
- **The fight pauses while the player decides. The gesture is timed.**
- Engine: prompts are emitted at check boundaries from the state before them, with one unconditional trigger roll per eligible check, so an earlier prompt never moves. Each answered prompt is recorded as `PromptInput { choice, performance }` with performance in [−1, +1]. The fight re-simulates with all recorded inputs, and playback resumes at the prompt.
- Auto-resolve: an unanswered prompt takes the fighter's default action for that situation (from the game plan and style) at performance 0, which is exactly the engine's unaided roll. Every prompt has an "Auto" control, and "Skip to end" auto-resolves everything left.
- Today's three moment kinds (scramble, submission escape, finishing sequence) become prompt situations. `MomentBar`'s risk ladder retires; its push-your-luck lives on in the hurt and finish decisions *(my call)*.
- New `FightEvent` variants for prompts; the reachability manifest (§16.1) and narration beats follow them.

**M9-D Game plan.**
- Before round 1 the player picks one of 3–4 plans, built from the scouting report (tendencies at the player's fight-IQ fidelity, §16.5) and their own style. Until M11 adds an explicit style, "style" means the fighter's archetype *(my call)*. Examples: *Leva pro chão cedo*, *Trocação na distância*, *Pressão total*, *Contra-ataque*.
- A plan sets default tactics for every round, weights which situations come up, and sets each situation's auto action.
- The corner can switch plans between rounds. A low-IQ fighter can be offered a plan built on a false tendency, by §16.5's honesty rule.
- M10's opponent prep unlocks extra plans.

**M9-E Gestures: four, reused everywhere.**

| Gesture | Used for | Touch | Keys |
|---|---|---|---|
| Tap on timing | strikes, counters, timing a shot | tap as the marker crosses the zone | Space or Enter |
| Swipe a direction | slips, rolls, level changes, sprawls | swipe the cued direction | arrow keys |
| Hold and release | loaded shots, escapes, posture | hold, release in the sweet spot | hold Space |
| Rapid taps | scrambles, fighting hands, getting up | tap repeatedly to fill a meter | press Space repeatedly |

- Gestures happen in a fixed thumb zone in the bottom ~40% of the screen, with `touch-action: none` there, nothing within ~24px of the screen edges (where browsers take back-swipes), and targets of at least 48px.
- A gesture's result is a performance in [−1, +1]. Gesture components are UI-only and seeded from the bout seed; there is no `Math.random` (the rule `MomentBar` has followed since Loop 7.18).
- Reduced motion: the sweeping marker of a timing gesture is essential motion and stays; all decorative motion goes *(my call)*.

**M9-F Stats shape difficulty; stats lead and skill tilts.**
- `qteSpec(situation, action, player, opponent, fightState)` returns the gesture's parameters (window width, marker speed, how early the opponent's tell shows, taps needed). It is pure and tested: each parameter moves in one direction with the stat that drives it, and is clamped to a range.
- Starting mapping, tuned in Loop 9.0: the tap window grows with technique and speed against the opponent's speed; the swipe window and tell lead grow with speed and fight IQ; the hold sweet spot grows with power (attacking) or with ground control and wrestling (escaping); taps needed grow with the opponent's wrestling over the player's, scaled by stamina. Low stamina and being hurt shrink every window.
- Performance enters the engine as a bounded tilt on the action's contested roll, the way moments do today (`momentSkillSwing`).
- **New lab gates** (starting numbers, tuned in 9.0): between equal fighters, every prompt at +1 wins at most 75% and every prompt at −1 still wins at least 25%; against an opponent 15 points better on every pillar, perfect play wins at most 40%. Auto-resolve must still pass the existing M1 gates.
- The gates isolate gesture skill: they play each situation's default action and vary only the performance. How much the *choice* of action swings a fight is measured and reported in 9.0 for calibration, but not gated, because decisions are meant to matter (G2) *(my call)*.

**M9-G Hurt and finish calls.** When the player is rocked: protect (cover up or clinch) or fire back, then a gesture. When the opponent is rocked: swarm or stay patient. These always happen and do not count against the tier's prompt budget.

**M9-H Richer corner.** Between rounds:
- the tactic call that exists today;
- cut work when the fighter is cut (spend the minute on the cut, which limits its effect next round, or on instructions);
- the coach's read, whose accuracy already follows coach acuity and the fighter's fight IQ (`narration/corner.ts`);
- switching the game plan.

A cut is a new state derived from head damage taken; it shrinks gesture windows and slightly lowers defence. Its exact effect is set in Loop 9.0.

**M9-I Commentary in pt-BR.**
- Rewritten in the voice of a Brazilian fight broadcast; the English pool is reference only. Same schema and selector (§16.6): one random draw per beat, priority tiers, cooldowns, total slot resolution.
- New beat kinds: the game plan (at the opening), a prompt's setup, an action's outcome (per situation, success or failure), hurt calls, cuts, corner work. Each has a coverage floor, and the reachability manifest is checked in both directions.
- The likeness and trademark denylist grows for the Brazilian scene: real promotions and events, real fighters' names and nicknames, real broadcasters and their signature catchphrases.
- The nickname pool is rewritten in pt-BR too, since the commentators say the nicknames.

**M9-J The first fight teaches itself.** In a player's first fight, each gesture's first appearance shows a one-line tip and a forgiving window. Tips are remembered per device in the settings slice, not per career, and can be reset in Settings *(my call)*.

**M9-K Persistence.** `ActiveBout` gains `gamePlan` and `promptInputs`; a reload resumes at the last answered prompt. `SAVE_VERSION` bumps and careers in progress are discarded, which is acceptable before launch (§7).

**M9 exit gate:**
- A fight can be played start to finish by touch (Playwright touch emulation at 360px), by keyboard alone, and fully auto-resolved.
- Determinism: the same seed and inputs give an identical fight and narration, twice; an input never changes anything before its prompt.
- Lab: M1 gates pass at auto-resolve; the new skill gates pass.
- Pace: measured fight durations per tier are inside the targets.
- pt-BR: menus and fight night contain no English; the pending manifest lists what remains.
- Re-set budgets pass; zero serious or critical axe findings; no horizontal scroll at 360px.
- A human step: you or a playtester plays at least one prelim and one main event on a real phone, and the gestures feel right. Claude can't hold a phone, so this item is yours.

### M10 — Camp

- **Dated offers.** Each offer says how many weeks out it is (2–8). Short notice (3 weeks or less) pays more purse and hype. Accepting books the fight; camp weeks count down to it; fight week resolves the weight cut. Without a booked fight, weeks still pass, bars still decay and the slate refreshes; turning offers down costs hype. Numbers are set in 10.0.
- **Session cards.** A week has a fixed number of session slots (starting at 5) instead of the 10-point energy bar, and the player taps cards to fill them: striking, wrestling, jiu-jitsu, strength and conditioning (power and chin), roadwork (cardio), film study (fight IQ, and opponent prep when a fight is booked), recovery (condition), weight management (the cut), and life (partner, training partners, sponsors). Each card says exactly what it moves. Big touch targets, keyboard operable. `BudgetSplit` retires.
- **Targeted training.** Each card raises one or two attributes. Chin and fight IQ become trainable, chin slowest. Gains shrink above about 80. Progress accumulates fractionally, so one session always counts. The gym-specialty and training-partner multipliers stay.
- **Opponent prep.** With a fight booked, film study and drilling build prep for that opponent. Prep unlocks extra game plans (M9-D) and widens gesture windows against that opponent's signature tendencies. Its fidelity follows fight IQ.
- **Playable sparring.** An optional "hard sparring" card plays a short drill of M9's gestures (3–5 prompts) that scales the week's gains. It carries a small seeded injury risk, higher when condition is low. It can be auto-resolved.
- **Life and weight.** Life events still draw weekly from the no-repeat deck (Loop 8.4); weight management is a card; the cut still resolves on fight week.
- **The first camp teaches itself** with one-time tips.
- **pt-BR:** the 60 life events are rewritten in a local voice, along with the camp, life and offers text.
- **Exit:** the driver plays several camps by touch and by keyboard; every card's effect is checked against the store; training can target the player's weakness; prep unlocks a plan; the sparring injury rate stays inside its band across a seeded sweep; the pending pt-BR manifest shrinks.

### M11 — Your fighter

- Character creation gains:
  - **name** (first and last) and **nickname**: pick from pt-BR suggestions or write one, filtered against the likeness denylist and a basic profanity list;
  - **nationality**, which sets the flag and commentary references, with no home-crowd effect because the game has no venues *(my call)*;
  - **stance**;
  - **style and signature move**: a list per style; the signature appears as a special action in prompts and in commentary through a new slot;
  - **gear**: shorts and glove colours, which the M15 portraits use;
  - **walkout**: an entrance style the walkout and the commentary describe.
- The six amateur moments are rewritten in pt-BR, and the reveal screen shows the new identity.
- The skip path and the daily generate an identity automatically. In a daily, only cosmetic choices (name, nickname, gear, walkout) can be edited, so every player's stats stay identical.
- **Exit:** a custom fighter's name, nickname and signature appear in commentary, the ledger, the career card and the share text; daily stats stay identical across players; the denylist blocks real fighters' nicknames.

### M12 — Career arc I

- **Career length**, chosen on the new-run screen: short, standard or long, defined by playing time rather than fight count (starting targets: about 20, 40 and 75 minutes) *(my call)*. Loop 12.0 derives each length's fight count from the pace measured in M9–M11, and scales the ladder's pace so a short career can still reach a title.
- The daily challenge always uses the short length, so every player's daily is the same size and stays comparable *(my call)*.
- **Title fights:** reaching #1 earns a title-shot offer (title tier, five rounds). Winning makes you champion; defences come against top contenders; reigns and defences appear on the career card and in the share text; the belt can be lost.
- **Rivals and rematches:** an opponent who beat you can call you out on the aftermath. Rematch and trilogy offers are tagged with grudge stakes and get their own commentary. The card's rival stays derived (§8.5).
- **Traits**, as DESIGN.md §4.2 designed them: unlocked by reaching 85 in an attribute, at most two equipped, each a documented engine modifier. Traits enhance the signature move, for example with wider windows. They are equipped from the hub.
- **Exit:** each career length finishes inside its target time band (timed in the driver); a title shot is reachable in a short career; a rematch happens in a seeded career; trait modifiers pass the lab gates.

### M13 — Career arc II

- **Weight classes:** four men's divisions (starting at 66, 70, 77 and 84 kg). You start in the division your build suggests and can move between fights: down means a harder cut, up means bigger opponents. Each division has its own seeded ladder and belt, so a double champion is possible.
- **Sponsors and spending:** sponsor deals with conditions and payouts (finish bonuses, streak bonuses, wearing their colours). Money buys a better coach (more accurate advice), a physio (faster healing), a nutritionist (cleaner cuts), better sparring partners (more training gain) and gym moves (which already exist).
- **Gym and team characters:** two or three named training partners, and the coach, become characters with small story chains (linked events in the life deck) who react to results. Training-partner quality is tied to them.
- All of it written in pt-BR.
- **Exit:** lab gates pass in every division; each spending option changes outcomes measurably; every story chain is reachable.

### M14 — Motion and sound

- **Motion:** fight impacts (shake, flashes, recoil, knockdowns), screen transitions (including the File↔Broadcast hand-off), interface feedback (cards, buttons, counters, gesture prompts), and big moments (a new walkout, the title win, retirement).
- **Sound:** effects and crowd through Web Audio, with mute and volume in Settings. Audio starts after the first tap or key press. Whether sounds are synthesized in code or come from CC0 recordings is decided in 14.0; any recording must be licence-clean and listed.
- **Exit:** frame time stays within budget on a throttled phone profile; reduced motion removes all decorative motion; the mute setting persists.

### M15 — Portraits

- Rebuilt in code, including the upper body: shoulders, torso, tattoos, and gear colours from M11.
- Live damage during fights (swelling, cuts, blood) driven by fight state each beat; career wear (§15.4) is kept.
- Reactions: neutral, focused, confident, hurt, gassed, dazed, knocked out, victorious.
- A face-off view on fight night.
- The style direction is chosen from mockups in 15.0, and the portrait editor is updated.
- **Exit:** the render cost of a portrait is within budget on a throttled phone; the same face code and state always draw the same portrait; every reaction and damage state is reachable.

### M16 — Launch

- Choose the game and promotion names, and run a trademark search (Brazil's INPI plus a basic international check).
- pt-BR sweep: the pending manifest is empty and no English string remains in the build.
- Onboarding pass: a stranger's first run, start to retirement, reviewed end to end.
- Device gate on a real mid-range Android phone and an iPhone: performance, accessibility (axe, keyboard, reduced motion), 360px layouts.
- Final budgets, release notes, deploy.

---

## 7. Rules every milestone follows

- **Shape:** it opens with a design pass (Loop N.0), where numbers are fixed, mockups are shown wherever the look is decided, and budgets are re-set; it closes with a gate loop that measures every exit item.
- **Determinism:** the same seed and inputs give the same career; each milestone extends the replay test to its new inputs.
- **Lab:** re-run after any engine or balance change; both the auto-resolve gates and the skill gates must pass.
- **Touch and keyboard:** every new interaction has both, and the driver plays it both ways (touch emulation at 360px).
- **pt-BR:** every new player-facing string goes through the language layer and is written in pt-BR, then reviewed by a native speaker (you or a playtester) at the milestone gate.
- **Budgets:** ceilings are set from measurements at N.0 and enforced in CI; first-load transfer stays the check that matters most for phones.
- **Screens:** every screen has a back path (fight night excepted), empty and error states, zero serious or critical axe findings, no horizontal scroll at 360px, and screenshots at 360/768/1280.
- **Content:** every pool has coverage floors and a reachability manifest, and the denylist runs on every content file.
- **Saves:** `SAVE_VERSION` bumps that discard careers in progress are allowed until launch, since runs are short; from M16 on, saves migrate.

---

## 8. Left to each milestone's design pass

- Exact numbers: tier rules, prompts per round, gesture windows, training gains, prices, injury rates, career lengths, division weights.
- M9's final catalogue of situations and actions.
- Mockups: fight-night prompt layout (M9), session cards (M10), identity steps in character creation (M11), portrait style (M15).
- Sound sources (M14).
- New budget ceilings at the start of each milestone.

---

## 9. Risks

| Risk | How it's handled |
|---|---|
| Fights get long | Pace targets per tier, measured by the driver at every gate. |
| Gestures conflict with phone browsers | Thumb-zone rules (M9-E), touch emulation in CI, and real-device checks at M9's gate and in M16. |
| Skill swamps stats | The lab's skill gates (M9-F). |
| pt-BR quality | Written natively, not translated; a native-speaker review at every gate. |
| M12–M13 scope | Each opens with a design pass that can split it into two milestones. |
| Saves discarded between milestones | Accepted before launch; playtesters are told when it happens. |

---

## 10. Calls Claude made — please check

1. Code, comments, docs and tests stay in English; only player-facing text is pt-BR.
2. Purses shown as US$ with pt-BR number formatting.
3. Engine purity and the balance lab stay, and the lab gains skill gates.
4. In-fight decisions reach the engine as recorded inputs with re-simulation (§5.2).
5. One roadmap now, a design pass at the start of each milestone, and M9 planned in full detail.
6. Loop 8.9 (M8's gate) runs before M9.
7. `MomentBar`'s risk ladder retires; four gestures replace the two current mechanics.
8. Under reduced motion, a timing gesture's sweeping marker stays (it's essential); decorative motion goes.
9. Gesture tips are remembered per device, not per career.
10. Nationality is cosmetic and appears in commentary; there's no home-crowd effect.
11. No language selector until a second language exists.
12. The starting numbers throughout (prompts per round, pace targets, skill-gate bands, session slots, career lengths, division weights) are proposals that each milestone's design pass tunes.
13. M9 converts every string shown in menus or on fight night, including display text inside structural content; life events wait for M10 and amateur moments for M11.
14. Until M11, a fighter's "style" for game plans is their archetype.
15. The skill gates vary gesture performance only; the swing from choosing actions is measured but not gated.
16. Career lengths are set by playing time (about 20, 40 and 75 minutes), with fight counts derived in M12; the daily always uses the short length.
