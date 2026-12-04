// Loop 7.10 — the reachability manifest, checked in both directions
// (DESIGN.md §16.1, §16.6).
//
// §16.6: "The manifest is checked in both directions by a companion test that
// runs seeded bouts with corner tactics supplied and asserts the observed
// variant set EQUALS the manifest. Make `position: 'clinch'` reachable and the
// test fails until lines exist for it; break `knockdown` and the test fails
// too. A naive enum walk can only catch one of those."
//
// That equality is the whole point. A subset assertion in either direction is
// half a test: `observed ⊆ manifest` misses a variant that stopped firing (the
// exact failure §16.1 recorded for `knockdown` and `finish:TKO` before Loop
// 7.2's damage re-tune), and `manifest ⊆ observed` misses a newly reachable
// variant that no pool has lines for.

import { describe, expect, it } from 'vitest';
import { simulateFight } from '../src/engine/fight';
import { mulberry32 } from '../src/engine/rng';
import type { Fighter, FightEvent, FightResult, PromptInputs, TacticId, Tactics } from '../src/engine/types';
import { actions, archetypes } from '../src/content';
import {
  REACHABLE_EVENT_VARIANTS,
  UNREACHABLE_BY_CONSTRUCTION,
  eventVariant,
} from '../src/narration/manifest';

/**
 * §16.6 specifies 500 bouts. This runs 3,000, and the reason is measured rather
 * than cautious: the rarest variants are prompts on a submission attempt
 * (`prompt:subYours:*` and `prompt:subTheirs:*`), which need the per-tick
 * submission roll to land while the round still has prompt budget, and then the
 * right half of the sample (auto or played). At 500 bouts the sample does not
 * contain them all, and the manifest would have to omit a variant that IS
 * reachable to make the test pass.
 *
 * The run is fully deterministic — fixed seeds, fixed pairings — so this is a
 * fixed set, not a flaky one.
 */
const BOUTS = 3000;

const TACTIC_IDS: TacticId[] = ['pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced'];

function fighterFromArchetype(id: string, archetypeId: string): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`missing archetype fixture: ${archetypeId}`);
  return {
    id,
    name: id,
    nickname: null,
    nationality: 'testland',
    face: '000000000000',
    weightClass: 'lightweight',
    stance: 'orthodox',
    attributes: { ...archetype.attributes },
    archetype: archetype.id,
    weakness: null,
    record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
    traits: [],
    condition: { health: 100, injuries: [] },
  };
}

/**
 * Play every prompt of a bout, the way FightScreen will: answer the first
 * unanswered prompt, re-simulate, repeat. Prefix stability is what makes this
 * terminate — an answer never moves an earlier prompt. The action rotates
 * through the situation's catalogue so every action (abandons included) is
 * played somewhere in the sample, and the performance alternates between a
 * hard-won and a hard-lost exchange.
 */
function playEveryPrompt(simulate: (inputs: PromptInputs) => FightResult, parity: number): FightResult {
  const inputs: PromptInputs = {};
  for (;;) {
    const result = simulate(inputs);
    const next = result.events.find((event) => event.t === 'prompt' && inputs[event.index] === undefined);
    if (next?.t !== 'prompt') return result;
    const options = actions.filter((action) => action.situation === next.situation);
    inputs[next.index] = {
      action: options[(next.index + parity) % options.length].id,
      // Decorrelated from the action's rotation, or each action would only ever
      // be played well or only ever badly.
      performance: (next.index + Math.floor(parity / 2)) % 2 === 0 ? 0.95 : -0.95,
    };
  }
}

/** The observed variant set, and the events behind it. */
function observeVariants(): { observed: Set<string>; events: number } {
  const archetypeIds = archetypes.map((entry) => entry.id);
  const observed = new Set<string>();
  let events = 0;

  for (let n = 0; n < BOUTS; n++) {
    const a = fighterFromArchetype('a', archetypeIds[n % archetypeIds.length]);
    const b = fighterFromArchetype('b', archetypeIds[(n * 7 + 3) % archetypeIds.length]);
    // Loop 9.8: a quarter of the sample are hard hitters — a developed career
    // fighter. Since Loop 9.9 stock fighters can be cut too, but well under
    // once a bout, so the hard hitters keep `cut` and `cutWork` well observed.
    if (n % 4 === 3) {
      a.attributes.power = 95;
      b.attributes.power = 95;
    }

    // Corner tactics supplied, as §16.6 requires — `cornerCall` is emitted only
    // in rounds > 1 and only when a plan entry exists, so a no-tactics sample
    // would report it unreachable.
    const rounds: Record<number, TacticId> = {};
    for (let round = 1; round <= 5; round++) rounds[round] = TACTIC_IDS[(n + round) % TACTIC_IDS.length];
    const tactics: Tactics = {
      a: { cutQuality: 'clean', rounds },
      b: { cutQuality: 'clean', rounds },
    };

    // Half the sample resolves every prompt automatically and half plays them
    // all, so both the ':auto' and ':played' halves of the prompt variants are
    // covered.
    // The played half also has its corner work every cut it can.
    const cutWork = n % 2 === 0 ? undefined : { 2: true, 3: true, 4: true, 5: true };
    const simulate = (inputs: PromptInputs) =>
      simulateFight(a, b, tactics, mulberry32(n), { tier: n % 5 === 0 ? 'title' : 'main', prompts: inputs, cutWork });
    const result = n % 2 === 0 ? simulate({}) : playEveryPrompt(simulate, n);
    for (const event of result.events) {
      observed.add(eventVariant(event));
      events++;
    }
  }

  return { observed, events };
}

