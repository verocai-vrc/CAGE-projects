// FightScreen.tsx — Loop 2.1: replays a FightResult.events[] log at a
// controllable pace (DESIGN.md §6.7, §7).
//
// Loop 7.16: THE FIXTURE IS GONE. From Loop 2.1 to 7.15 this screen replayed a
// hardcoded matchup at a fixed seed, because the career layer that would supply
// a real one did not exist yet — and then did exist, and resolved its own fights
// headlessly on the hub, printing one sentence. Narration, corner calls and
// player moments were all built on a screen the career never reached.
//
// It now takes the bout the career accepted, and the career takes the result
// back. Everything about which bout that is comes from four fields:
//
//   career.seed + activeBout.index/slot  ->  the opponent, and the bout seed
//   activeBout.plans/tactics/cutWork     ->  the corner's choices so far
//   activeBout.prompts/autoPrompts       ->  the decisions already made
//   activeBout.roundsRevealed            ->  where a reload resumes
//
// The opponent and the seed are re-DERIVED rather than stored (career/bout.ts),
// which is why a mid-bout save is a few dozen bytes rather than a fighter.
//
// Loop 9.14: the saved bout is the ONLY copy of the player's choices. Every one
// is written the moment it is made and the fight is re-simulated from the save,
// so what is on screen and what a reload resumes cannot disagree.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computePillars, defaultPlanFor, effectiveTactic, planById, planIdAt, roundsFor } from '../../engine';
import type {
  Fighter,
  FightEvent,
  FightResult,
  GamePlanId,
  PromptInput,
  TacticId,
  WeightClass,
} from '../../engine/types';
import { balance, judges } from '../../content';
import { t } from '../../i18n';
import { methodName } from '../../i18n/content';
import { offerQuality } from '../../career/matchmaking';
import { opponentAt, opponentStreamIndex, slateRankings } from '../../career/offers';
import { planOptions } from '../../career/plans';
import { careerRng } from '../../career/seed';
import { sponsorPurseMultiplier } from '../../career/life';
import { classifyCut, initialCutProgress } from '../../career/weightcut';
import { boutSeedFor, buildAftermath, runBout, type ActiveBout } from '../../career/bout';
import { headlineFrom, withLedger } from '../../career/ledger';
import { useCageStore, type AftermathReport, type CareerState } from '../../state/store';
import { resolveGym } from '../../career/gym';
import { navigate } from '../../router';
import { HUB_ROUTE } from '../../routes';
import { PlayByPlay } from '../components/PlayByPlay';
import { FighterIdentity } from '../components/FighterIdentity';
import { Meter } from '../components/Meter';
import { Plate } from '../components/Plate';
import { Button } from '../components/Button';
import { StatRadar } from '../components/StatRadar';
import { TaleOfTheTape } from '../components/TaleOfTheTape';
import { Scorecard } from '../components/Scorecard';
import { CornerPanel } from '../components/CornerPanel';
import { PlanPicker } from '../components/PlanPicker';
import { PromptPanel } from '../components/PromptPanel';
import {
  cutLevelAt, pendingCorner, pendingPlan, pendingPrompt, skipToEnd, watchedRounds,
  withAutoCorner, withAutoPrompt, withCutWork, withPlan, withPromptAnswer, withTactic,
} from '../../fight/pending';
import { resumeBeat } from '../../fight/resume';
import { Screen } from '../components/Screen';
import { Walkout, prefersReducedMotion } from '../components/Walkout';
import { cornerAdvice, type CornerSituation } from '../../narration/corner';
import { extractBeats } from '../../narration/beats';
import { narrateBeats, type FighterView } from '../../narration/select';
import { loadNarration } from '../../content/narration';
import { SPEED_FACTOR } from '../../state/settings';
import type { NarrationLine } from '../../narration/types';
import { CommentaryFeed, MS_PER_CHARACTER, type FeedLine } from '../components/CommentaryFeed';
import styles from './FightScreen.module.css';

const pillarAxes = () => [
  t('reveal.axis.striking'),
  t('reveal.axis.grappling'),
  t('reveal.axis.durability'),
  t('reveal.axis.mind'),
];

/**
 * §16.6's beat clock: `beatInterval = min(2600ms, 700ms + 26ms x line.length)`.
 *
 * "When a beat would arrive faster than its line can be read, it cannot" — the
 * clock is beat-driven, so events never outrun the prose. The 700ms floor is
 * the pause between lines and the 26ms/character term is the reading time; the
 * 2600ms cap is what pre-empts a very long line, which then snaps to complete
 * as it becomes history (CommentaryFeed).
 */
