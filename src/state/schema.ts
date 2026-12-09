import { z } from 'zod';
import type { Attributes, Fighter, Origin, FightResult } from '../engine/types';
import type { CareerState } from './store';

export const AttributesSchema = z.object({
  power: z.number().int().min(0).max(100),
  technique: z.number().int().min(0).max(100),
  speed: z.number().int().min(0).max(100),
  wrestling: z.number().int().min(0).max(100),
  groundControl: z.number().int().min(0).max(100),
  chin: z.number().int().min(0).max(100),
  cardio: z.number().int().min(0).max(100),
  fightIQ: z.number().int().min(0).max(100),
}) satisfies z.ZodType<Attributes>;

export const InjurySchema = z.object({
  id: z.string(),
  bodyPart: z.string(),
  severity: z.number().min(0).max(100),
  weeksRemaining: z.number().int().min(0),
});

export const FighterSchema = z.object({
  id: z.string(),
  name: z.string(),
  nickname: z.string().nullable(),
  nationality: z.string(),
  face: z.string(),
  weightClass: z.string(),
  stance: z.enum(['orthodox', 'southpaw']),
  attributes: AttributesSchema,
  archetype: z.string(),
  weakness: z.string().nullable(),
  // Loop 7.4 (§16.5) — moved here from CareerState, and now carried by
  // generated opponents too. Declared below FighterSchema in source order, so
  // it is inlined rather than referencing CareerRecordSchema.
  record: z.object({
    wins: z.number().int().min(0),
    losses: z.number().int().min(0),
    draws: z.number().int().min(0),
    noContests: z.number().int().min(0),
  }),
  traits: z.array(z.string()),
  condition: z.object({
    health: z.number().min(0).max(100),
    injuries: z.array(InjurySchema),
  }),
}) satisfies z.ZodType<Fighter>;

export const OriginSchema = z.object({
  statDeltas: AttributesSchema.partial(),
  archetype: z.string(),
  weakness: z.string().nullable(),
  mentorGymId: z.string(),
  hypeModifier: z.number(),
  amateurRecord: z.object({
    wins: z.number().int().min(0),
    losses: z.number().int().min(0),
  }),
}) satisfies z.ZodType<Origin>;

const FightMethodSchema = z.enum(['KO', 'TKO', 'SUB', 'UD', 'SD', 'MD', 'DRAW']);

export const PromptSituationSchema = z.enum([
  'feetOffence', 'feetDefence', 'takedownTheirs', 'takedownYours',
  'groundTop', 'groundBottom', 'subTheirs', 'subYours', 'hurtYou', 'hurtThem',
]);

export const GamePlanIdSchema = z.enum(['groundEarly', 'distance', 'pressure', 'counter']);

export const FightEventSchema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('strike'),
    by: z.string(),
    kind: z.string(),
    landed: z.boolean(),
    damage: z.number(),
    round: z.number().int(),
  }),
  z.object({ t: z.literal('takedown'), by: z.string(), success: z.boolean(), round: z.number().int() }),
  z.object({
    t: z.literal('position'),
    state: z.enum(['standing', 'clinch', 'topControl', 'bottomControl']),
    round: z.number().int(),
  }),
  z.object({ t: z.literal('knockdown'), who: z.string(), round: z.number().int() }),
  z.object({
    t: z.literal('submissionAttempt'),
    by: z.string(),
    escaped: z.boolean(),
    round: z.number().int(),
  }),
  z.object({ t: z.literal('cornerCall'), round: z.number().int(), tacticId: z.string() }),
  z.object({ t: z.literal('gamePlan'), round: z.number().int(), who: z.string(), planId: GamePlanIdSchema }),
  z.object({
    t: z.literal('prompt'),
    round: z.number().int(),
    index: z.number().int().min(0),
    situation: PromptSituationSchema,
    action: z.string(),
    opponentAction: z.string(),
    outcome: z.enum(['success', 'fail']),
    played: z.boolean(),
    self: z.object({ stamina: z.number(), hurt: z.boolean(), cut: z.number().int().min(0) }),
  }),
  z.object({ t: z.literal('cut'), round: z.number().int(), who: z.string(), level: z.number().int().min(1).max(3) }),
  z.object({ t: z.literal('cutWork'), round: z.number().int(), who: z.string(), level: z.number().int().min(0).max(2) }),
  z.object({
    t: z.literal('roundEnd'),
    round: z.number().int(),
    scoreA: z.number(),
    scoreB: z.number(),
    staminaA: z.number(),
    staminaB: z.number(),
  }),
  z.object({
    t: z.literal('checkEnd'),
    round: z.number().int(),
    check: z.number().int().min(1),
    strikesA: z.number(),
    strikesB: z.number(),
    controlA: z.number(),
    controlB: z.number(),
    winner: z.enum(['a', 'b', 'even']),
  }),
  z.object({
    t: z.literal('finish'),
    who: z.string(),
    method: z.string(),
    round: z.number().int(),
  }),
]);