// Measured once — 3,000 bouts is cheap but not free, and every assertion below
// reads the same sample.
const { observed, events } = observeVariants();

describe('the reachability manifest (§16.1, §16.6)', () => {
  it('observes a real sample', () => {
    // Guards against the sample silently collapsing to nothing and every
    // set-equality assertion below passing vacuously.
    expect(events).toBeGreaterThan(100_000);
  });

  it('the observed variant set EQUALS the manifest', () => {
    // The headline assertion. Sorted arrays rather than sets so a failure prints
    // the actual difference rather than "Set(29) !== Set(28)".
    expect([...observed].sort()).toEqual([...REACHABLE_EVENT_VARIANTS].sort());
  });

  it('fails if a variant disappears — every manifest entry is observed', () => {
    // The direction §16.1 caught by measurement: knockdown and finish:TKO fired
    // 0 times in 400 bouts before Loop 7.2's damage re-tune. Had this test
    // existed then, it would have failed instead of the defect reaching §16.1's
    // planning pass.
    const missing = REACHABLE_EVENT_VARIANTS.filter((variant) => !observed.has(variant));
    expect(missing, `manifest lists variants the engine no longer emits: ${missing.join(', ')}`).toEqual([]);
  });

  it('fails if a variant appears — every observed variant is in the manifest', () => {
    // The other direction: make position:'clinch' reachable and this fails
    // until the manifest (and, from 7.13, the line pools) account for it.
    const unexpected = [...observed].filter((variant) => !REACHABLE_EVENT_VARIANTS.includes(variant));
    expect(unexpected, `engine emits variants absent from the manifest: ${unexpected.join(', ')}`).toEqual([]);
  });

  it('never observes a variant that is unreachable by construction', () => {
    // §16.1: `landed: false`, `position: 'clinch'` and `position: 'bottomControl'`
    // are unreachable because no code path emits them — not because they are
    // rare. Kept explicit so making one reachable fails loudly rather than
    // quietly widening the manifest.
    for (const variant of UNREACHABLE_BY_CONSTRUCTION) {
      expect(observed.has(variant), `'${variant}' is no longer unreachable — §16.1 needs updating`).toBe(false);
    }
    // And it is genuinely disjoint from the manifest, not merely unobserved.
    for (const variant of UNREACHABLE_BY_CONSTRUCTION) {
      expect(REACHABLE_EVENT_VARIANTS).not.toContain(variant);
    }
  });

  it('classifies every observed event — no UNCLASSIFIED bucket', () => {
    // A new FightEvent type must be classified deliberately. Without this, a
    // new event would land in one bucket, the manifest would gain one entry,
    // and no pool would ever be written for it.
    const unclassified = [...observed].filter((variant) => variant.startsWith('UNCLASSIFIED:'));
    expect(unclassified).toEqual([]);
  });

  it('the manifest has no duplicates', () => {
    expect(new Set(REACHABLE_EVENT_VARIANTS).size).toBe(REACHABLE_EVENT_VARIANTS.length);
  });
});

describe('eventVariant', () => {
  it('is stable and total over the event union', () => {
    const cases: [FightEvent, string][] = [
      [{ t: 'strike', by: 'a', kind: 'strike', landed: true, damage: 1, round: 1 }, 'strike:strike:landed=true'],
      [{ t: 'strike', by: 'a', kind: 'strike', landed: false, damage: 0, round: 1 }, 'strike:strike:landed=false'],
      [{ t: 'takedown', by: 'a', success: true, round: 1 }, 'takedown:success=true'],
      [{ t: 'position', state: 'clinch', round: 1 }, 'position:clinch'],
      [{ t: 'knockdown', who: 'b', round: 1 }, 'knockdown'],
      [{ t: 'submissionAttempt', by: 'a', escaped: false, round: 1 }, 'submissionAttempt:escaped=false'],
      [{ t: 'cornerCall', round: 2, tacticId: 'pressPace' }, 'cornerCall'],
      [{ t: 'gamePlan', round: 1, who: 'a', planId: 'pressure' }, 'gamePlan'],
      [
        {
          t: 'prompt', round: 1, index: 0, situation: 'takedownTheirs', action: 'sprawl', opponentAction: 'drive',
          outcome: 'success', played: true, self: { stamina: 90, hurt: false, cut: 0 },
        },
        'prompt:takedownTheirs:success:played',
      ],
      [
        {
          t: 'prompt', round: 2, index: 3, situation: 'hurtYou', action: 'shell', opponentAction: 'swarm',
          outcome: 'fail', played: false, self: { stamina: 60, hurt: true, cut: 0 },
        },
        'prompt:hurtYou:fail:auto',
      ],
      [{ t: 'cut', round: 1, who: 'a', level: 2 }, 'cut'],
      [{ t: 'cutWork', round: 2, who: 'b', level: 0 }, 'cutWork'],
      [{ t: 'roundEnd', round: 1, scoreA: 10, scoreB: 9, staminaA: 80, staminaB: 70 }, 'roundEnd'],
      [
        { t: 'checkEnd', round: 1, check: 1, strikesA: 3, strikesB: 1, controlA: 0, controlB: 0, winner: 'a' },
        'checkEnd:winner=a',
      ],
      [{ t: 'finish', who: 'a', method: 'KO', round: 1 }, 'finish:KO'],
    ];

    for (const [event, expected] of cases) {
      expect(eventVariant(event)).toBe(expected);
    }
  });

  it('flags an unknown event type rather than absorbing it', () => {
    expect(eventVariant({ t: 'somethingNew' })).toBe('UNCLASSIFIED:somethingNew');
  });
});
