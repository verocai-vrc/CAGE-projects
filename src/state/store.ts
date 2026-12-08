// store.ts — the single Zustand store (DESIGN.md §2: "One store, sliced. Do
// not spin up per-screen stores"). M3 (Loop 3.1) introduces the career slice;
// later loops (camp, matchmaking, progression, life) extend this slice rather
// than adding new stores.

import { create } from 'zustand';
import type { Fighter, FightMethod, FightRecord, FightSummary, Injury, Origin } from '../engine/types';
import { initialLifeBars, type LifeBars } from '../career/life';
import { initialCutProgress } from '../career/weightcut';
// Type-only: career/gym.ts imports CareerState back from here, and `import
// type` erases at compile time, so the cycle never exists at runtime.
import type { Gym, GymMoveOffer } from '../career/gym';
import type { LedgerEntry } from '../career/ledger';
import type { Coach } from '../career/coach';
import type { ActiveBout } from '../career/bout';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import type { Gesture } from '../engine/types';

/**
 * Loop 7.4 (§16.5): kept as an alias so the UI's existing imports do not churn,
 * but there is now exactly one definition of the shape, on `Fighter`
 * (engine/types.ts). `CareerState.record` is gone — `career.player.record` is
 * the single source. Two copies of a fighter's record is a drift bug waiting
 * for a long career, and §16.5 explicitly discards "keep both and test that
 * they agree" as a description of the bug rather than a fix.
 */
export type CareerRecord = FightRecord;

/** The record of a career that has not started. Also what a debuting player
 *  carries into their first bout. */
export const emptyRecord: FightRecord = { wins: 0, losses: 0, draws: 0, noContests: 0 };

export interface CareerState {
  /** DESIGN.md §16.2 — the one string every career-layer draw derives from.
   *  A daily run's is the date; a normal run's is rolled once at career start
   *  (career/seed.ts). Empty only on `initialCareerState`, which has no career
   *  to be reproducible. */
  seed: string;
  player: Fighter | null;
  origin: Origin | null;
  week: number;
  energy: number;
  purse: number;
  hype: number; // 0..100, feeds matchmaking offer quality (DESIGN.md §8.4)
  ranking: number | null; // null = unranked; 1 = champion
  /** Loop 7.8 (§16.8): where the player trains. Set from `origin.mentorGymId`
   *  at career start — the mentor gym is where the player starts — and changed
   *  by a gym move (Loop 7.9). Empty only on `initialCareerState`. */
  gymId: string;
  /** Loop 7.9 (§16.8): the gym itself, once the player has moved to one that
   *  exists in no content file. Anchor gyms resolve from `gymId` alone, so this
   *  stays null for a career that never moves; `career/gym.ts`'s `resolveGym`
   *  is what reads both and is what camp calls. */
  currentGym: Gym | null;
  /** Loop 7.9 (§16.8): the corner. Rolled at career start from the `coach`
   *  stream, replaced by a gym move — the coach belongs to the room. Null only
   *  on `initialCareerState`. */
  coach: Coach | null;
  lifeBars: LifeBars; // DESIGN.md §8.3 — decays weekly (career/life.ts)
  weightCutProgress: number; // 0..100, DESIGN.md §8.2 — camp-long diet/hydration discipline (career/weightcut.ts)
  fightHistory: FightSummary[]; // summaries only — full event logs are never persisted (DESIGN.md §2)
  /**
   * Loop 7.16 (§16.2): the bout the player has accepted and is watching, as its
   * INPUTS — never its output. Null between fights.
   *
   * "Persisting a bout's inputs rather than its output is what lets a mid-fight
   * reload resume: the app re-simulates from the seed and resumes at the last
   * completed round." §2's rule that a `FightResult.events[]` is never persisted
   * is untouched, and this is what makes keeping it affordable.
   */
  activeBout: ActiveBout | null;
  /**
   * Loop 8.4 (§16.3 row 8): the life-event deck's no-repeat key.
   *
   * `drawLifeEvent` has always taken the seen-list as a parameter and returned
   * the next one; nothing ever held it between weeks, which is the mechanical
   * reason a 60-event pool reached a player exactly zero times. This is where
   * it lives now.
   *
   * It is CAREER state, not session state, because §12's "no repeat across a
   * career" is a claim about the whole run: a reload part way through must not
   * hand the player an event they have already answered.
   *
   * Its schema carries `.default([])`, so a v10 envelope — every save written
   * before this loop — loads and backfills an empty list rather than being
   * discarded. An empty seen-list is the exact truth about a career that has
   * never drawn an event, so there is nothing to migrate and no reason to bump
   * `SAVE_VERSION`.
   */
  seenEventIds: string[];
  retired: boolean;
}