export const ScorecardSchema = z.object({
  judgeId: z.string(),
  roundScores: z.array(z.object({ a: z.number(), b: z.number() })),
});

export const FightSummarySchema = z.object({
  seed: z.string(),
  fighterAId: z.string(),
  fighterBId: z.string(),
  winnerId: z.string().nullable(),
  method: FightMethodSchema,
  endRound: z.number().int().min(1),
  scorecardTotals: z.array(z.object({ judgeId: z.string(), a: z.number(), b: z.number() })),
  knockdownsA: z.number().int().min(0),
  knockdownsB: z.number().int().min(0),
  // Loop 7.17 (§16.5): the ledger. Bounded rather than free strings — a
  // headline is one narration line and a name is a name, and an unbounded field
  // in a save is how a save stops being ~3KB across a career.
  opponentName: z.string().max(60),
  opponentFaceCode: z.string().max(24),
  opponentNickname: z.string().max(40).nullable(),
  headline: z.string().max(140),
});

export const FightResultSchema = z.object({
  seed: z.string(),
  winnerId: z.string().nullable(),
  method: FightMethodSchema,
  endRound: z.number().int().min(1),
  scorecards: z.array(ScorecardSchema),
  events: z.array(FightEventSchema),
  summary: FightSummarySchema,
}) satisfies z.ZodType<FightResult>;

// state/store.ts's CareerState — the shape persisted to localStorage (§11).
// Event logs are never part of this: fightHistory holds FightSummary only.
export const CareerRecordSchema = z.object({
  wins: z.number().int().min(0),
  losses: z.number().int().min(0),
  draws: z.number().int().min(0),
  noContests: z.number().int().min(0),
});

export const LifeBarsSchema = z.object({
  trainingPartners: z.number().min(0).max(100),
  partner: z.number().min(0).max(100),
  sponsors: z.number().min(0).max(100),
});

// Loop 7.8 (§16.8): a gym. Declared above CareerStateSchema because a career
// that has moved gyms carries the gym itself (`currentGym`) — a procedural gym
// exists in no content file, so it cannot be re-resolved from its id alone. The
// content pools that generate them live with the other content schemas below.
export const GymSpecialtySchema = z.enum(['striking', 'grappling', 'conditioning']);

export const GymSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  country: z.string().min(1),
  specialty: GymSpecialtySchema,
  reputation: z.number().min(0).max(100),
  dues: z.number().min(0),
});

// Loop 7.9 (§16.8): the coach. Unlike the gym there are no authored anchors —
// the amateur wrapper names gyms in its prose but never a coach, so every coach
// in the game is procedural. Declared above CareerStateSchema because that
// schema embeds it; the content pools live with the other content schemas below.
export const CoachBackgroundSchema = z.enum(['boxing', 'wrestling', 'bjj', 'kickboxing', 'allround']);
export const CoachTemperamentSchema = z.enum(['calm', 'furious', 'analytical', 'gambler']);

export const CoachSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  background: CoachBackgroundSchema,
  temperament: CoachTemperamentSchema,
  acuity: z.number().min(0).max(100),
});

/** §6.7's fixed tactic set. Loop 7.16 needs it as a schema for the saved bout. */
export const TacticIdSchema = z.enum([
  'pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced',
]);

