// engine/fight.ts — simulateFight(a, b, tactics, rng): FightResult (§6).
// The engine's public entry point: composes the round-tick loop (striking,
// position, damage/finish, weight-cut modifiers — Loops 1.3-1.6) with
// judging (Loop 1.5) into the full event log + a compact, persistable
// summary. Pure: no Math.random, Date, window, or document; every roll goes
// through the rng instance the caller supplies.
//
// FightResult.seed: the engine only ever receives an already-constructed
// RNG instance (§5 — "it never creates its own"), so it has no way to
// recover the human-readable seed string that produced it. simulateFight
// leaves it as ''; the composition layer that built the RNG (lab, daily
// challenge, career code) is expected to set result.seed afterward if it
// needs to be displayed or shared.

import type { RNG } from './rng';
import type {
  ActionDef,
  Fighter,
  FightEvent,
  FightMethod,
  FightResult,
  FightOptions,
  FightTier,
  GamePlan,
  PromptInputs,
  PromptSituation,
  Scorecard,
  TacticId,
  Tactics,
} from './types';
import {
  computePillars,
  effectiveChin,
  resolvePositionChange,
  resolveStrike,
  rollFinish,
  staminaDrainPerTick,
  strikeDamage,
  tickStamina,
  type Pillars,
} from './round';
import { resolveCutPenalty } from './weightcut';
import { decideFight, scoreFight, scorecardTotal, type RoundTape } from './judging';
import { balance, judges } from '../content';
import { promptBudget, roundsFor } from './tier';
import {
  effectiveTactic,
  liveMods,
  openWindow,
  planById,
  planIdAt,
  promptFires,
  resolveExchange,
  tickWindow,
  type ActiveWindow,
  type PromptPolicy,
} from './prompts';

const MAX_HEALTH = 100;
const MAX_CUT_LEVEL = 3;

type Side = 'a' | 'b';

function otherSide(side: Side): Side {
  return side === 'a' ? 'b' : 'a';
}

interface FighterRuntime {
  fighter: Fighter;
  pillars: Pillars;
  cutPenalty: number;
  stamina: number;
  health: number;
  rocked: boolean;
  /** Round of this side's knockdown, or null. A prompt's `self.hurt` is "knocked
   *  down this round" — the same transient state the HUD shows (it clears at the
   *  round break), unlike the `rocked` latch above. */
  rockedRound: number | null;
  /** The modifiers this side's last prompt left it with (rule 6). */
  window: ActiveWindow | null;
  /** Cut level, 0..MAX_CUT_LEVEL (Loop 9.8). */
  cut: number;
}

function emptyTape(round: number): RoundTape {
  return {
    round,
    strikesLandedA: 0,
    strikesLandedB: 0,
    controlTimeA: 0,
    controlTimeB: 0,
    knockdownsA: 0,
    knockdownsB: 0,
    submissionThreatsA: 0,
    submissionThreatsB: 0,
  };
}

// --- Weakness (§16.5) ---
//
// Loop 7.3. `weakness` had been a caption since Loop 4.4: the reveal screen
// names "the explicitly-named exploitable hole" and nothing in the engine read
// the field. It is now one constant, `balance.weaknessPenalty`, subtracted from
// the defender's pillar value at exactly one contested roll per id:
//
//   striking-defense    the defender's striking in resolveStrike
//   takedown-defense    the defender's grappling in the takedown resolvePositionChange
//   submission-defense  the defender's grappling in the submission roll
//
// One roll each, so the three ids are separable and testable in isolation — a
// fighter weak to takedowns is not quietly also easier to hit. Deterministic:
// no new rng.next() anywhere, so a fight with weaknesses on both sides consumes
// the identical random stream a fight with none does, and Loop 1.7's
// byte-identical determinism test is untouched.
//
// Applied at the call site like cutPenalty and the tactic modifiers, keeping
// round.ts's roll functions ignorant of what a weakness is.
const WEAKNESS_STRIKING_DEFENSE = 'striking-defense';
const WEAKNESS_TAKEDOWN_DEFENSE = 'takedown-defense';
const WEAKNESS_SUBMISSION_DEFENSE = 'submission-defense';