export const initialCareerState: CareerState = {
  seed: '',
  player: null,
  origin: null,
  week: 0,
  energy: 0,
  purse: 0,
  hype: 0,
  ranking: null,
  gymId: '',
  currentGym: null,
  coach: null,
  lifeBars: initialLifeBars,
  weightCutProgress: initialCutProgress,
  fightHistory: [],
  activeBout: null,
  seenEventIds: [],
  retired: false,
};

/**
 * What the last bout did to the career, for the aftermath screen (Loop 7.16).
 *
 * SESSION state, not career state — §16.2: "The route is session state and is
 * never persisted." So is this. It is the deltas across one `applyAftermath`
 * call, captured at the moment they are applied because afterwards they are
 * unrecoverable: the career holds the new hype and the new ranking and no
 * memory of the old ones. Reloading on `#/aftermath` therefore lands on the hub
 * rather than on a screen with nothing to report, which is correct — the
 * aftermath is a moment in the run, not a place in it.
 *
 * Loop 8.6 builds the full screen (§16.3); this is the report it reads.
 */
export interface AftermathReport {
  opponentName: string;
  opponentNickname: string | null;
  outcome: 'win' | 'loss' | 'draw';
  method: FightMethod;
  endRound: number;
  /** Paid for this bout, win bonus included. */
  purseEarned: number;
  hypeBefore: number;
  hypeAfter: number;
  rankingBefore: number | null;
  rankingAfter: number | null;
  /** Injuries picked up in this bout, not the whole carried list. */
  injuries: Injury[];
  /**
   * Loop 8.7: career condition either side of the bout (§8.3's wear).
   *
   * A pair rather than a single number, for the same reason hype is a pair: the
   * career holds the value AFTER, and a screen that wanted to report the move
   * would have to invent the half that is already gone. This is the first thing
   * in the game that has ever shown `condition.health` to a player, and it is
   * shown at the moment it moves — a fighter retired on wear should have
   * watched it happen rather than been told about it afterwards.
   */
  healthBefore: number;
  healthAfter: number;
  retired: boolean;
  /**
   * Loop 8.6 (§16.3 row 12): "the ledger entry".
   *
   * The fight that was just filed, read from the player's side — the same
   * `LedgerEntry` the hub and the career card render, so the row the player
   * sees on the aftermath screen is the row that will be in their file forever
   * rather than a second rendering of the same fight that could disagree with
   * it.
   *
   * Captured here rather than recomputed by the screen from `fightHistory`
   * because §16.3 row 12's verify is "no recomputation, no drift": the screen
   * renders what `applyAftermath` produced, at the moment it produced it.
   */
  ledgerEntry: LedgerEntry;
  /**
   * §16.3 row 12's "any gym-move offer".
   *
   * `gymMoveOffer` has existed since Loop 7.9 and — like `generateMatchSlate`
   * before Loop 8.5, and `drawLifeEvent` before 8.4 — has never been called by
   * application code. §16.8: "a gym that does not touch camp does not ship."
   * The move touches camp through `gymId`; what was missing was anywhere for
   * the offer to be made. After a fight is that place: it is the one moment in
   * a career when a fighter has just been paid and has no camp under way.
   *
   * Null on the weeks nobody comes calling, which is most of them.
   */
  gymOffer: GymMoveOffer | null;
}

export interface CageStore {
  career: CareerState;
  setCareer: (career: CareerState) => void;
  updateCareer: (patch: Partial<CareerState>) => void;
  resetCareer: () => void;
  /** §16.2's session state. Never written to localStorage — persist.ts saves
   *  `career` and nothing else, so a field outside it cannot be persisted by
   *  accident. */
  lastAftermath: AftermathReport | null;
  setLastAftermath: (report: AftermathReport | null) => void;
  /** Loop 8.8: player preferences. Their own slice and their own storage key
   *  (state/settings.ts) — never part of `career`, so wiping a save keeps them. */
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Loop 9.16: first-fight gesture tips, remembered per device. */
  markTipSeen: (gesture: Gesture) => void;
  resetTips: () => void;
}

export const useCageStore = create<CageStore>((set) => ({
  career: initialCareerState,
  setCareer: (career) => set({ career }),
  updateCareer: (patch) => set((s) => ({ career: { ...s.career, ...patch } })),
  resetCareer: () => set({ career: initialCareerState, lastAftermath: null }),
  lastAftermath: null,
  setLastAftermath: (lastAftermath) => set({ lastAftermath }),
  settings: DEFAULT_SETTINGS,
  updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
  markTipSeen: (gesture) => set((s) => (s.settings.seenTips.includes(gesture)
    ? s
    : { settings: { ...s.settings, seenTips: [...s.settings.seenTips, gesture] } })),
  resetTips: () => set((s) => ({ settings: { ...s.settings, seenTips: [] } })),
}));