export const CareerStateSchema = z.object({
  // §16.2. Empty is valid: initialCareerState carries no career to seed.
  seed: z.string(),
  player: FighterSchema.nullable(),
  origin: OriginSchema.nullable(),
  week: z.number().int().min(0),
  energy: z.number(),
  purse: z.number(),
  hype: z.number().min(0).max(100),
  ranking: z.number().int().min(1).nullable(),
  // §16.8. Empty is valid: initialCareerState has no career and so no gym.
  gymId: z.string(),
  // Loop 7.9 (§16.8). Null is valid two ways: initialCareerState has no career,
  // and a career that never moved gyms resolves its anchor from `gymId` alone.
  currentGym: GymSchema.nullable(),
  // Loop 7.9 (§16.8). Null is valid: initialCareerState has no career and so no
  // corner. Rolled at career start and replaced by a gym move.
  coach: CoachSchema.nullable(),
  lifeBars: LifeBarsSchema,
  weightCutProgress: z.number().min(0).max(100),
  fightHistory: z.array(FightSummarySchema),
  // Loop 7.16 (§16.2): the active bout, as its inputs. Null between fights.
  // Keys are round numbers and moment indices, which JSON turns into strings —
  // `z.record(z.coerce.number(), ...)` is what turns them back, so a reload
  // resumes against the same rounds it saved.
  activeBout: z
    .object({
      index: z.number().int().min(0),
      // Loop 8.5 (§16.3 rows 9-10): which of the six offers was accepted.
      //
      // REQUIRED, with no `.default()`, and that is the opposite of the call
      // Loop 8.4 made for `seenEventIds` one field below. The difference is
      // whether the backfilled value would be the truth or a guess.
      //
      // 8.4 could default because an empty seen-list is exactly the fact about
      // a career that has never drawn an event. Here it is not: 8.5 re-indexes
      // the `opponent` stream from `index` to `SLATE_SIZE * index + slot`, so
      // backfilling slot 0 would resume a saved bout against a DIFFERENT
      // opponent than the one the player is watching — a new name and a new
      // face swapped in mid-fight. That is the "wrong face" every
      // `SAVE_VERSION` bump above exists to prevent.
      //
      // So the missing key fails validation, and `activeBout` is nullable —
      // which makes the discard land on the mid-bout save alone. A career
      // between fights carries `activeBout: null`, has nothing to re-index
      // (past opponents live in `fightHistory` as recorded summaries, never
      // re-derived), and loads untouched. `SAVE_VERSION` stays at 10 because
      // bumping it would discard every one of those careers to fix a bout.
      slot: z.number().int().min(0),
      // Loop 9.12 (SAVE_VERSION 11): the bout carries its tier, the player's
      // plans, cut work, answered prompts and the prompts left on Automatico.
      // All required — a v10 bout has none of them, so loadCareer drops a v10 bout
      // (and keeps the career) rather than backfilling.
      tier: z.enum(['prelim', 'main', 'title']),
      plans: z.record(z.coerce.number().int(), GamePlanIdSchema),
      tactics: z.record(z.coerce.number().int(), TacticIdSchema),
      cutWork: z.record(z.coerce.number().int(), z.boolean()),
      prompts: z.record(
        z.coerce.number().int(),
        z.object({ action: z.string().min(1), performance: z.number().min(-1).max(1) }),
      ),
      autoPrompts: z.array(z.number().int().min(0)),
      roundsRevealed: z.number().int().min(0),
    })
    .nullable(),
  // Loop 8.4 (§16.3 row 8): the life deck's no-repeat key.
  //
  // `.default([])` rather than a bare array, and that is the whole reason this
  // loop adds a required `CareerState` field without bumping `SAVE_VERSION`.
  // Every bump above discards every save in existence, and each one is argued
  // for on the grounds that loading would be WORSE than discarding — a wrong
  // face, an emptied ledger. Nothing of the sort is true here: a v10 career has
  // drawn no events, so an empty seen-list is not a migration guess, it is the
  // fact. Zod reads a missing key as undefined and `.default` replaces it, so
  // the envelope validates and backfills.
  seenEventIds: z.array(z.string()).default([]),
  retired: z.boolean(),
}) satisfies z.ZodType<CareerState>;

// Content-file schemas (not part of the §4 data model, but validated at boot
// alongside it — see content/load.ts).
export const AttributeMetaSchema = z.object({
  id: z.string(),
  label: z.string(),
  pillar: z.enum(['striking', 'grappling', 'durability', 'mind']),
});

export const ArchetypeSchema = z.object({
  id: z.string(),
  label: z.string(),
  weight: z.number().positive(),
  attributes: AttributesSchema,
});