/** The penalty this fighter carries at `id`'s roll — 0 unless it is their weakness. */
function weaknessPenalty(runtime: FighterRuntime, id: string): number {
  return runtime.fighter.weakness === id ? balance.weaknessPenalty : 0;
}

// Real trade-offs per §6.7, applied at the call site so round.ts's roll
// functions stay tactic-agnostic (same pattern as cutPenalty). All deltas
// are additive/multiplicative on existing pillar values — no new roll paths.
//
// Tuning note (all values live in balance.json, never here): stamina
// COMPOUNDS — it multiplies accuracy on every later roll — while a striking
// delta is a one-off edge on a single roll. So a stamina cost that looks
// small per tick outweighs a large pillar bonus across a fight. pressPace is
// deliberately tuned to a round-1 surge that reverses into a round-3 fade
// (§6.3's "fast starter who fades"), NOT a whole-fight volume gain: at
// bonus=20/drain=0.15 the striker fixture lands ~+5% in round 1 and ~-22% in
// round 3 vs balanced. Re-check tests/corner.spec.ts if these are retuned.
//
// 'balanced' and 'shootTakedowns' return all-neutral modifiers. Since Loop 9.7
// a fight with no tactics map is no longer the pre-tactics engine: each side
// fights its game plan's tactics (rule 1), and a striker's default plan is
// `pressure`, i.e. pressPace every round.
interface TacticModifiers {
  ownStrikingDelta: number; // added to own striking pillar when attacking
  opponentStrikingDelta: number; // added to own striking pillar when it's used as the opponent's defense
  powerMultiplier: number; // multiplies power for damage + finish rolls
  staminaDrainBonus: number; // extra per-tick stamina drain
}

function tacticModifiersFor(tactic: TacticId): TacticModifiers {
  switch (tactic) {
    case 'pressPace':
      return {
        ownStrikingDelta: balance.pressPaceStrikingBonus,
        opponentStrikingDelta: 0,
        powerMultiplier: 1,
        staminaDrainBonus: balance.pressPaceStaminaDrainBonus,
      };
    case 'protectLead':
      return {
        ownStrikingDelta: -balance.protectLeadStrikingPenalty,
        opponentStrikingDelta: balance.protectLeadDefenseBonus,
        powerMultiplier: 1,
        staminaDrainBonus: 0,
      };
    case 'headhunt':
      return {
        ownStrikingDelta: -balance.headhuntStrikingPenalty,
        opponentStrikingDelta: 0,
        powerMultiplier: balance.headhuntPowerMultiplier,
        staminaDrainBonus: 0,
      };
    case 'shootTakedowns':
    case 'balanced':
    default:
      return { ownStrikingDelta: 0, opponentStrikingDelta: 0, powerMultiplier: 1, staminaDrainBonus: 0 };
  }
}

type TapeCounter = 'strikesLanded' | 'controlTime' | 'knockdowns' | 'submissionThreats';

function bumpTape(tape: RoundTape, side: Side, counter: TapeCounter): void {
  const suffix = side === 'a' ? 'A' : 'B';
  const field = `${counter}${suffix}` as keyof RoundTape;
  (tape[field] as number)++;
}

interface FinishOutcome {
  winner: Side;
  method: FightMethod;
}


// Fighter A is the player — prompts are always asked from side a's chair.
const PLAYER_SIDE: Side = 'a';

/**
 * Everything one bout's helpers share. One object rather than ten parameters:
 * applyStrike, runPrompt and applyImmediate call each other (a counter-knee
 * lands a strike, a strike can rock someone, a rocked fighter gets a hurt
 * prompt), and threading the state through each signature by hand was how
 * the old moment code ended up passing `moments, overrides` into a strike.
 */
