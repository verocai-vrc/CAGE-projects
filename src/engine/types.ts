// Core data model (DESIGN.md §4). All numeric attributes are integers on a 0-100 scale.

export interface Attributes {
  power: number; // striking
  technique: number; // striking
  speed: number; // striking
  wrestling: number; // grappling
  groundControl: number; // grappling
  chin: number; // durability
  cardio: number; // durability
  fightIQ: number; // mind
}

// Pillars are DERIVED, never stored:
// striking   = f(power, technique, speed)
// grappling  = f(wrestling, groundControl)
// durability = f(chin, cardio)
// mind       = fightIQ
export type Pillar = 'striking' | 'grappling' | 'durability' | 'mind';

// IDs are content-driven (see /content/*.json), not fixed enums.
export type ArchetypeId = string;
export type WeaknessId = string;
export type TraitId = string;
export type WeightClass = string;

export interface Injury {
  id: string;
  bodyPart: string;
  severity: number; // 0..100
  weeksRemaining: number;
}

// Loop 7.4 (§16.5). Lived on CareerState as `CareerRecord` and existed for the
// player alone; generated opponents had no record at all, which left the §15.8
// FighterIdentity component's record slot unfillable and made an opponent
// unreadable as a person. It belongs to the fighter, not to the save file.
//
// §16.5 writes this as `{ wins, losses, draws }`. `noContests` is kept because
// the shipped share card and FighterIdentity already render "(N NC)" and
// dropping it would be a regression the section never asks for — the section's
// subject is single-sourcing, not narrowing what a record can hold.
export interface FightRecord {
  wins: number;
  losses: number;
  draws: number;
  noContests: number;
}

export interface Fighter {
  id: string;
  name: string;
  // Loop 7.6 (§16.5): "the mnemonic handle that survives the fight". Null for
  // the ~35% who have none — universal nicknames devalue the nickname. Flavour
  // only; /engine never reads it. Narration must tolerate null everywhere
  // (§16.6's needsNickname filtering), so it is nullable rather than defaulted
  // to the fighter's surname.
  nickname: string | null;
  nationality: string; // drives name pool + flavor only
  face: string; // serialized FaceCode (ui/portrait) — flavor only, engine never reads it
  weightClass: WeightClass; // single class in v1 (see §12)
  stance: 'orthodox' | 'southpaw';
  attributes: Attributes;
  archetype: ArchetypeId;
  weakness: WeaknessId | null; // the explicitly-named exploitable hole
  // Flavour only — /engine never reads it, same status as nationality, stance,
  // and face. The career layer owns every write (career/progression.ts for the
  // player, career/matchmaking.ts for a generated opponent).
  record: FightRecord;
  traits: TraitId[]; // unlocked by spiking a stat >= 85 (max 2 equipped)
  condition: {
    health: number; // 0..100 long-term wear, distinct from in-fight health
    injuries: Injury[];
  };
}

// Output of the amateur wrapper. Intentionally small — everything else in the
// amateur phase is disposable flavor text, not state.
export interface Origin {
  statDeltas: Partial<Attributes>; // points allocated per pillar via choices
  archetype: ArchetypeId;
  weakness: WeaknessId | null;
  mentorGymId: string; // becomes the first training-partner NPC in the life layer
  hypeModifier: number; // seeds first purse + main-card odds
  amateurRecord: { wins: number; losses: number }; // narrated, never simulated
}

export type TacticId = 'pressPace' | 'shootTakedowns' | 'protectLead' | 'headhunt' | 'balanced';

// Fight-night decision prompts: the situation/action vocabulary (Loop 9.6).
export type PromptSituation = 'feetOffence' | 'feetDefence' | 'takedownTheirs' | 'takedownYours'
  | 'groundTop' | 'groundBottom' | 'subTheirs' | 'subYours' | 'hurtYou' | 'hurtThem';