export const JudgeBiasSchema = z.object({
  strike: z.number(),
  control: z.number(),
  knockdown: z.number(),
  submission: z.number(),
});

export const NamePoolSchema = z.object({
  nationality: z.string(),
  weight: z.number().positive(),
  firstNames: z.array(z.string()).min(1),
  lastNames: z.array(z.string()).min(1),
});

// Loop 7.8 (§16.8): gyms. The four `anchors` are the ids the amateur wrapper
// already emits and its prose already characterises by name — they are authored
// rather than generated so "Ironside MMA" is the same gym the wrapper described.
// Everything else is procedural from the name parts and city list below.
export const GymContentSchema = z.object({
  anchors: z.array(GymSchema).min(1),
  namePartsA: z.array(z.string().min(1)).min(1),
  namePartsB: z.array(z.string().min(1)).min(1),
  cities: z.array(z.object({ city: z.string().min(1), country: z.string().min(1) })).min(1),
});

/** A weighted coach-pool entry whose `id` must be one of the enum's members.
 *  The schema pins the ids rather than accepting free strings so a typo in the
 *  JSON fails at boot rather than silently producing a temperament that no
 *  §16.7 line pool has lines for. */
const CoachTraitPoolSchema = <T extends z.ZodTypeAny>(id: T) =>
  z.array(z.object({ id, label: z.string().min(1), weight: z.number().positive() })).min(1);

export const CoachContentSchema = z.object({
  firstNames: z.array(z.string().min(1)).min(1),
  lastNames: z.array(z.string().min(1)).min(1),
  backgrounds: CoachTraitPoolSchema(CoachBackgroundSchema),
  temperaments: CoachTraitPoolSchema(CoachTemperamentSchema),
});

// Loop 7.10 (§16.6): narration line pools. The shape exists and is validated
// before a single line is written — the coverage matrix (§16.6's 204-line floor
// table) is only enforceable against a schema that already exists, and a pool
// authored against a shape that then changes is a rewrite.
//
// `when` is structured data, never code. That is a determinism requirement as
// much as a safety one: content is Zod-validated and frozen, and an eval-shaped
// predicate could not be validated at all, let alone replayed identically.
export const PredicateClauseSchema = z.union([
  z.object({ eq: z.union([z.string(), z.number(), z.boolean()]) }).strict(),
  z.object({ ne: z.union([z.string(), z.number(), z.boolean()]) }).strict(),
  z.object({ gt: z.number() }).strict(),
  z.object({ gte: z.number() }).strict(),
  z.object({ lt: z.number() }).strict(),
  z.object({ lte: z.number() }).strict(),
  z.object({ in: z.array(z.union([z.string(), z.number()])).min(1) }).strict(),
]);

export const PredicateSchema = z.record(z.string().min(1), PredicateClauseSchema);

export const BeatKindSchema = z.enum([
  'open', 'exchange', 'takedown', 'stuffed', 'ground', 'standup', 'submission',
  'rocked', 'corner', 'roundEnd', 'finish', 'decision',
  'plan', 'promptSetup', 'promptOutcome', 'cut',
]);

export const NarrationVoiceSchema = z.enum(['pbp', 'colour']);
export const NarrationCooldownSchema = z.enum(['fight', 'round', 'none']);

/** §16.6's line schema. `.strict()` because a typo'd key in a 260-line pool is
 *  invisible otherwise — the line would load, never match, and read as a
 *  content gap rather than a bug. */
export const NarrationLineSchema = z
  .object({
    id: z.string().min(1),
    on: BeatKindSchema,
    when: PredicateSchema.optional(),
    tags: z.array(z.string().min(1)).optional(),
    voice: NarrationVoiceSchema,
    weight: z.number().positive().optional(),
    priority: z.number().int().min(0).optional(),
    cooldown: NarrationCooldownSchema.optional(),
    text: z.string().min(1),
  })
  .strict();

export const NarrationPoolSchema = z.object({
  lines: z.array(NarrationLineSchema).min(1),
});

// Loop 7.6 (§16.5): nickname pools. One entry is a part plus its base weight
// and, optionally, the archetypes and nationalities it leans toward — an entry
// with neither is universal. Leaning is a weight multiplier rather than a
// filter, so a Polish striker can still draw a Brazilian-flavoured word; the
// pools would read as five separate games otherwise.
const nicknameLean = {
  weight: z.number().positive(),
  archetypes: z.array(z.string()).optional(),
  nationalities: z.array(z.string()).optional(),
};