interface Bout {
  runtime: Record<Side, FighterRuntime>;
  events: FightEvent[];
  rng: RNG;
  tier: FightTier;
  inputs: PromptInputs;
  policy: PromptPolicy | undefined;
  /** 'standing', or the side holding top control. */
  position: 'standing' | Side;
  /** The next prompt's fight-wide, 0-based index. */
  promptIndex: number;
  // Per round:
  round: number;
  tape: RoundTape;
  plan: Record<Side, GamePlan>;
  mods: Record<Side, TacticModifiers>;
  tactic: Record<Side, TacticId>;
  /** Check-boundary and event prompts so far this round; hurt prompts excluded. */
  promptsThisRound: number;
}

function budgetLeft(bout: Bout): number {
  return promptBudget(bout.tier, bout.round) - bout.promptsThisRound;
}

// --- Submissions -------------------------------------------------------------

/** The submission finish roll's two sides (unchanged from the pre-prompt engine). */
function subAttack(bout: Bout, attacker: Side): number {
  const atk = bout.runtime[attacker];
  return atk.pillars.grappling * atk.cutPenalty;
}

function subDefense(bout: Bout, defender: Side): number {
  const def = bout.runtime[defender];
  return (
    (def.pillars.grappling - weaknessPenalty(def, WEAKNESS_SUBMISSION_DEFENSE)) * (def.stamina / MAX_HEALTH)
  );
}

/** Emits the attempt (and the finish, if it locked). */
function submissionAttempt(bout: Bout, attacker: Side, locked: boolean): FinishOutcome | null {
  const id = bout.runtime[attacker].fighter.id;
  bout.events.push({ t: 'submissionAttempt', by: id, escaped: !locked, round: bout.round });
  bumpTape(bout.tape, attacker, 'submissionThreats');
  if (!locked) return null;
  bout.events.push({ t: 'finish', who: id, method: 'SUB', round: bout.round });
  return { winner: attacker, method: 'SUB' };
}

function takeTop(bout: Bout, side: Side): void {
  bout.position = side;
  bout.events.push({ t: 'takedown', by: bout.runtime[side].fighter.id, success: true, round: bout.round });
  bout.events.push({ t: 'position', state: 'topControl', round: bout.round });
}

function standUp(bout: Bout): void {
  bout.position = 'standing';
  bout.events.push({ t: 'position', state: 'standing', round: bout.round });
}

// --- Prompts (Loop 9.7) ------------------------------------------------------

/**
 * Rule 5's immediate effect, applied after the prompt event and the windows.
 * Every row is written from side a's chair: `takedown` and `sub` are a's
 * attacks, `defendTakedown` and `defendSub` answer b's.
 */
function applyImmediate(bout: Bout, action: ActionDef, success: boolean): FinishOutcome | null {
  const a = PLAYER_SIDE;
  const b = otherSide(a);
  switch (action.immediate) {
    case 'takedown':
      if (success) takeTop(bout, a);
      else bout.events.push({ t: 'takedown', by: bout.runtime[a].fighter.id, success: false, round: bout.round });
      return null;
    case 'defendTakedown':
      if (!success) {
        takeTop(bout, b);
        return null;
      }
      bout.events.push({ t: 'takedown', by: bout.runtime[b].fighter.id, success: false, round: bout.round });
      return action.strikeOnSuccess ? applyStrike(bout, a, 'strike') : null;
    case 'escape':
      if (success) standUp(bout);
      return null;
    case 'sub':
      if (!success) return submissionAttempt(bout, a, false);
      return submissionAttempt(
        bout,
        a,
        rollFinish(subAttack(bout, a) + balance.promptSubBonus, subDefense(bout, b), balance.kFinish, bout.rng),
      );
    case 'defendSub':
      if (success) {
        submissionAttempt(bout, b, false);
        if (action.standOnSuccess) standUp(bout);
        return null;
      }
      return submissionAttempt(bout, b, rollFinish(subAttack(bout, b), subDefense(bout, a), balance.kFinish, bout.rng));
    case 'abandon':
    case undefined:
      return null;
  }
}

/**
 * One prompt, start to finish (rule 5): resolve the exchange with exactly one
 * draw, push the `prompt` event, open both sides' windows, then apply side a's
 * immediate effect. The event goes first so every consequence follows it in
 * the log — FightScreen pauses on it before any of them is revealed.
 */