export type Gesture = 'tap' | 'swipe' | 'hold' | 'mash' | 'none';
export type GamePlanId = 'groundEarly' | 'distance' | 'pressure' | 'counter';
export type Immediate = 'takedown' | 'defendTakedown' | 'escape' | 'sub' | 'defendSub' | 'abandon';
/** Window modifiers; every field belongs to the acting side. */
export interface WindowMods {
  ticks: number;
  ownStriking?: number; // adds to its strikes
  ownDefence?: number; // adds to its striking defence (standing and ground)
  power?: number; // multiplies its power
  drain?: number; // adds to its per-tick stamina drain
  takedownChance?: number; // overrides its per-tick takedown chance
  groundStriking?: number; // adds to its strikes from top
  control?: number; // resists the opponent's escapes while it is on top
  escape?: number; // adds to its own escapes from bottom
}
export interface ActionDef {
  id: string;
  situation: PromptSituation;
  gesture: Gesture;
  pillar: Pillar;
  base: number;
  immediate?: Immediate;
  strikeOnSuccess?: true;
  standOnSuccess?: true;
  onSuccess: WindowMods;
  onFail: WindowMods;
}
export interface GamePlan {
  id: GamePlanId;
  tactics: TacticId[]; // per round; the last entry repeats
  defaults: Record<PromptSituation, string>;
  fitsArchetypes: string[];
}

// Fight-week cut quality (weightcut.ts resolves this into a cutPenalty).
// Camp-long diet/hydration management that produces this classification is
// M4 (Loop 4.2); for M1-M3 it's supplied directly.
export type CutQuality = 'clean' | 'botched';

// One fighter's plan for a fight: cut quality plus a tactic choice per round
// (keyed by round number, 1-based). Corner decisions (M2, Loop 2.3) update
// the round tactic map mid-playback; simulateFight's signature stays pure by
// having the full plan precomputed before it runs.
export interface FighterPlan {
  cutQuality: CutQuality;
  rounds: Record<number, TacticId>;
}

// Both fighters' plans for a fight, keyed by fighter id.
export type Tactics = Record<string, FighterPlan>;

export type PositionState = 'standing' | 'clinch' | 'topControl' | 'bottomControl';

// Loop 9.7: one recorded answer to a prompt. `performance` is clamped to
// [-1, 1] by the engine; 0 is exactly the auto-resolve roll.
export interface PromptInput {
  action: string;
  performance: number;
}

// Side a's recorded answers, keyed by the prompt's 0-based, fight-wide index.
// An input at prompt k never changes any event before prompt k's own event —
// the property that lets the fight re-simulate after every answer.
export type PromptInputs = Record<number, PromptInput>;

// Loop 9.5: a bout's tier sets its round count (balance.tiers).
export type FightTier = 'prelim' | 'main' | 'title';

export interface FightOptions {
  /** Defaults to 'main'. */
  tier?: FightTier;
  /** Fighter id -> round -> plan (round 1 = pre-fight). A round without an
   *  entry keeps the latest earlier plan; no entry at all falls back to
   *  defaultPlanFor(archetype). */
  plans?: Record<string, Record<number, GamePlanId>>;
  /** Side a's recorded answers. */
  prompts?: PromptInputs;
  /** Lab hook: answers a prompt that has no recorded input. A null answer (or
   *  no policy) leaves the plan's default action at performance 0. */
  policy?: (situation: PromptSituation, defaultAction: string) => PromptInput | null;
  /** Side a's corner cut work by round (Loop 9.8). true works the cut at the
   *  start of that round, forgoing the round's instructions; false declines; a
   *  round without an entry follows the automatic rule (level >=
   *  balance.cutWorkAutoLevel). */
  cutWork?: Record<number, boolean>;
}