// pt-BR (Loop 9.15): the noun comes first and the adjective agrees with its
// grammatical gender ("Martelo Pesado", "Muralha Calada").
export const NicknameNounSchema = z.object({
  text: z.string().min(1),
  gender: z.enum(['m', 'f']),
  ...nicknameLean,
});
export const NicknameAdjectiveSchema = z.object({
  m: z.string().min(1),
  f: z.string().min(1),
  ...nicknameLean,
});
export const NicknameStandaloneSchema = z.object({ text: z.string().min(1), ...nicknameLean });

export const NicknameContentSchema = z.object({
  /** Share of nicknamed fighters that get "{noun} {adjective}" rather than a
   *  standalone. Not the assignment rate — that lives in identity.ts, because
   *  §16.5 states it as a design rule ("roughly 65%"), not a tuning knob. */
  twoPartChance: z.number().min(0).max(1),
  order: z.literal('nounAdjective'),
  adjectives: z.array(NicknameAdjectiveSchema).min(1),
  nouns: z.array(NicknameNounSchema).min(1),
  standalone: z.array(NicknameStandaloneSchema).min(1),
});

// The amateur wrapper's 6 formative moments (DESIGN.md §9.1). statDeltas is
// the only numeric surface — the wrapper UI never renders it, but content
// authoring needs real numbers to enforce budget conservation against.
export const MomentOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  text: z.string(),
  statDeltas: AttributesSchema.partial(),
  weakness: z.string().optional(),
  mentorGymId: z.string().optional(),
});

export const AmateurMomentSchema = z
  .object({
    id: z.string(),
    prompt: z.string(),
    points: z.number().int().positive(),
    options: z.array(MomentOptionSchema).min(2).max(3),
  })
  .superRefine((moment, ctx) => {
    // Budget conservation is structural (§9.1): every option at a moment
    // must sum to the same total — enforced here, not by authoring promise.
    for (const option of moment.options) {
      const total = Object.values(option.statDeltas).reduce((sum: number, v) => sum + (v ?? 0), 0);
      if (total !== moment.points) {
        ctx.addIssue({
          code: 'custom',
          message: `moment '${moment.id}' option '${option.id}' sums to ${total}, expected ${moment.points}`,
          path: ['options'],
        });
      }
    }
  });

export const AmateurContentSchema = z.array(AmateurMomentSchema).length(6);

export type MomentOption = z.infer<typeof MomentOptionSchema>;
export type AmateurMoment = z.infer<typeof AmateurMomentSchema>;

// Life event pool (DESIGN.md §12: ~60 events, templated — §1 pillar 3). Each
// option's effects touch only the channels DESIGN.md §8.3's life-bar table
// actually names: the three life bars, hype, purse (money/sponsors), and
// fighter health (injury/wear). `template` groups the parameterized variants
// that share one event's "shape" — content authoring is required to reuse
// templates (checked below), not hand-author 60 unrelated one-offs.
export const LifeEventEffectsSchema = z.object({
  lifeBars: z
    .object({
      trainingPartners: z.number().optional(),
      partner: z.number().optional(),
      sponsors: z.number().optional(),
    })
    .optional(),
  hype: z.number().optional(),
  purse: z.number().optional(),
  health: z.number().optional(),
});

export const LifeEventOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  text: z.string(),
  effects: LifeEventEffectsSchema,
});

export const LifeEventSchema = z.object({
  id: z.string(),
  template: z.string(),
  prompt: z.string(),
  options: z.array(LifeEventOptionSchema).min(2).max(3),
});

export const LifeEventContentSchema = z
  .array(LifeEventSchema)
  .min(60)
  .superRefine((events, ctx) => {
    // Event ids double as the deck's no-repeat key (career/events.ts) — a
    // duplicate id would let the deck silently skip or collide entries.
    const seen = new Set<string>();
    for (const event of events) {
      if (seen.has(event.id)) {
        ctx.addIssue({ code: 'custom', message: `duplicate life event id '${event.id}'`, path: ['id'] });
      }
      seen.add(event.id);
    }
  });