function runPrompt(bout: Bout, situation: PromptSituation, budgeted: boolean): FinishOutcome | null {
  if (budgeted) bout.promptsThisRound++;
  const index = bout.promptIndex++;
  const a = bout.runtime.a;
  const b = bout.runtime.b;

  const exchange = resolveExchange(situation, index, bout.plan.a, bout.plan.b, a, b, bout.inputs, bout.policy, bout.rng);

  bout.events.push({
    t: 'prompt',
    round: bout.round,
    index,
    situation,
    action: exchange.actionA.id,
    opponentAction: exchange.actionB.id,
    outcome: exchange.success ? 'success' : 'fail',
    played: exchange.played,
    self: { stamina: a.stamina, hurt: a.rockedRound === bout.round, cut: a.cut },
  });

  a.window = openWindow(exchange.success ? exchange.actionA.onSuccess : exchange.actionA.onFail);
  b.window = openWindow(exchange.success ? exchange.actionB.onFail : exchange.actionB.onSuccess);

  return applyImmediate(bout, exchange.actionA, exchange.success);
}

/** Side a has the initiative at a standing check (rule 2). */
function initiativeIsA(bout: Bout, lastCheckWinner: 'a' | 'b' | 'even' | null): boolean {
  if (lastCheckWinner === 'a') return true;
  if (lastCheckWinner === 'b') return false;
  // A round's first check, or an even minute: a fresh draw decides.
  return bout.rng.next() < 0.5;
}

// --- Strikes -----------------------------------------------------------------

// Resolves a landed strike's damage, knockdown, and finish roll against the
// defender (§6.4). Returns a FinishOutcome if the fight ends here. The power
// multiplier folds in the attacker's active tactic (headhunt raises it — §6.7)
// and its prompt window's `power` (rule 6), keeping round.ts tactic-agnostic.
function applyStrike(bout: Bout, attacker: Side, kind: 'strike' | 'groundStrike'): FinishOutcome | null {
  const defender = otherSide(attacker);
  const atk = bout.runtime[attacker];
  const def = bout.runtime[defender];
  const round = bout.round;
  const powerMultiplier = bout.mods[attacker].powerMultiplier * (liveMods(atk.window).power ?? 1);

  bumpTape(bout.tape, attacker, 'strikesLanded');
  const power = atk.fighter.attributes.power * atk.cutPenalty * powerMultiplier;
  const damage = strikeDamage(power, balance.baseStrikeDamage);
  def.health = Math.max(0, def.health - damage);
  bout.events.push({ t: 'strike', by: atk.fighter.id, kind, landed: true, damage, round });

  // Loop 9.8: a heavy enough strike may open a cut. The draw is unconditional
  // on every qualifying strike — a cut already at the cap still draws — so the
  // stream's shape depends on damage alone, never on the cut state.
  if (damage >= balance.cutMinDamage && bout.rng.next() < balance.cutChance && def.cut < MAX_CUT_LEVEL) {
    def.cut++;
    bout.events.push({ t: 'cut', round, who: def.fighter.id, level: def.cut });
  }

  // `rocked` is a latch, and deliberately never cleared: it makes `knockdown`
  // fire on the downward CROSSING of knockdownHealthThreshold rather than on
  // being below it. Health is monotonically non-increasing within a bout — no
  // path adds health back — so the crossing happens at most once per fighter,
  // and the latch is what encodes that.
  //
  // Loop 7.2 considered clearing it at `roundEnd` (the recovery rule the loop
  // asks to be decided). It is wrong here: with health never recovering, a
  // fighter who ended round 1 at 40 would re-emit `knockdown` on the first
  // landed strike of round 2 and again in round 3, mechanically, every bout —
  // a level check wearing a crossing's name, inflating RoundTape.knockdowns
  // that §6.5's judges read. Recovery belongs to the *displayed* state, not the
  // event: see deriveHudState in ui/screens/FightScreen.tsx, where the "Hurt"
  // flag clears at the round break and the health meter carries the lasting
  // damage. §16.6's `rocked` beat reads this event, so it stays one beat per
  // fighter per bout — the moment they got hurt, not a per-round reminder.
  if (!def.rocked && def.health <= balance.knockdownHealthThreshold) {
    def.rocked = true;
    def.rockedRound = round;
    bumpTape(bout.tape, attacker, 'knockdowns');
    bout.events.push({ t: 'knockdown', who: def.fighter.id, round });
    // Rule 4 (spec M9-G): the hurt call always happens and spends no budget.
    // Hurt actions carry no immediate effect, so this can never end the fight.
    runPrompt(bout, defender === PLAYER_SIDE ? 'hurtYou' : 'hurtThem', false);
  }

  if (def.health <= 0) {
    bout.events.push({ t: 'finish', who: atk.fighter.id, method: 'TKO', round });
    return { winner: attacker, method: 'TKO' };
  }

  // "Per landed significant strike" (§6.4) — not every landed strike is a
  // fight-threatening power shot; most just add to the tally judges see.
  // Only significant strikes roll for the finish.
  if (bout.rng.next() < balance.significantStrikeChance) {
    const defChin = effectiveChin(def.fighter.attributes.chin, def.health, MAX_HEALTH, def.stamina, def.cutPenalty);
    if (rollFinish(power, defChin, balance.kFinish, bout.rng)) {
      const method: FightMethod = def.health <= balance.tkoHealthThreshold ? 'TKO' : 'KO';
      bout.events.push({ t: 'finish', who: atk.fighter.id, method, round });
      return { winner: attacker, method };
    }
  }
  return null;
}