export const BEAT_INTERVAL_CAP_MS = 2600;
export const BEAT_INTERVAL_FLOOR_MS = 700;

export function beatIntervalFor(text: string | undefined): number {
  return Math.min(
    BEAT_INTERVAL_CAP_MS,
    BEAT_INTERVAL_FLOOR_MS + MS_PER_CHARACTER * (text?.length ?? 0),
  );
}

/**
 * What narration knows about the fixture fighters.
 *
 * Gyms are named because §16.6's pools carry `needsGym` lines and a fight night
 * where they can never fire is a thinner broadcast than the content pays for.
 * Loop 7.16 reads all of this off the career instead.
 */
function viewOf(fighter: Fighter, gym: string | null): FighterView {
  const { wins, losses, draws } = fighter.record;
  return { name: fighter.name, nickname: fighter.nickname, gym, record: `${wins}-${losses}-${draws}` };
}

/**
 * The opponent the player accepted, re-derived (§16.3 rows 9-10).
 *
 * Loop 8.5: the draw moved from `(seed, 'opponent', index)` to offers.ts's
 * `(index, slot)` addressing, because bout N now has six candidate opponents
 * rather than one. The arithmetic deliberately is NOT repeated here — a second
 * copy of it would let the opponent the player scouted and the opponent they
 * fight drift apart silently, and only for some slots.
 *
 * Still re-derived rather than stored, and for the reason it always was:
 * §16.2's streams are addressed by (purpose, index), so a reload re-derives
 * this one opponent without generating the five beside them.
 */
function opponentFor(
  careerSeed: string, index: number, slot: number,
  weightClass: WeightClass, ranking: number | null,
): Fighter {
  return opponentAt(careerSeed, index, slot, weightClass, ranking);
}

// Choices are precomputed into the saved bout's inputs (DESIGN.md §6.7 / Loop
// 2.3's recommendation) rather than pausing the engine mid-sim. Re-running the
// bout from the same seed with one more input reproduces a byte-identical event
// prefix up to the point of that choice, then diverges from there.
//
// Why the prefix is stable: a round-N tactic, plan or cut instruction is only
// read from round N onward, and a prompt's answer only inside its own exchange,
// so every roll before it sees identical inputs. Only ever add inputs at points
// that have not been revealed yet — the one exception, the pre-fight plan, is
// asked before the first beat is shown.
//
// An unanswered prompt plays the game plan's default action at performance 0.
// That IS the auto-resolve path, so "Automático" records the choice without
// changing the fight.

/** The headline of the result plate: who won and how, or that nobody did. */
function resultTitle(result: FightResult, a: Fighter, b: Fighter): string {
  if (!result.winnerId) return t('fight.draw');
  const name = result.winnerId === a.id ? a.name : b.name;
  return t('fight.wins', { name, method: methodName(result.method) });
}

interface HudState {
  healthA: number;
  healthB: number;
  staminaA: number;
  staminaB: number;
  /** Hurt *in the round currently on screen* — cleared at the round break.
   *  Not "has ever been hurt": see deriveHudState. */
  rockedA: boolean;
  rockedB: boolean;
  roundsScored: number; // count of revealed roundEnd events
}

// Pure derivation from the revealed slice of the event log — the HUD never
// tracks its own running totals, so it can never drift from what's on
// screen in the play-by-play (DESIGN.md §2: UI replays the event log).
export function deriveHudState(events: FightEvent[], revealCount: number, aId: string, bId: string): HudState {
  const state: HudState = {
    healthA: 100,
    healthB: 100,
    staminaA: 100,
    staminaB: 100,
    rockedA: false,
    rockedB: false,
    roundsScored: 0,
  };

  for (let i = 0; i < revealCount; i++) {
    const event = events[i];
    if (event.t === 'strike') {
      if (event.by === aId) state.healthB = Math.max(0, state.healthB - event.damage);
      else if (event.by === bId) state.healthA = Math.max(0, state.healthA - event.damage);
    } else if (event.t === 'knockdown') {
      if (event.who === aId) state.rockedA = true;
      else if (event.who === bId) state.rockedB = true;
    } else if (event.t === 'roundEnd') {
      state.staminaA = event.staminaA;
      state.staminaB = event.staminaB;
      state.roundsScored += 1;
      // Loop 7.2: the round break is the recovery. Before the damage re-tune
      // `knockdown` never fired, so nobody noticed that "Hurt" latched on for
      // the rest of the bout once it did — a fighter rocked in round 1 read as
      // hurt while comfortably winning round 3. The lasting cost of that
      // knockdown is carried by the health meter, which does not recover; the
      // eyebrow is the transient "they're hurt right now".
      state.rockedA = false;
      state.rockedB = false;
    }
  }

  return state;
}