// Loop 8.4: the effects alone, so `consequenceChip` can be a function of what a
// choice does rather than of the option that carries it.
export type LifeEventEffects = z.infer<typeof LifeEventEffectsSchema>;
export type LifeEventOption = z.infer<typeof LifeEventOptionSchema>;
export type LifeEvent = z.infer<typeof LifeEventSchema>;

export const JudgeSchema = z.object({
  id: z.string(),
  name: z.string(),
  bias: JudgeBiasSchema,
  noise: z.number().min(0),
});

const TierBalanceSchema = z.object({
  promptsPerRound: z.array(z.number().int().min(0)).min(1),
});

export const BalanceSchema = z.object({
  k: z.number(),
  kFinish: z.number(),
  staminaDrainBase: z.number(),
  cardioDrainScale: z.number(),
  cutPenaltyBotched: z.number(),
  cutPenaltyClean: z.number(),
  traitUnlockThreshold: z.number(),
  maxEquippedTraits: z.number().int(),
  fadedStaminaThreshold: z.number(),
  baseStrikeDamage: z.number(),
  dominantRoundThreshold: z.number(),
  tiers: z.object({
    prelim: TierBalanceSchema,
    main: TierBalanceSchema,
    title: TierBalanceSchema,
  }),
  mainEventMaxRanking: z.number().int().min(1),
  mainEventMinHype: z.number().min(0),
  ticksPerRound: z.number().int().min(1),
  ticksPerCheck: z.number().int().min(1),
  takedownAttemptChance: z.number().min(0).max(1),
  takedownAttemptChanceAggressive: z.number().min(0).max(1),
  submissionAttemptChance: z.number().min(0).max(1),
  knockdownHealthThreshold: z.number(),
  tkoHealthThreshold: z.number(),
  groundDefenseMultiplier: z.number().min(0).max(1),
  // §16.5: subtracted from the defender's pillar value at exactly one contested
  // roll per weakness id. On the same 0-100 scale as the pillars it modifies.
  weaknessPenalty: z.number().min(0),
  significantStrikeChance: z.number().min(0).max(1),
  pressPaceStaminaDrainBonus: z.number().min(0),
  pressPaceStrikingBonus: z.number(),
  protectLeadStrikingPenalty: z.number(),
  protectLeadDefenseBonus: z.number(),
  headhuntPowerMultiplier: z.number().min(0),
  headhuntStrikingPenalty: z.number(),
  kPrompt: z.number().positive(),
  promptSkillSwing: z.number().min(0),
  promptSubBonus: z.number(),
  // Loop 9.8: cuts. A landed strike of at least cutMinDamage opens or worsens a
  // cut with probability cutChance; each level takes cutDefencePenalty off the
  // fighter's striking defence; the corner works a cut automatically from
  // cutWorkAutoLevel.
  cutMinDamage: z.number().min(0),
  cutChance: z.number().min(0).max(1),
  cutDefencePenalty: z.number().min(0),
  cutWorkAutoLevel: z.number().int().min(1),
  weeklyDecay: z.object({
    partner: z.number(),
    hype: z.number(),
    sponsor: z.number(),
    trainingPartners: z.number(),
  }),
  weeklyEnergyBudget: z.number().min(0),
  trainingGainPerEnergy: z.number().min(0),
  restRegenPerEnergy: z.number().min(0),
  defaultTrainingPartnerQuality: z.number().min(0).max(1),
  // §16.8: a gym's specialty multiplies training gains on the attributes in its
  // group and damps them elsewhere.
  specialtyMultiplier: z.number().min(0),
  offSpecialtyMultiplier: z.number().min(0),
  gymDuesBase: z.number().min(0),
  gymMoveCostBase: z.number().min(0),
  gymMoveOfferChance: z.number().min(0).max(1),
  baseOfferPurse: z.number().min(0),
  offerPursePerRankingPoint: z.number().min(0),
  offerPursePerHype: z.number().min(0),
  baseHypeReward: z.number().min(0),
  purseWinBonus: z.number().min(0),
  hypeGainWin: z.number(),
  hypeLossLoss: z.number(),
  rankingMoveOnWin: z.number().min(0),
  rankingMoveOnLoss: z.number().min(0),
  unrankedEntryRanking: z.number().int().min(1),
  injuryChanceOnWin: z.number().min(0).max(1),
  injuryChanceOnLoss: z.number().min(0).max(1),
  injurySeverityMin: z.number().min(0).max(100),
  injurySeverityMax: z.number().min(0).max(100),
  injuryWeeksMin: z.number().int().min(0),
  injuryWeeksMax: z.number().int().min(0),
  maxCareerFights: z.number().int().min(1),
  retirementHealthFloor: z.number().min(0).max(100),
  // Loop 8.7 (§8.3, §8.5): what a bout takes off `condition.health`, which is
  // what makes `retirementHealthFloor` a reachable ending rather than a branch
  // nothing could satisfy. See `boutHealthCost` in career/progression.ts.
  boutHealthCost: z.number().min(0).max(100),
  boutHealthCostPerKnockdown: z.number().min(0).max(100),
  boutHealthCostFinished: z.number().min(0).max(100),
  lifeGainPerEnergy: z.number().min(0),
  weightCutGainPerEnergy: z.number().min(0),
  cutQualityThreshold: z.number().min(0).max(100),
  // Loop 9.10: gesture difficulty (src/fight/qte.ts).
  qte: z.object({
    stateMult: z.object({
      lowStaminaBelow: z.number(),
      lowStamina: z.number().positive(),
      hurt: z.number().positive(),
      cutPerLevel: z.number().min(0),
      firstTime: z.number().positive(),
    }),
    tap: z.object({
      baseWidth: z.number(), statSlope: z.number(), oppSpeedSlope: z.number(),
      periodMs: z.number().positive(), minWidth: z.number(), maxWidth: z.number(),
      startMin: z.number(), startMax: z.number(), missScale: z.number().positive(),
    }),
    swipe: z.object({
      baseWindowMs: z.number(), speedSlope: z.number(), iqWindowSlope: z.number(),
      strikeMs: z.number(), iqTellSlope: z.number(), tellIqBase: z.number(),
      minWindowMs: z.number(), maxWindowMs: z.number(),
      minTellMs: z.number(), maxTellMs: z.number(),
    }),
    hold: z.object({
      baseWidth: z.number(), statSlope: z.number(), chargeMs: z.number().positive(),
      minWidth: z.number(), maxWidth: z.number(), startMin: z.number(), startMax: z.number(),
    }),
    mash: z.object({
      baseTaps: z.number(), statSlope: z.number(), baseTimeMs: z.number().positive(),
      staminaFloor: z.number(), staminaWeight: z.number(),
      minTaps: z.number().int(), maxTaps: z.number().int(),
    }),
  }),
});

