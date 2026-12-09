// Loop 9.7 — prompts in the engine (spec M9-C, M9-D, M9-G).
//
// The engine emits decision prompts at check boundaries, at takedown and
// submission attempts, and whenever a fighter is hurt. Side a's answers arrive
// as recorded inputs and the whole fight re-simulates, so the load-bearing
// property is prefix stability: an input at prompt k never changes any event
// before prompt k's own event.

import { describe, expect, it } from 'vitest';
import { simulateFight } from '../src/engine/fight';
import { actionById, defaultPlanFor } from '../src/engine/prompts';
import { mulberry32 } from '../src/engine/rng';
import { promptBudget } from '../src/engine/tier';
import type {
  Fighter,
  FightEvent,
  FightOptions,
  FightResult,
  FightTier,
  PromptInputs,
  PromptSituation,
  TacticId,
  Tactics,
} from '../src/engine/types';
import { actions, archetypes } from '../src/content';

type PromptEvent = Extract<FightEvent, { t: 'prompt' }>;

function fighterFromArchetype(id: string, archetypeId: string): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`missing archetype fixture: ${archetypeId}`);
  return {
    id, name: id, nickname: null, nationality: 'testland', face: '000000000',
    weightClass: 'lightweight', stance: 'orthodox',
    attributes: { ...archetype.attributes },
    archetype: archetype.id, weakness: null,
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [], condition: { health: 100, injuries: [] },
  };
}

const TACTIC_IDS: TacticId[] = ['pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced'];
const TIERS: FightTier[] = ['prelim', 'main', 'title'];
const HURT: PromptSituation[] = ['hurtYou', 'hurtThem'];

interface Setup {
  a: Fighter;
  b: Fighter;
  tactics: Tactics;
  seed: number;
  tier: FightTier;
}

/** A varied, deterministic bout: every archetype pairing, every tier, some corner calls. */
function setup(n: number): Setup {
  const ids = archetypes.map((entry) => entry.id);
  const a = fighterFromArchetype('a', ids[n % ids.length]);
  const b = fighterFromArchetype('b', ids[(n * 7 + 3) % ids.length]);
  const rounds: Record<number, TacticId> = {};
  if (n % 3 === 0) for (let round = 2; round <= 5; round++) rounds[round] = TACTIC_IDS[(n + round) % TACTIC_IDS.length];
  const tactics: Tactics = { a: { cutQuality: 'clean', rounds } };
  return { a, b, tactics, seed: 9000 + n, tier: TIERS[n % TIERS.length] };
}

function run(s: Setup, options: FightOptions = {}): FightResult {
  return simulateFight(s.a, s.b, s.tactics, mulberry32(s.seed), { tier: s.tier, ...options });
}

function promptsOf(result: FightResult): { event: PromptEvent; at: number }[] {
  return result.events
    .map((event, at) => ({ event, at }))
    .filter((entry): entry is { event: PromptEvent; at: number } => entry.event.t === 'prompt');
}

/** An action of the same situation other than `current`. */
function anotherAction(situation: PromptSituation, current: string): string {
  const other = actions.find((action) => action.situation === situation && action.id !== current);
  if (!other) throw new Error(`no alternative action for ${situation}`);
  return other.id;
}

const SAMPLE = Array.from({ length: 60 }, (_, n) => setup(n));
const AUTO = SAMPLE.map((s) => run(s));

/** Non-hurt prompts of `round` strictly before event index `before`. */
function budgetUsed(events: FightEvent[], round: number, before: number): number {
  let used = 0;
  for (let i = 0; i < before; i++) {
    const event = events[i];
    if (event.t === 'prompt' && event.round === round && !HURT.includes(event.situation)) used++;
  }
  return used;
}

/** True when the event at `i` is the immediate consequence of the prompt just before it. */
function promptedAttempt(events: FightEvent[], i: number): boolean {
  const before = events[i - 1];
  if (before?.t !== 'prompt') return false;
  if (['takedownYours', 'takedownTheirs', 'subYours', 'subTheirs'].includes(before.situation)) return true;
  return actionById(before.action).immediate === 'takedown' || actionById(before.action).immediate === 'sub';
}