export type FightEvent =
  | { t: 'strike'; by: string; kind: string; landed: boolean; damage: number; round: number }
  | { t: 'takedown'; by: string; success: boolean; round: number }
  | { t: 'position'; state: PositionState; round: number }
  | { t: 'knockdown'; who: string; round: number }
  | { t: 'submissionAttempt'; by: string; escaped: boolean; round: number }
  | { t: 'cornerCall'; round: number; tacticId: string }
  // Side a's game plan: round 1, and every later round where it changes.
  | { t: 'gamePlan'; round: number; who: string; planId: GamePlanId }
  // A decision exchange both corners took part in (Loop 9.7). index: 0-based
  // and fight-wide — the key a PromptInputs entry uses. action/opponentAction:
  // side a's and side b's actions. played: true only when a recorded input
  // existed for this index. self: side a's state at the moment of the prompt.
  | {
      t: 'prompt';
      round: number;
      index: number;
      situation: PromptSituation;
      action: string;
      opponentAction: string;
      outcome: 'success' | 'fail';
      played: boolean;
      self: { stamina: number; hurt: boolean; cut: number };
    }
  // Loop 9.8. A landed strike opened (or worsened) a cut on `who`; level is the
  // cut's new level, 1..3.
  | { t: 'cut'; round: number; who: string; level: number }
  // The corner worked `who`'s cut at the start of `round`; level is after the work.
  | { t: 'cutWork'; round: number; who: string; level: number }
  | { t: 'roundEnd'; round: number; scoreA: number; scoreB: number; staminaA: number; staminaB: number }
  // Emitted every balance.ticksPerCheck ticks (DESIGN.md §6.6a) — a
  // player-legible "what happened this minute" report over the round's
  // ongoing RoundTape. strikesA/B and controlA/B are the DELTA accumulated
  // since the previous checkEnd (or round start), not the round's running
  // total — this is a read of the tape at a point in time, never a second
  // scoring input. Skipped (not emitted partial) when a round ends before a
  // full check window completes, matching roundEnd's existing behavior on
  // an early finish.
  | {
      t: 'checkEnd';
      round: number;
      check: number; // 1-based, resets each round
      strikesA: number;
      strikesB: number;
      controlA: number;
      controlB: number;
      winner: 'a' | 'b' | 'even';
    }
  | { t: 'finish'; who: string; method: string; round: number };

export interface Scorecard {
  judgeId: string;
  roundScores: { a: number; b: number }[];
}

export type FightMethod = 'KO' | 'TKO' | 'SUB' | 'UD' | 'SD' | 'MD' | 'DRAW';

// Compact, persistable fight outcome. The full event log is discarded after
// playback (DESIGN.md Appendix B) — this is what actually gets saved.
export interface FightSummary {
  seed: string;
  fighterAId: string;
  fighterBId: string;
  winnerId: string | null;
  method: FightMethod;
  endRound: number;
  scorecardTotals: { judgeId: string; a: number; b: number }[];
  // Total knockdowns scored BY each side across the whole fight — the signal
  // ui/portrait/wear.ts needs to tell "took a beating but survived" apart
  // from "won clean," which the other summary fields can't distinguish for a
  // fight that goes to a decision (DESIGN.md §15.4/§16 wear is derived only
  // from FightSummary + condition.injuries, never a persisted wear object).
  knockdownsA: number;
  knockdownsB: number;

  // --- the ledger (§16.5, Loop 7.17) ----------------------------------------
  //
  // "What makes the player remember beating them six fights later." Four
  // compact fields, and every one of them is written by the CAREER, not by the
  // engine — `simulateFight` knows there are two fighters and not which of them
  // the player is, exactly as it does not know the seed it was handed. Both are
  // stamped one layer up, in career/bout.ts.
  //
  // The engine therefore emits empty strings here, the same way it emits
  // `seed: ''`. §2's rule is untouched: no event log, no `Beat[]`, no
  // `WearLayers` is ever persisted — this is what makes remembering a fight
  // affordable without any of them.

  /** The opponent's name, as it read on the night. */
  opponentName: string;
  /** Their `FaceCode`, so the ledger can show the face and not just the name. */
  opponentFaceCode: string;
  opponentNickname: string | null;
  /** The narration line that fired at the bout's highest-salience beat. */
  headline: string;
}

// simulateFight's return value — the engine's public output (DESIGN.md §4.4).
export interface FightResult {
  seed: string;
  winnerId: string | null; // null = draw
  method: FightMethod;
  endRound: number;
  scorecards: Scorecard[]; // one per judge
  events: FightEvent[]; // ordered tick-level log for playback
  summary: FightSummary; // compact, persistable; log is discarded after playback
}