export const WindowModsSchema = z.object({
  ticks: z.number().int().positive(),
  ownStriking: z.number().optional(),
  ownDefence: z.number().optional(),
  power: z.number().positive().optional(),
  drain: z.number().optional(),
  takedownChance: z.number().min(0).max(1).optional(),
  groundStriking: z.number().optional(),
  control: z.number().optional(),
  escape: z.number().optional(),
}).strict();

export const ActionDefSchema = z.object({
  id: z.string().min(1),
  situation: PromptSituationSchema,
  gesture: z.enum(['tap', 'swipe', 'hold', 'mash', 'none']),
  pillar: z.enum(['striking', 'grappling', 'durability', 'mind']),
  base: z.number(),
  immediate: z.enum(['takedown', 'defendTakedown', 'escape', 'sub', 'defendSub', 'abandon']).optional(),
  strikeOnSuccess: z.literal(true).optional(),
  standOnSuccess: z.literal(true).optional(),
  onSuccess: WindowModsSchema,
  onFail: WindowModsSchema,
}).strict();

export const ActionCatalogSchema = z.array(ActionDefSchema).min(1);

export const GamePlanSchema = z.object({
  id: GamePlanIdSchema,
  tactics: z.array(TacticIdSchema).min(1),
  defaults: z.object({
    feetOffence: z.string().min(1), feetDefence: z.string().min(1),
    takedownTheirs: z.string().min(1), takedownYours: z.string().min(1),
    groundTop: z.string().min(1), groundBottom: z.string().min(1),
    subTheirs: z.string().min(1), subYours: z.string().min(1),
    hurtYou: z.string().min(1), hurtThem: z.string().min(1),
  }).strict(),
  fitsArchetypes: z.array(z.string().min(1)),
}).strict();

export const GamePlansSchema = z.array(GamePlanSchema).length(4);