/** Loop 9.8: what a cut costs its fighter's striking defence. */
function cutDefence(runtime: FighterRuntime): number {
  return balance.cutDefencePenalty * runtime.cut;
}

// --- One tick ----------------------------------------------------------------

function drainStamina(bout: Bout, side: Side): void {
  const runtime = bout.runtime[side];
  const cardio = runtime.fighter.attributes.cardio * runtime.cutPenalty;
  // Rule 6: a window's drain adds to the tactic's, and the total per-tick drain
  // never goes below zero — clinching up slows the bleed, it never refills.
  const extra = Math.max(
    bout.mods[side].staminaDrainBonus + (liveMods(runtime.window).drain ?? 0),
    -staminaDrainPerTick(cardio, balance),
  );
  runtime.stamina = tickStamina(runtime.stamina, cardio, balance, extra);
}

function standingTick(bout: Bout): FinishOutcome | null {
  const { runtime } = bout;

  for (const side of ['a', 'b'] as Side[]) {
    const live = liveMods(runtime[side].window);
    const chance =
      live.takedownChance ??
      (bout.tactic[side] === 'shootTakedowns'
        ? balance.takedownAttemptChanceAggressive
        : balance.takedownAttemptChance);
    if (bout.rng.next() >= chance) continue;

    // Rule 3: with budget left the attempt becomes a prompt, and the exchange
    // replaces the takedown roll.
    if (budgetLeft(bout) > 0) {
      const finished = runPrompt(bout, side === PLAYER_SIDE ? 'takedownYours' : 'takedownTheirs', true);
      if (finished) return finished;
    } else {
      const opp = otherSide(side);
      const success = resolvePositionChange(
        runtime[side].pillars.grappling,
        runtime[side].stamina,
        runtime[opp].pillars.grappling - weaknessPenalty(runtime[opp], WEAKNESS_TAKEDOWN_DEFENSE),
        runtime[opp].stamina,
        balance.k,
        bout.rng,
      );
      if (success) takeTop(bout, side);
      else bout.events.push({ t: 'takedown', by: runtime[side].fighter.id, success: false, round: bout.round });
    }
    break; // one takedown attempt per tick
  }

  if (bout.position !== 'standing') return null;

  for (const side of ['a', 'b'] as Side[]) {
    const opp = otherSide(side);
    const landed = resolveStrike(
      runtime[side].pillars.striking + bout.mods[side].ownStrikingDelta + (liveMods(runtime[side].window).ownStriking ?? 0),
      runtime[side].stamina,
      runtime[opp].pillars.striking +
        bout.mods[opp].opponentStrikingDelta -
        weaknessPenalty(runtime[opp], WEAKNESS_STRIKING_DEFENSE) +
        (liveMods(runtime[opp].window).ownDefence ?? 0) -
        cutDefence(runtime[opp]),
      runtime[opp].stamina,
      balance.k,
      bout.rng,
    );
    if (landed) {
      const finished = applyStrike(bout, side, 'strike');
      if (finished) return finished;
    }
  }
  return null;
}