// §15.2's amber is "rocked, gassed, injured". Read off the health level rather
// than off the transient `rocked` flag, so a fighter who took a knockdown in
// round 1 and is still at 30 health in round 3 keeps an amber bar after the
// "Hurt" eyebrow has cleared. The threshold is the same one the engine crosses
// to emit `knockdown`, so the bar turns amber on exactly that event.
export function healthTone(health: number): 'default' | 'warn' {
  return health <= balance.knockdownHealthThreshold ? 'warn' : 'default';
}

/**
 * The state §16.7's corner is talking into, derived from the revealed slice of
 * the log — never tracked separately, for the same reason the HUD is not: a
 * second running total is a second thing that can disagree with what is on
 * screen.
 *
 * The fields match `corner` beat facts exactly (narration/beats.ts), so the
 * corner pool's predicates mean the same thing on a live card as they do when
 * the bout is replayed and narrated. Everything is from the player's point of
 * view; the player is fighter A.
 *
 * `hurt`/`opponentHurt` read the round that just ENDED, which is the one the
 * coach is reacting to.
 */
export function deriveCornerSituation(
  events: FightEvent[],
  revealCount: number,
  aId: string,
  bId: string,
  nextRound: number,
): CornerSituation {
  let scoreA = 0;
  let scoreB = 0;
  let staminaA = 100;
  let knockdownsThisRound = { a: 0, b: 0 };
  let knockdownsLastRound = { a: 0, b: 0 };

  for (let i = 0; i < revealCount && i < events.length; i++) {
    const event = events[i];
    if (event.t === 'knockdown') {
      if (event.who === aId) knockdownsThisRound.a++;
      else if (event.who === bId) knockdownsThisRound.b++;
    } else if (event.t === 'roundEnd') {
      scoreA = event.scoreA;
      scoreB = event.scoreB;
      staminaA = event.staminaA;
      knockdownsLastRound = knockdownsThisRound;
      knockdownsThisRound = { a: 0, b: 0 };
    }
  }

  const leader: 'a' | 'b' | 'even' = scoreA > scoreB ? 'a' : scoreB > scoreA ? 'b' : 'even';
  return {
    round: nextRound,
    leader,
    ahead: leader === 'a',
    behind: leader === 'b',
    decisive: Math.abs(scoreA - scoreB) >= 2,
    tired: staminaA <= 40,
    hurt: knockdownsLastRound.a > 0,
    opponentHurt: knockdownsLastRound.b > 0,
  };
}

export function FightScreen() {
  const career = useCageStore((state) => state.career);
  const setCareer = useCageStore((state) => state.setCareer);
  const updateCareer = useCageStore((state) => state.updateCareer);
  const setLastAftermath = useCageStore((state) => state.setLastAftermath);

  const { player, activeBout } = career;

  // Loop 8.1 (§16.3): the redirect this screen used to own is gone —
  // `resolveRoute` makes `#/fight` illegal without an `activeBout` and never
  // routes here without one. The race the old guard existed for moved with it,
  // to `useResolvedRoute` in app.tsx, which answers it the same way.
  //
  // The branch stays as the empty state, and as the type narrowing `Bout` needs.
  // It carries a link because §16.3 gives every screen a way out — fight night's
  // "no back path by design" is about a bout in progress, and there is no bout.
  if (!player || !activeBout) {
    return (
      <Screen register="broadcast" id="fight-screen" title={t('fight.title')}>
        <Plate eyebrow={t('fight.empty.eyebrow')} title={t('fight.empty.title')}>
          <p>{t('fight.empty.body')}</p>
          <a href={`#${HUB_ROUTE}`}><Button variant="primary">{t('common.backToFile')}</Button></a>
        </Plate>
      </Screen>
    );
  }

  return <Bout career={career} player={player} bout={activeBout}
    setCareer={setCareer} updateCareer={updateCareer} setLastAftermath={setLastAftermath} />;
}

interface BoutProps {
  career: CareerState;
  player: Fighter;
  bout: ActiveBout;
  setCareer: (career: CareerState) => void;
  updateCareer: (patch: Partial<CareerState>) => void;
  setLastAftermath: (report: AftermathReport | null) => void;
}

/**
 * Fight night, with a bout to show.
 *
 * Split from `FightScreen` so every hook below can assume a player and a bout
 * exist. The alternative — hooks guarded by early returns — is the rule of
 * hooks violated in the one place it is hardest to notice, on a screen with a
 * requestAnimationFrame loop in it.
 */