describe('prompts in the engine (Loop 9.7)', () => {
  it('the sample actually contains prompts of every kind of source', () => {
    const situations = new Set(AUTO.flatMap((result) => promptsOf(result).map(({ event }) => event.situation)));
    for (const situation of ['feetOffence', 'feetDefence', 'groundTop', 'groundBottom', 'takedownYours', 'takedownTheirs', 'hurtYou', 'hurtThem']) {
      expect(situations.has(situation as PromptSituation), situation).toBe(true);
    }
  });

  it('same seed and inputs give identical events, twice', () => {
    for (const [n, s] of SAMPLE.slice(0, 20).entries()) {
      const inputs: PromptInputs = {};
      for (const { event } of promptsOf(AUTO[n])) {
        inputs[event.index] = { action: anotherAction(event.situation, event.action), performance: n % 2 ? 0.7 : -0.4 };
      }
      expect(run(s, { prompts: inputs })).toEqual(run(s, { prompts: inputs }));
      expect(run(s)).toEqual(AUTO[n]);
    }
  });

  it('an input never changes anything before its prompt', () => {
    let compared = 0;
    let diverged = 0;
    for (const [n, s] of SAMPLE.slice(0, 30).entries()) {
      const autoEvents = AUTO[n].events;
      for (const { event, at } of promptsOf(AUTO[n])) {
        const action = anotherAction(event.situation, event.action);
        const played = run(s, { prompts: { [event.index]: { action, performance: 1 } } });
        expect(played.events.slice(0, at)).toEqual(autoEvents.slice(0, at));
        const own = played.events[at];
        expect(own.t).toBe('prompt');
        if (own.t === 'prompt') {
          expect(own.index).toBe(event.index);
          expect(own.situation).toBe(event.situation);
          expect(own.action).toBe(action);
          expect(own.played).toBe(true);
        }
        if (JSON.stringify(played.events) !== JSON.stringify(autoEvents)) diverged++;
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(100);
    // An input is load-bearing: a different action changes the fight afterwards.
    expect(diverged).toBeGreaterThan(compared / 2);
  });

  it('auto equals the default action at performance 0, except played', () => {
    for (const [n, s] of SAMPLE.entries()) {
      const inputs: PromptInputs = {};
      for (const { event } of promptsOf(AUTO[n])) inputs[event.index] = { action: event.action, performance: 0 };
      const recorded = run(s, { prompts: inputs });
      const unplayed = recorded.events.map((event) => (event.t === 'prompt' ? { ...event, played: false } : event));
      expect(unplayed).toEqual(AUTO[n].events);
      expect(promptsOf(recorded).every(({ event }) => event.played)).toBe(true);
      expect(promptsOf(AUTO[n]).every(({ event }) => !event.played)).toBe(true);
    }
  });

  it('check-boundary and event prompts per round never exceed promptBudget(tier, round)', () => {
    for (const [n, s] of SAMPLE.entries()) {
      const counts = new Map<number, number>();
      for (const { event } of promptsOf(AUTO[n])) {
        if (HURT.includes(event.situation)) continue;
        counts.set(event.round, (counts.get(event.round) ?? 0) + 1);
      }
      for (const [round, count] of counts) expect(count).toBeLessThanOrEqual(promptBudget(s.tier, round));
      // A round that reaches its final check spends its whole budget.
      for (const event of AUTO[n].events) {
        if (event.t !== 'roundEnd') continue;
        expect(counts.get(event.round) ?? 0).toBe(promptBudget(s.tier, event.round));
      }
    }
  });

  it('prompt indexes are 0-based, fight-wide and contiguous', () => {
    for (const result of AUTO) {
      expect(promptsOf(result).map(({ event }) => event.index)).toEqual(promptsOf(result).map((_, i) => i));
    }
  });

  it('a hurt prompt follows every knockdown, even with the round budget spent', () => {
    let spent = 0;
    let knockdowns = 0;
    for (const [n, s] of SAMPLE.entries()) {
      const events = AUTO[n].events;
      for (const [i, event] of events.entries()) {
        if (event.t !== 'knockdown') continue;
        knockdowns++;
        const next = events[i + 1];
        expect(next?.t).toBe('prompt');
        if (next?.t === 'prompt') expect(next.situation).toBe(event.who === s.a.id ? 'hurtYou' : 'hurtThem');
        if (budgetUsed(events, event.round, i) >= promptBudget(s.tier, event.round)) spent++;
      }
    }
    expect(knockdowns).toBeGreaterThan(10);
    expect(spent, 'no knockdown landed after the round budget was spent').toBeGreaterThan(0);
  });

  it('no prompt after a finish', () => {
    for (const result of AUTO) {
      const finish = result.events.findIndex((event) => event.t === 'finish');
      if (finish < 0) continue;
      expect(finish).toBe(result.events.length - 1);
      expect(result.events.slice(finish + 1).some((event) => event.t === 'prompt')).toBe(false);
    }
  });

  it('an abandon action emits no takedown or submission event', () => {
    let checked = 0;
    for (const [n, s] of SAMPLE.entries()) {
      for (const { event, at } of promptsOf(AUTO[n])) {
        if (event.situation !== 'takedownYours' && event.situation !== 'subYours') continue;
        const abandon = event.situation === 'takedownYours' ? 'abort' : 'release';
        expect(actionById(abandon).immediate).toBe('abandon');
        // Only where budget is left after this prompt: any later attempt by a in
        // the round is then a prompt of its own, so an attempt event by a right
        // after the abandon could only be the abandon's.
        if (budgetUsed(AUTO[n].events, event.round, at) + 1 >= promptBudget(s.tier, event.round)) continue;
        const played = run(s, { prompts: { [event.index]: { action: abandon, performance: 0 } } });
        const next = played.events[at + 1];
        const attemptByA = (next?.t === 'takedown' || next?.t === 'submissionAttempt') && next.by === s.a.id;
        expect(attemptByA, `bout ${n} prompt ${event.index}`).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a prompt event comes before its consequence events', () => {
    let drives = 0;
    let sprawls = 0;
    for (const [n, s] of SAMPLE.entries()) {
      const events = AUTO[n].events;
      for (const { event, at } of promptsOf(AUTO[n])) {
        if (event.action === 'drive' && event.outcome === 'success') {
          expect(events[at + 1]).toMatchObject({ t: 'takedown', by: s.a.id, success: true });
          expect(events[at + 2]).toMatchObject({ t: 'position', state: 'topControl' });
          drives++;
        }
        if (event.situation === 'takedownTheirs') {
          expect(events[at + 1]).toMatchObject({ t: 'takedown', by: s.b.id, success: event.outcome === 'fail' });
          sprawls++;
        }
      }
    }
    expect(drives).toBeGreaterThan(0);
    expect(sprawls).toBeGreaterThan(0);
  });

  it('a takedown or sub attempt with no budget left emits no prompt', () => {
    let unprompted = 0;
    for (const [n, s] of SAMPLE.entries()) {
      const events = AUTO[n].events;
      for (const [i, event] of events.entries()) {
        if (event.t !== 'takedown' && event.t !== 'submissionAttempt') continue;
        if (promptedAttempt(events, i)) continue;
        expect(budgetUsed(events, event.round, i), `bout ${n} event ${i}`).toBe(promptBudget(s.tier, event.round));
        unprompted++;
      }
    }
    expect(unprompted).toBeGreaterThan(0);
  });

  it('played is true only for a recorded input, and self records side a', () => {
    const s = SAMPLE[4];
    const auto = promptsOf(AUTO[4]);
    expect(auto.length).toBeGreaterThan(1);
    const first = auto[0].event;
    const played = run(s, { prompts: { [first.index]: { action: first.action, performance: 5 } } });
    const prompts = promptsOf(played);
    expect(prompts[0].event.played).toBe(true);
    expect(prompts.slice(1).every(({ event }) => !event.played)).toBe(true);
    // Performance is clamped: 5 plays exactly like 1.
    const clamped = run(s, { prompts: { [first.index]: { action: first.action, performance: 1 } } });
    expect(played).toEqual(clamped);

    for (const result of AUTO) {
      for (const { event } of promptsOf(result)) {
        // Loop 9.9: stock fighters can be cut now; tests/cuts.spec.ts checks
        // the level against the replayed log. Here: always a valid level.
        expect(event.self.cut).toBeGreaterThanOrEqual(0);
        expect(event.self.cut).toBeLessThanOrEqual(3);
        expect(event.self.stamina).toBeGreaterThanOrEqual(0);
        expect(event.self.stamina).toBeLessThanOrEqual(100);
        if (event.situation === 'hurtYou') expect(event.self.hurt).toBe(true);
      }
    }
  });

  it('a policy answers unrecorded prompts without marking them played', () => {
    const s = SAMPLE[7];
    const seen: PromptSituation[] = [];
    const result = run(s, {
      policy: (situation, defaultAction) => {
        seen.push(situation);
        return { action: anotherAction(situation, defaultAction), performance: 1 };
      },
    });
    const prompts = promptsOf(result);
    expect(seen).toEqual(prompts.map(({ event }) => event.situation));
    expect(prompts.every(({ event }) => !event.played)).toBe(true);
    // A recorded input wins over the policy.
    const first = prompts[0].event;
    const recorded = run(s, {
      prompts: { [first.index]: { action: first.action, performance: 0 } },
      policy: () => ({ action: 'nonsense', performance: 1 }),
    });
    expect(promptsOf(recorded)[0].event.played).toBe(true);
  });

  it('every prompt names an action of its situation, and the opponent the mirrored one', () => {
    const mirror: Record<PromptSituation, PromptSituation> = {
      feetOffence: 'feetDefence', feetDefence: 'feetOffence',
      takedownYours: 'takedownTheirs', takedownTheirs: 'takedownYours',
      groundTop: 'groundBottom', groundBottom: 'groundTop',
      subYours: 'subTheirs', subTheirs: 'subYours',
      hurtYou: 'hurtThem', hurtThem: 'hurtYou',
    };
    for (const result of AUTO) {
      for (const { event } of promptsOf(result)) {
        expect(actionById(event.action).situation).toBe(event.situation);
        expect(actionById(event.opponentAction).situation).toBe(mirror[event.situation]);
      }
    }
  });
});

describe('game plans (Loop 9.7, rule 1)', () => {
  it('defaultPlanFor reads plans.json fitsArchetypes', () => {
    expect(defaultPlanFor('wrestler')).toBe('groundEarly');
    expect(defaultPlanFor('striker')).toBe('pressure');
    expect(defaultPlanFor('allrounder')).toBe('distance');
  });

  it('emits gamePlan for side a in round 1 and whenever its plan changes', () => {
    const s = SAMPLE[1];
    const result = run(s, { plans: { a: { 1: 'counter', 2: 'counter', 3: 'pressure' } } });
    const plans = result.events.filter((event) => event.t === 'gamePlan');
    expect(result.events[0]).toMatchObject({ t: 'gamePlan', round: 1, who: 'a', planId: 'counter' });
    const rounds = result.endRound;
    expect(plans).toHaveLength(rounds >= 3 ? 2 : 1);
    if (rounds >= 3) expect(plans[1]).toMatchObject({ round: 3, who: 'a', planId: 'pressure' });
  });

  it('the plan sets the auto action of every prompt', () => {
    const s = SAMPLE[2];
    const result = run(s, { plans: { a: { 1: 'counter' }, b: { 1: 'groundEarly' } } });
    for (const { event } of promptsOf(result)) {
      const plan = { feetOffence: 'counter', feetDefence: 'slip', takedownTheirs: 'sprawl', takedownYours: 'abort',
        groundTop: 'stayHeavy', groundBottom: 'tieUp', subTheirs: 'defend', subYours: 'tighten', hurtYou: 'shell', hurtThem: 'patient' };
      expect(event.action).toBe(plan[event.situation]);
    }
  });
});

describe('a prompt records the hurt state the HUD shows (review of Loop 9)', () => {
  it('self.hurt means knocked down in the same round, not ever knocked down', () => {
    let hurtSeen = 0;
    let recoveredSeen = 0;
    for (const result of AUTO) {
      const downRounds: number[] = [];
      for (const event of result.events) {
        if (event.t === 'knockdown' && event.who === 'a') downRounds.push(event.round);
        if (event.t !== 'prompt') continue;
        const expected = downRounds.includes(event.round);
        expect(event.self.hurt).toBe(expected);
        if (expected) hurtSeen++;
        else if (downRounds.length > 0) recoveredSeen++;
      }
    }
    // Both branches must be exercised, or the assertion above proves nothing.
    expect(hurtSeen).toBeGreaterThan(0);
    expect(recoveredSeen).toBeGreaterThan(0);
  });
});