function groundTick(bout: Bout, dominant: Side): FinishOutcome | null {
  const { runtime } = bout;
  const defender = otherSide(dominant);
  bumpTape(bout.tape, dominant, 'controlTime');

  // Rule 6: the bottom man's `escape` against the top man's `control`.
  const escaped = resolvePositionChange(
    runtime[defender].pillars.grappling + (liveMods(runtime[defender].window).escape ?? 0),
    runtime[defender].stamina,
    runtime[dominant].pillars.grappling + (liveMods(runtime[dominant].window).control ?? 0),
    runtime[dominant].stamina,
    balance.k,
    bout.rng,
  );

  if (escaped) {
    standUp(bout);
    return null;
  }

  if (bout.rng.next() < balance.submissionAttemptChance) {
    // Rule 3: with budget left the attempt becomes a prompt.
    if (budgetLeft(bout) > 0) return runPrompt(bout, dominant === PLAYER_SIDE ? 'subYours' : 'subTheirs', true);
    return submissionAttempt(
      bout,
      dominant,
      rollFinish(subAttack(bout, dominant), subDefense(bout, defender), balance.kFinish, bout.rng),
    );
  }

  // striking-defense applies here too: §16.5 names `resolveStrike`, the
  // roll, not one of its two call sites, and a hole in your striking
  // defense does not close because you are on your back. It sits inside
  // the parens so groundDefenseMultiplier scales it along with the rest
  // of the defender's striking — the penalty is diluted on the ground in
  // exactly the proportion the defense itself is. A window's `ownDefence`
  // sits inside for the same reason, as the tactic's defence delta does.
  const landed = resolveStrike(
    runtime[dominant].pillars.striking +
      bout.mods[dominant].ownStrikingDelta +
      (liveMods(runtime[dominant].window).groundStriking ?? 0),
    runtime[dominant].stamina,
    (runtime[defender].pillars.striking +
      bout.mods[defender].opponentStrikingDelta -
      weaknessPenalty(runtime[defender], WEAKNESS_STRIKING_DEFENSE) +
      (liveMods(runtime[defender].window).ownDefence ?? 0) -
      cutDefence(runtime[defender])) *
      balance.groundDefenseMultiplier,
    runtime[defender].stamina,
    balance.k,
    bout.rng,
  );
  return landed ? applyStrike(bout, dominant, 'groundStrike') : null;
}

// --- The bout ----------------------------------------------------------------

function newRuntime(fighter: Fighter, tactics: Tactics): FighterRuntime {
  return {
    fighter,
    pillars: computePillars(fighter.attributes),
    cutPenalty: resolveCutPenalty(tactics[fighter.id]?.cutQuality ?? 'clean', balance),
    stamina: MAX_HEALTH,
    health: MAX_HEALTH,
    rocked: false,
    rockedRound: null,
    window: null,
    cut: 0,
  };
}