function Bout({ career, player, bout, setCareer, updateCareer, setLastAftermath }: BoutProps) {
  const fighterA = player;
  const fighterB = useMemo(
    // `career.ranking` is safe to read here even though the slate was built
    // before the bout: ranking only moves in `applyAftermath`, which clears
    // `activeBout` in the same write, so no bout can outlive the ranking that
    // shaped its slate.
    () => opponentFor(
      career.seed, bout.index, bout.slot, player.weightClass,
      slateRankings(career.ranking)[bout.slot] ?? null,
    ),
    [career.seed, bout.index, bout.slot, player.weightClass, career.ranking],
  );
  // §16.6's `needsGym` lines. The player's gym is real career state; the
  // opponent has none until Loop 8.5's scouting gives them one, and a fighter
  // with no gym simply never fires a gym line (slots.ts's canFill).
  const gymName = useMemo(
    () => resolveGym(career).name,
    [career],
  );
  // The walkout (§15.7) plays once per mount of this screen — i.e. once per
  // fight — never re-triggered by the corner-call/prompt re-simulations
  // below, which only ever touch `result`. Skips itself immediately under
  // prefers-reduced-motion (Walkout.tsx), so the initial value already
  // matches "does not play at all" rather than "plays instantly".
  // A resumed bout skips the walkout — it already happened, and replaying it
  // would be the game telling the player the fight is starting when they are
  // three rounds in. A bout with no game plan yet has not started.
  const [showWalkout, setShowWalkout] = useState(
    () => pendingPlan(bout) && bout.roundsRevealed === 0 && !prefersReducedMotion(),
  );
  // §16.6: the tape is off by default. It opens itself only on the degraded
  // path, where it is the only surface left describing the fight.
  // Loop 8.8: commentary off is §16.6's degraded path chosen on purpose —
  // "commentary off, tape on" — so it takes the same branch a failed fetch does
  // rather than a third one. Read once per mount: settings are not reachable
  // from inside a bout (fight night has no back path), so it cannot change.
  const [commentaryOn] = useState(() => useCageStore.getState().settings.commentary);
  const speedFactor = useCageStore((s) => SPEED_FACTOR[s.settings.speed]);
  const [tapeOpen, setTapeOpen] = useState(!commentaryOn);
  // Read once per mount, the same call the walkout gates on. §16.6 asks for
  // whole-line reveal under reduce; the beat clock itself does not change,
  // because pacing is readability, not motion.
  const reduceMotion = useMemo(() => prefersReducedMotion(), []);

  // §16.6's lazy chunk. Fight night is the entry point that pays for it, and the
  // failure path is "commentary off, tape on" — here that means the corner
  // prompt falls back to plain cards with honest chips, never a blocked prompt.
  const [narrationPool, setNarrationPool] = useState<readonly NarrationLine[] | null>(null);
  // 'loading' is a real third state, not a synonym for "no pool": the beat clock
  // waits on it. Treating in-flight as failed opened the tape on every load and
  // — because <details> reports its own state back through onToggle — latched it
  // open once the pool arrived. It also raced beats past at the floor interval
  // for as long as the fetch took, since an unnarrated beat has no line to time.
  const [narrationState, setNarrationState] = useState<'loading' | 'ready' | 'failed'>(commentaryOn ? 'loading' : 'failed');
  useEffect(() => {
    // Commentary off: never fetch the pool. The tape is already open.
    if (!commentaryOn) return;
    let live = true;
    loadNarration().then(
      (lines) => { if (!live) return; setNarrationPool(lines); setNarrationState('ready'); },
      () => {
        if (!live) return;
        // §16.6's degraded path: commentary off, tape on. The tape is opened
        // here rather than derived from the pool being absent, so the player
        // keeps control of it the moment they touch it.
        setNarrationState('failed');
        setTapeOpen(true);
      },
    );
    return () => { live = false; };
  }, []);

  // The cut is fixed for the bout by the camp that preceded it, and the offer by
  // the ranking and hype the player accepted it at. Neither changes until the
  // aftermath is applied, which is why neither is persisted (career/bout.ts).
  const cutQuality = useMemo(
    () => classifyCut(career.weightCutProgress, balance),
    [career.weightCutProgress],
  );
  const offer = useMemo(
    () => offerQuality(career.ranking, career.hype, balance, sponsorPurseMultiplier(career.lifeBars)),
    [career.ranking, career.hype, career.lifeBars],
  );

  // The tier was fixed when the offer was accepted and is saved on the bout.
  const boutTier = bout.tier;
  const boutRounds = roundsFor(boutTier);

  const boutSeed = boutSeedFor(career.seed, bout.index);
  const result: FightResult = useMemo(
    () =>
      runBout({
        careerSeed: career.seed,
        index: bout.index,
        player: fighterA,
        opponent: fighterB,
        cutQuality,
        tier: boutTier,
        plans: bout.plans,
        tactics: bout.tactics,
        cutWork: bout.cutWork,
        prompts: bout.prompts,
      }).result,
    [career.seed, bout.index, bout.plans, bout.tactics, bout.cutWork, bout.prompts,
      fighterA, fighterB, cutQuality, boutTier],
  );

  // Stage 1 of §16.6, and it needs no content — beats exist whether or not the
  // pool loaded, which is what lets the clock stay beat-paced on the degraded
  // "commentary off, tape on" path.
  const beats = useMemo(() => extractBeats(result, boutTier), [result, boutTier]);

  // §16.6: playback is re-paced from events to BEATS. This is the cursor, and
  // the event cursor below is derived from it — never the other way round, so
  // "all events belonging to a beat reveal together" holds by construction
  // rather than by keeping two counters in step. A reload starts where the save
  // says the player had got to.
  const [revealedBeats, setRevealedBeats] = useState(() => resumeBeat(beats, bout, result.events));
  const [playing, setPlaying] = useState(true);

  const frameRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accumulatorRef = useRef(0);

  // Stage 2. Re-derived on every re-simulation, and the already-displayed prefix
  // is provably unchanged (§16.6's independent stream + one draw per beat), so
  // the feed never rewrites its own history when a corner call lands.
  const narration = useMemo(() => {
    if (!narrationPool) return null;
    return narrateBeats(beats, narrationPool, {
      boutSeed,
      a: viewOf(fighterA, gymName),
      b: viewOf(fighterB, null),
      // Absent when the career has no coach — a predicate over a fact that is
      // not there simply does not match (select.ts), so the corner narrates
      // from the unconditional line rather than from nothing.
      facts: career.coach ? { temperament: career.coach.temperament } : undefined,
    });
  }, [beats, narrationPool, boutSeed, fighterA, fighterB, gymName, career.coach]);

  const done = revealedBeats >= beats.length;

  /**
   * The event cursor, derived: everything up to and including the last revealed
   * beat's final event.
   *
   * Events between one beat and the next belong to beats the per-round budget
   * dropped — they are never narrated but they still reveal here, so the tape
   * and the HUD stay complete.
   */
  const revealCount = done
    ? result.events.length
    : revealedBeats === 0
      ? 0
      : beats[revealedBeats - 1].throughEvent + 1;

  /**
   * Write one change to the saved bout. Read from the store rather than from
   * props so two writes in one frame cannot overwrite each other.
   */
  function record(change: (current: ActiveBout) => ActiveBout) {
    const current = useCageStore.getState().career.activeBout;
    if (!current) return;
    const next = change(current);
    if (next !== current) updateCareer({ activeBout: next });
  }

  // Derived from the revealed beats rather than counted alongside them, for the
  // same reason the event cursor is. It only ever moves forward.
  const watched = watchedRounds(beats, revealedBeats, result.endRound);
  useEffect(() => {
    if (watched > bout.roundsRevealed) record((current) => ({ ...current, roundsRevealed: watched }));
  }, [watched]);

  const feedLines: FeedLine[] = useMemo(
    () =>
      (narration ?? []).slice(0, revealedBeats).map((line) => ({
        id: `${line.beatIndex}:${line.lineId}`,
        voice: line.voice,
        text: line.text,
      })),
    [narration, revealedBeats],
  );

  // What fight night is waiting on, one thing at a time: the pre-fight plan,
  // the corner between rounds, or the decision the last line just set up.
  const planPending = pendingPlan(bout) && !done;
  const cornerRound = planPending ? null : pendingCorner(result.events, revealCount, bout, boutRounds);
  const promptIndex = planPending || cornerRound !== null || revealedBeats === 0
    ? null
    : pendingPrompt(beats, revealedBeats - 1, result.events, bout);
  const prompt = result.events.find(
    (event): event is Extract<FightEvent, { t: 'prompt' }> => event.t === 'prompt' && event.index === promptIndex,
  );
  const waiting = planPending || cornerRound !== null || prompt !== undefined;
  const sheetOpen = waiting && !showWalkout;
  // Mid-fight the sheet takes the bottom of a phone, so the corners above it
  // shrink to a name and two bars, side by side, and the feed to the line that
  // set the decision up.
  const compact = sheetOpen && !planPending;

  const hud = useMemo(
    () => deriveHudState(result.events, revealCount, fighterA.id, fighterB.id),
    [result, revealCount],
  );
  const pillarsA = useMemo(() => computePillars(fighterA.attributes), []);
  const pillarsB = useMemo(() => computePillars(fighterB.attributes), []);

  // The reason a plan is recommended comes from the same read of the opponent
  // the scout screen showed, true or false.
  const plans = useMemo(
    () => planOptions(
      fighterA, fighterB,
      careerRng(`${career.seed}:scout`, 'opponent', opponentStreamIndex(bout.index, bout.slot)),
    ),
    [career.seed, bout.index, bout.slot, fighterA, fighterB],
  );
  const defaultPlan: GamePlanId = defaultPlanFor(fighterA.archetype);

  // §16.7's prompt. Keyed off the round rather than off the result, so a
  // re-simulation triggered by an earlier choice cannot change what the coach is
  // saying about the round now being called — the stream is derived from
  // `boutSeed:corner:round` inside cornerAdvice. Which tactic is pushed does not
  // depend on the line pool, only the coach's words do.
  const advice = useMemo(() => {
    if (cornerRound === null || !career.coach) return null;
    return cornerAdvice({
      pool: narrationPool ?? [],
      temperament: career.coach.temperament,
      acuity: career.coach.acuity,
      fightIQ: fighterA.attributes.fightIQ,
      situation: deriveCornerSituation(
        result.events, revealCount, fighterA.id, fighterB.id, cornerRound,
      ),
      boutSeed,
    });
  }, [cornerRound, narrationPool, career.coach, fighterA, fighterB, result, revealCount, boutSeed]);

  const cornerPlan = cornerRound === null
    ? defaultPlan
    : planIdAt(bout.plans, cornerRound, fighterA.archetype);
  const autoTactic: TacticId = advice?.recommended
    ?? effectiveTactic({}, fighterA.id, cornerRound ?? 1, planById(cornerPlan));

  /** A decision was made: save it and show what came of it at once. */
  function settlePrompt(change: (current: ActiveBout) => ActiveBout) {
    record(change);
    setRevealedBeats((count) => count + 1);
  }

  function skip() {
    // §16.6: "Skip to end reveals the remainder without narrating it." Every
    // decision still open is left to the automatic rule, which is what the
    // result already holds.
    record((current) => skipToEnd(current, result.events, defaultPlan));
    setRevealedBeats(beats.length);
  }

  /**
   * The bout is over: apply it to the career and hand the player to `#/aftermath`.
   *
   * This is the half of the join the hub used to do headlessly, and it happens
   * exactly once — `activeBout` is cleared in the same write, so a second call
   * (a double click, a re-render) finds no bout and the screen has already
   * redirected. The deltas go to session state because they are unrecoverable
   * afterwards: the career holds the new hype and no memory of the old one.
   */
  function finishBout() {
    // §16.5's ledger, stamped from the narration the player actually read. On
    // the degraded path (§16.6, pool failed to load) the headline is empty and
    // the entry still records who it was and what happened.
    const filed = withLedger(result, {
      opponent: fighterB,
      headline: narration ? headlineFrom(beats, narration) : '',
    });
    // Loop 8.6: the whole of the aftermath is one pure call now
    // (`career/bout.ts`). It used to be fifteen lines here, which made §16.3
    // row 12's "no recomputation, no drift" untestable — a test could only
    // recompute the same values beside this handler and assert they agreed with
    // themselves. Sabotaging the ledger line left the suite green; that is the
    // failure mode Loop 8.5 named, and this is the structural fix for it.
    const { career: after, report } = buildAftermath(
      { career, player: fighterA, opponent: fighterB, result: filed, offer, index: bout.index },
      balance,
    );
    setLastAftermath(report);

    setCareer({
      ...after,
      // `retired` is already folded into `after` by `buildAftermath` — the two
      // used to be set separately here, which is one more chance for the career
      // written and the report shown to disagree about whether the run is over.
      // The cut is a single-use camp-long resource — consumed on fight night,
      // and discipline has to be rebuilt from scratch for the next one.
      weightCutProgress: initialCutProgress,
      activeBout: null,
    });
    navigate('/aftermath');
  }

  /** One beat forward, honouring the two things that must interrupt playback. */
  function advanceOneBeat() {
    if (done || waiting) return;
    setRevealedBeats((count) => Math.min(beats.length, count + 1));
  }

  // The interval is set by the line CURRENTLY on screen — the one the player is
  // reading — not by the one about to arrive. That is what §16.6's formula
  // measures: how long this line needs before the next may replace it.
  // Loop 8.8: scaled by the player's playback speed (#/settings).
  const currentInterval = beatIntervalFor(feedLines[feedLines.length - 1]?.text) * speedFactor;

  useEffect(() => {
    if (showWalkout || !playing || done || waiting) return;
    // Beats have no lines yet, so they would have no durations either. §16.6's
    // load "completes before the walkout" in the normal case; this is what makes
    // that true rather than merely likely.
    if (narrationState === 'loading') return;

    function tick(ts: number) {
      if (lastTsRef.current === null) lastTsRef.current = ts;
      accumulatorRef.current += ts - lastTsRef.current;
      lastTsRef.current = ts;

      // One beat per interval, never a batch: a slow frame must not skip a beat,
      // because a skipped beat is a line the player never read and a HUD jump
      // with nothing on screen to explain it.
      if (accumulatorRef.current >= currentInterval) {
        accumulatorRef.current = 0;
        setRevealedBeats((count) => Math.min(beats.length, count + 1));
      }
      frameRef.current = requestAnimationFrame(tick);
    }

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      lastTsRef.current = null;
    };
  }, [showWalkout, playing, done, waiting, currentInterval, beats.length, narrationState]);

  // A decision takes the bottom of the screen: bring the line that set it up,
  // and both corners, into what is left. The pre-fight plan stays at the top,
  // where the tale of the tape is.
  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (compact) stageRef.current?.scrollIntoView({ block: 'start' });
  }, [compact, promptIndex, cornerRound]);

  // A thumb or a key still hammering when a gesture resolves must not go on to
  // pause the fight.
  const sheetClosedAtRef = useRef(-Infinity);
  useEffect(() => {
    if (!sheetOpen) return;
    return () => { sheetClosedAtRef.current = performance.now(); };
  }, [sheetOpen]);

  // §16.6: "By keyboard: space toggles, -> advances one beat."
  //
  // Both are off while a panel is open, and skipped when the focus is on a
  // control, because space activates a button.
  // The M6 gate's "full career by keyboard alone" runs through this screen.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== ' ' && event.key !== 'ArrowRight') return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest('button, a, input, select, textarea, summary, [tabindex]')) return;
      if (waiting || event.repeat || performance.now() - sheetClosedAtRef.current < 600) return;
      event.preventDefault();
      if (event.key === ' ') setPlaying((p) => !p);
      else advanceOneBeat();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const cornerOf: Record<string, 'red' | 'blue'> = {
    [fighterA.id]: 'red',
    [fighterB.id]: 'blue',
  };

  return (
    <Screen register="broadcast" id="fight-screen" eyebrow={t('fight.eyebrow', { a: fighterA.name, b: fighterB.name })} title={t('fight.title')} plate="cage">

      {showWalkout && (
        <Walkout
          fighterA={fighterA}
          fighterB={fighterB}
          pillarsA={pillarsA}
          pillarsB={pillarsB}
          onDone={() => setShowWalkout(false)}
        />
      )}

      <TaleOfTheTape fighterA={fighterA} fighterB={fighterB} pillarsA={pillarsA} pillarsB={pillarsB} />

      <Plate eyebrow={t('fight.spread')}>
        <StatRadar
          axes={pillarAxes()}
          series={[
            { name: fighterA.name, corner: 'red', values: [pillarsA.striking, pillarsA.grappling, pillarsA.durability, pillarsA.mind] },
            { name: fighterB.name, corner: 'blue', values: [pillarsB.striking, pillarsB.grappling, pillarsB.durability, pillarsB.mind] },
          ]}
        />
      </Plate>

      {/* §16.6's focal element. Above the HUD rather than beside it: the line and
          the bars describe the same moment, and reading down from one to the
          other is how a viewer checks that they agree.

          Absent only when the lazy pool failed to load — "commentary off, tape
          on" (§16.6). The tape is then opened by default, since it becomes the
          only surface telling the player what happened. */}
      <div ref={stageRef}>
      {narration ? (
        <Plate eyebrow={compact ? undefined : t('fight.commentary')} corner={false}>
          <CommentaryFeed lines={compact ? feedLines.slice(-1) : feedLines} reduceMotion={reduceMotion} />
        </Plate>
      ) : null}

      {/* §15.2: the player is always red, the opponent always blue. The corner
          class is set once per side here and every Meter under it inherits the
          fill — no component below takes a colour. */}
      <div class={compact ? `${styles.corners} ${styles.compact}` : styles.corners}>
        <div class="corner-red">
          <Plate eyebrow={hud.rockedA ? t('fight.hurt') : t('fight.corner.red')} corner>
            {compact ? <p class={styles.name}>{fighterA.name}</p> : <FighterIdentity fighter={fighterA} />}
            <Meter label={t('fight.health')} value={hud.healthA} tone={healthTone(hud.healthA)} />
            <Meter label={t('fight.stamina')} value={hud.staminaA} />
          </Plate>
        </div>
        <div class="corner-blue">
          <Plate eyebrow={hud.rockedB ? t('fight.hurt') : t('fight.corner.blue')} corner>
            {compact ? <p class={styles.name}>{fighterB.name}</p> : <FighterIdentity fighter={fighterB} />}
            <Meter label={t('fight.health')} value={hud.healthB} tone={healthTone(hud.healthB)} />
            <Meter label={t('fight.stamina')} value={hud.staminaB} />
          </Plate>
        </div>
      </div>

      </div>

      {/* An open panel carries its own "Pular para o fim". */}
      {!sheetOpen && (
        <div class={styles.controls}>
          <Button variant="primary" onClick={() => setPlaying((p) => !p)} disabled={done}>
            {done ? t('fight.finished') : playing ? t('fight.pause') : t('fight.play')}
          </Button>
          <Button variant="ghost" onClick={skip} disabled={done}>
            {t('fight.skip')}
          </Button>
        </div>
      )}

      {/* §16.6: "The mechanical PlayByPlay log becomes 'the tape' — collapsible,
          mono, off by default, and still the surface that proves HUD and log
          agree (Loop 6.8's audit)."

          A <details> rather than a button and a flag: it is keyboard-operable
          and screen-reader-labelled with nothing added, and while it is closed
          the browser renders none of its children — which is most of §15.9's
          node budget on this screen handed back. */}
      <details
        class={styles.tape}
        open={tapeOpen}
        onToggle={(event) => setTapeOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
        <summary class={styles.tapeSummary}>{t('fight.tape')}</summary>
        <PlayByPlay
          events={result.events}
          revealCount={revealCount}
          fighterNames={{ [fighterA.id]: fighterA.name, [fighterB.id]: fighterB.name }}
          cornerOf={cornerOf}
        />
      </details>

      <Scorecard
        scorecards={result.scorecards}
        judges={judges}
        roundsScored={hud.roundsScored}
        fighterAName={fighterA.name}
        fighterBName={fighterB.name}
      />

      {done && (
        <Plate
          title={resultTitle(result, fighterA, fighterB)}
          eyebrow={t('fight.round', { n: result.endRound })}
        >
          {/* Fight night has no back path by design (§16.3) — the only way out
              of a bout is through its result, which is what makes the aftermath
              unskippable rather than merely available. */}
          <Button variant="primary" onClick={finishBout}>{t('fight.result')}</Button>
        </Plate>
      )}

      {/* Room to scroll everything clear of the sheet. */}
      {sheetOpen && <div class={styles.sheetSpacer} aria-hidden="true" />}

      {sheetOpen && planPending && (
        <PlanPicker
          options={plans}
          defaultPlan={defaultPlan}
          onChoose={(plan) => record((current) => withPlan(current, 1, plan))}
          onSkip={skip}
        />
      )}

      {sheetOpen && prompt && (
        <PromptPanel
          key={prompt.index}
          prompt={prompt}
          player={fighterA.attributes}
          opponent={fighterB.attributes}
          boutSeed={boutSeed}
          firstTime={false}
          onResolve={(input: PromptInput) => settlePrompt((current) => withPromptAnswer(current, prompt.index, input))}
          onAuto={() => settlePrompt((current) => withAutoPrompt(current, prompt.index))}
          onSkip={skip}
        />
      )}

      {sheetOpen && cornerRound !== null && (
        <CornerPanel
          key={cornerRound}
          fighterName={fighterA.name}
          round={cornerRound}
          advice={advice}
          coachName={career.coach?.name}
          cutLevel={cutLevelAt(result.events, revealCount, fighterA.id)}
          plan={cornerPlan}
          autoTactic={autoTactic}
          onTactic={(tactic) => record((current) =>
            withTactic(current, cornerRound, tactic, cutLevelAt(result.events, revealCount, fighterA.id)))}
          onWorkCut={() => record((current) => withCutWork(current, cornerRound))}
          onPlan={(plan) => record((current) => withPlan(current, cornerRound, plan))}
          onAuto={() => record((current) => withAutoCorner(current, cornerRound, autoTactic))}
          onSkip={skip}
        />
      )}
    </Screen>
  );
}