// Every option is optional: omitted (the lab, any headless sim) means each side
// fights its archetype's default plan and every prompt auto-resolves to that
// plan's default action at performance 0 — the fight is fully playable and
// identical with zero player input (spec M9-C).
export function simulateFight(
  a: Fighter,
  b: Fighter,
  tactics: Tactics,
  rng: RNG,
  options: FightOptions = {},
): FightResult {
  const tier = options.tier ?? 'main';
  const rounds = roundsFor(tier);
  const checksPerRound = Math.ceil(balance.ticksPerRound / balance.ticksPerCheck);

  const bout: Bout = {
    runtime: { a: newRuntime(a, tactics), b: newRuntime(b, tactics) },
    events: [],
    rng,
    tier,
    inputs: options.prompts ?? {},
    policy: options.policy,
    position: 'standing',
    promptIndex: 0,
    round: 1,
    tape: emptyTape(1),
    plan: { a: planById(planIdAt(options.plans?.[a.id], 1, a.archetype)), b: planById(planIdAt(options.plans?.[b.id], 1, b.archetype)) },
    mods: { a: tacticModifiersFor('balanced'), b: tacticModifiersFor('balanced') },
    tactic: { a: 'balanced', b: 'balanced' },
    promptsThisRound: 0,
  };
  const { runtime, events } = bout;
  const tapes: RoundTape[] = [];

  let outcome: FinishOutcome | null = null;
  let endRound = rounds;

  roundLoop: for (let round = 1; round <= rounds; round++) {
    const tape = emptyTape(round);
    endRound = round;
    bout.round = round;
    bout.tape = tape;
    bout.promptsThisRound = 0;

    // Rule 1: plans, and the gamePlan event for side a in round 1 and on change.
    const previousPlanA = bout.plan.a.id;
    for (const side of ['a', 'b'] as Side[]) {
      const fighter = runtime[side].fighter;
      bout.plan[side] = planById(planIdAt(options.plans?.[fighter.id], round, fighter.archetype));
    }
    if (round === 1 || bout.plan.a.id !== previousPlanA) {
      events.push({ t: 'gamePlan', round, who: a.id, planId: bout.plan.a.id });
    }

    // Loop 9.8: the corner's cut work, before the instructions. Side a works
    // the cut when the player recorded so, or, with nothing recorded, by the
    // automatic rule side b always follows. Work on an uncut fighter is a
    // no-op: no event, and the instructions stand.
    const workedCut: Record<Side, boolean> = { a: false, b: false };
    if (round > 1) {
      for (const side of ['a', 'b'] as Side[]) {
        const fighterRuntime = runtime[side];
        const recorded = side === PLAYER_SIDE ? options.cutWork?.[round] : undefined;
        const works = recorded ?? fighterRuntime.cut >= balance.cutWorkAutoLevel;
        if (!works || fighterRuntime.cut === 0) continue;
        fighterRuntime.cut--;
        workedCut[side] = true;
        events.push({ t: 'cutWork', round, who: fighterRuntime.fighter.id, level: fighterRuntime.cut });
      }

      for (const side of ['a', 'b'] as Side[]) {
        // A corner working side a's cut has no time for instructions: its call
        // for the round is forgone, so it is not announced either.
        if (side === PLAYER_SIDE && workedCut[side]) continue;
        const plan = tactics[runtime[side].fighter.id];
        if (plan?.rounds[round] !== undefined) {
          events.push({ t: 'cornerCall', round, tacticId: plan.rounds[round] });
        }
      }
    }

    // Tactics are fixed for the whole round, so resolve them once here rather
    // than per tick. Side a's corner working the cut keeps the previous round's
    // tactic (still in bout.tactic.a here) and ignores any recorded call.
    for (const side of ['a', 'b'] as Side[]) {
      if (side === PLAYER_SIDE && workedCut[side]) continue;
      bout.tactic[side] = effectiveTactic(tactics, runtime[side].fighter.id, round, bout.plan[side]);
    }
    for (const side of ['a', 'b'] as Side[]) bout.mods[side] = tacticModifiersFor(bout.tactic[side]);

    // Snapshot of the tape at the start of the current check window (§6.6a) —
    // checkEnd reports the DELTA since this snapshot, not the round's
    // running total. Pure bookkeeping: never read by any roll function.
    let checkSnapshot = { ...tape };
    let checkIndex = 0;
    let checksDone = 0;
    let lastCheckWinner: 'a' | 'b' | 'even' | null = null;

    for (let tick = 0; tick < balance.ticksPerRound; tick++) {
      // Rule 2: a check boundary. The trigger draw is unconditional, so which
      // checks fire is fixed by the state before them and no answer can move a
      // later prompt's tick.
      if (tick % balance.ticksPerCheck === 0) {
        const draw = rng.next();
        const checksLeft = checksPerRound - checksDone;
        checksDone++;
        if (promptFires(draw, budgetLeft(bout), checksLeft)) {
          const situation: PromptSituation =
            bout.position === 'standing'
              ? initiativeIsA(bout, lastCheckWinner)
                ? 'feetOffence'
                : 'feetDefence'
              : bout.position === PLAYER_SIDE
                ? 'groundTop'
                : 'groundBottom';
          const finished = runPrompt(bout, situation, true);
          if (finished) {
            outcome = finished;
            tapes.push(tape);
            break roundLoop;
          }
        }
      }

      drainStamina(bout, 'a');
      drainStamina(bout, 'b');

      const finished = bout.position === 'standing' ? standingTick(bout) : groundTick(bout, bout.position);
      if (finished) {
        outcome = finished;
        tapes.push(tape);
        break roundLoop;
      }

      // Per-minute check report (§6.6a) — a pure read of the tape's delta
      // since the last check, appended after this tick's own event pushes so
      // it can never shift what the next tick's rollLogistic calls consume.
      // Skipped (not emitted partial) if the round ends before a full
      // ticksPerCheck window completes — the break roundLoop sites above
      // return before reaching here, matching roundEnd's own skip-on-early-
      // finish behavior.
      if ((tick + 1) % balance.ticksPerCheck === 0) {
        checkIndex++;
        const strikesA = tape.strikesLandedA - checkSnapshot.strikesLandedA;
        const strikesB = tape.strikesLandedB - checkSnapshot.strikesLandedB;
        const controlA = tape.controlTimeA - checkSnapshot.controlTimeA;
        const controlB = tape.controlTimeB - checkSnapshot.controlTimeB;
        const marginA = strikesA + controlA;
        const marginB = strikesB + controlB;
        const winner: 'a' | 'b' | 'even' = marginA === marginB ? 'even' : marginA > marginB ? 'a' : 'b';

        events.push({ t: 'checkEnd', round, check: checkIndex, strikesA, strikesB, controlA, controlB, winner });
        checkSnapshot = { ...tape };
        lastCheckWinner = winner;
      }

      tickWindow(runtime.a.window);
      tickWindow(runtime.b.window);
    }

    events.push({
      t: 'roundEnd',
      round,
      scoreA: tape.strikesLandedA,
      scoreB: tape.strikesLandedB,
      staminaA: runtime.a.stamina,
      staminaB: runtime.b.stamina,
    });
    tapes.push(tape);
  }

  const scorecards: Scorecard[] = judges.map((judge) => scoreFight(tapes, judge, balance, rng));

  let winnerId: string | null;
  let method: FightMethod;

  if (outcome) {
    winnerId = runtime[outcome.winner].fighter.id;
    method = outcome.method;
  } else {
    const decision = decideFight(scorecards);
    winnerId = decision.winner ? runtime[decision.winner].fighter.id : null;
    method = decision.method;
  }

  const scorecardTotals = scorecards.map((sc) => {
    const total = scorecardTotal(sc);
    return { judgeId: sc.judgeId, a: total.a, b: total.b };
  });

  const knockdownsA = tapes.reduce((sum, tape) => sum + tape.knockdownsA, 0);
  const knockdownsB = tapes.reduce((sum, tape) => sum + tape.knockdownsB, 0);

  return {
    seed: '',
    winnerId,
    method,
    endRound,
    scorecards,
    events,
    summary: {
      seed: '',
      fighterAId: a.id,
      fighterBId: b.id,
      winnerId,
      method,
      endRound,
      scorecardTotals,
      knockdownsA,
      knockdownsB,
      // §16.5's ledger fields. Empty here for the same reason `seed` is: the
      // engine has fighter A and fighter B, not a player and an opponent, and
      // it has never heard of narration. career/bout.ts stamps all four.
      opponentName: '',
      opponentFaceCode: '',
      opponentNickname: null,
      headline: '',
    },
  };
}
