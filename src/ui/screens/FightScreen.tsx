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
//   career.seed        + activeBout.index  ->  the opponent, and the bout seed
//   activeBout.tactics                     ->  the corner calls already made
//   activeBout.momentOverrides             ->  the moments already played
//   activeBout.roundsRevealed              ->  where a reload resumes
//
// The first two of those are re-DERIVED rather than stored (career/bout.ts),
// which is why a mid-bout save is a few dozen bytes rather than a fighter.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computePillars } from '../../engine';
import type {
  Fighter,
  FightEvent,
  FightResult,
  MomentOverrides,
  MomentPerformance,
  TacticId,
  WeightClass,
} from '../../engine/types';
import { balance, judges } from '../../content';
import { t } from '../../i18n';
import { methodName } from '../../i18n/content';
import { offerQuality } from '../../career/matchmaking';
import { opponentAt, slateRankings } from '../../career/offers';
import { roundsFor, tierFor } from '../../engine';
import { sponsorPurseMultiplier } from '../../career/life';
import { classifyCut, initialCutProgress } from '../../career/weightcut';
import { buildAftermath, runBout, type ActiveBout } from '../../career/bout';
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
import { CornerChoice } from '../components/CornerChoice';
import { MomentBar } from '../components/MomentBar';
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

// Corner choices are precomputed into the bout's `tactics` map (DESIGN.md §6.7 /
// Loop 2.3's recommendation) rather than pausing the engine mid-sim. Re-running
// the bout from the same seed with an updated map reproduces a byte-identical
// event prefix up to the round the choice was made, then diverges from there —
// so replaying it from revealCount 0 is safe and cheap.
//
// Why the prefix is stable: a round-N tactic is only read from round N onward,
// so every roll before round N sees identical inputs and draws the same values
// from the same seeded stream. Note this holds *per round*, not per tick — RNG
// consumption within a round is outcome-dependent (a landed strike draws extra
// values for the significant-strike and finish rolls), so a tactic that changes
// hit rates shifts the stream from that point on. Only ever extend `tactics` at
// rounds that have not been revealed yet.
//
// Player moments (Loop 2.4) ride the same re-simulate mechanism: the engine
// resolves every moment itself (that IS the auto-resolve path), and playing one
// by hand adds a MomentOverrides entry and re-runs. RNG consumption per moment
// is constant, so an override changes the outcome without moving any later
// moment to a different exchange.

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

/** Shallow key/value equality, for deciding whether a save is worth writing. */
function shallowEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => a[key] === b[key]);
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
  // fight — never re-triggered by the corner-call/moment re-simulations
  // below, which only ever touch `result`. Skips itself immediately under
  // prefers-reduced-motion (Walkout.tsx), so the initial value already
  // matches "does not play at all" rather than "plays instantly".
  // §16.2: "resumes at the last completed round". A resumed bout skips the
  // walkout — it already happened, and replaying it would be the game telling
  // the player the fight is starting when they are three rounds in.
  const [showWalkout, setShowWalkout] = useState(
    () => bout.roundsRevealed === 0 && !prefersReducedMotion(),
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

  // Loop 9.12 (ActiveBout v11) will carry the tier on the bout itself. Until
  // then it is the accepted offer's tier, re-derived the way the slate did.
  const boutRounds = useMemo(
    () => roundsFor(tierFor(slateRankings(career.ranking)[bout.slot] ?? null, career.hype)),
    [career.ranking, career.hype, bout.slot],
  );

  // Player input, held here AND written back to the save (§16.2). Local state is
  // what the screen reads; the store copy is what a reload resumes from.
  const [tactics, setTactics] = useState<Record<number, TacticId>>(() => ({ ...bout.tactics }));
  const [momentOverrides, setMomentOverrides] = useState<MomentOverrides>(() => ({ ...bout.momentOverrides }));

  const simulate = useMemo(
    () => (rounds: Record<number, TacticId>, overrides: MomentOverrides) =>
      runBout({
        careerSeed: career.seed,
        index: bout.index,
        player: fighterA,
        opponent: fighterB,
        cutQuality,
        tactics: rounds,
        momentOverrides: overrides,
      }),
    [career.seed, bout.index, fighterA, fighterB, cutQuality],
  );

  const boutSeed = useMemo(
    () => simulate(tactics, momentOverrides).seed,
    // The seed does not depend on the inputs, only on the career and the index —
    // which is the whole point of it. Computed through `simulate` so there is
    // one definition of it rather than two.
    [simulate],
  );

  const [result, setResult] = useState<FightResult>(() => simulate(tactics, momentOverrides).result);
  // §16.6: playback is re-paced from events to BEATS. This is the cursor, and
  // the event cursor below is derived from it — never the other way round, so
  // "all events belonging to a beat reveal together" holds by construction
  // rather than by keeping two counters in step.
  const [revealedBeats, setRevealedBeats] = useState(0);
  // Set once, after `beats` exists, from the round the save recorded. A ref
  // rather than an effect dependency: resuming is a one-time act, and re-running
  // it after a corner-call re-simulation would drag playback backwards.
  const resumedRef = useRef(false);
  const [playing, setPlaying] = useState(true);
  // Moment indices the player has already answered (played or auto-resolved),
  // so a resolved moment doesn't re-prompt when playback continues past it.
  const [handledMoments, setHandledMoments] = useState<Record<number, true>>({});

  const frameRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accumulatorRef = useRef(0);

  // Stage 1 of §16.6, and it needs no content — beats exist whether or not the
  // pool loaded, which is what lets the clock stay beat-paced on the degraded
  // "commentary off, tape on" path.
  const beats = useMemo(() => extractBeats(result), [result]);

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

  // §16.2's resume. Everything in a round the player already watched is behind
  // them: the beats, and the moments inside them — a moment re-prompted after a
  // reload would let them replay a decision the log has already resolved.
  useEffect(() => {
    if (resumedRef.current) return;
    resumedRef.current = true;
    if (bout.roundsRevealed === 0) return;
    const upTo = beats.filter((beat) => beat.round <= bout.roundsRevealed).length;
    setRevealedBeats(upTo);
    const handled: Record<number, true> = {};
    for (const beat of beats.slice(0, upTo)) {
      const event = result.events[beat.throughEvent];
      if (event?.t === 'playerMoment') handled[event.index] = true;
    }
    setHandledMoments(handled);
  }, [beats, bout.roundsRevealed, result]);

  const done = revealedBeats >= beats.length;

  // The next BEAT to be revealed, if it is an unhandled player moment (§7).
  // Offered before it is revealed, since the outcome decides what follows it in
  // the log — the player is choosing, not reading back a result.
  //
  // Keyed off the beat rather than off the event cursor, because the cursor now
  // moves a beat at a time: a moment beat's `throughEvent` IS its playerMoment
  // event, and `moment` is mandatory so the budget can never drop one. Every
  // moment therefore still gets its prompt (tests/playback.spec.ts).
  const pendingMoment = useMemo(() => {
    const next = beats[revealedBeats];
    if (next?.kind !== 'moment') return null;
    const event = result.events[next.throughEvent];
    if (event?.t !== 'playerMoment') return null;
    if (handledMoments[event.index]) return null;
    return { event, at: next.throughEvent };
  }, [beats, revealedBeats, result, handledMoments]);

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
    : // A moment is answered BEFORE its own event is revealed, but everything up
      // to it should already be on screen: the player decides against the state
      // the fight is actually in, not the state it was in at the last narrated
      // beat. Still monotonic — the moment's event index is always past the
      // previous beat's last one.
      pendingMoment !== null
      ? pendingMoment.at
      : revealedBeats === 0
        ? 0
        : beats[revealedBeats - 1].throughEvent + 1;

  /**
   * The last round the player has watched to its end, written back to the save.
   *
   * Derived from the revealed beats rather than counted alongside them, for the
   * same reason the event cursor is: a second counter is a second thing that can
   * disagree. Only rounds that are fully behind the cursor count — the round in
   * progress is not resumable, because a corner call for the round after it has
   * not been offered yet.
   */
  const roundsRevealed = useMemo(() => {
    let last = 0;
    for (const beat of beats.slice(0, revealedBeats)) {
      if (beat.kind === 'roundEnd') last = beat.round;
    }
    return last;
  }, [beats, revealedBeats]);

  useEffect(() => {
    if (!resumedRef.current) return;
    if (
      roundsRevealed === bout.roundsRevealed &&
      shallowEqual(tactics, bout.tactics) &&
      shallowEqual(momentOverrides, bout.momentOverrides)
    ) {
      return;
    }
    updateCareer({
      // `slot` carried through: it identifies WHICH offer was accepted, and
      // dropping it here would re-derive a different opponent on the next
      // render — the fight would change faces mid-bout.
      activeBout: { index: bout.index, slot: bout.slot, tactics, momentOverrides, roundsRevealed },
    });
  }, [roundsRevealed, tactics, momentOverrides, bout, updateCareer]);

  const feedLines: FeedLine[] = useMemo(
    () =>
      (narration ?? []).slice(0, revealedBeats).map((line) => ({
        id: `${line.beatIndex}:${line.lineId}`,
        voice: line.voice,
        text: line.text,
      })),
    [narration, revealedBeats],
  );

  // Pause playback right after revealing a roundEnd for any round before the
  // last, unless fighter A's corner has already picked a tactic for the
  // round that follows it.
  const pendingCornerRound = useMemo(() => {
    if (revealCount === 0 || revealCount > result.events.length) return null;
    const lastRevealed = result.events[revealCount - 1];
    if (lastRevealed?.t !== 'roundEnd') return null;
    if (lastRevealed.round >= boutRounds) return null;
    const nextRound = lastRevealed.round + 1;
    if (tactics[nextRound] !== undefined) return null;
    return nextRound;
  }, [result, revealCount, tactics, boutRounds]);

  const hud = useMemo(
    () => deriveHudState(result.events, revealCount, fighterA.id, fighterB.id),
    [result, revealCount],
  );
  const pillarsA = useMemo(() => computePillars(fighterA.attributes), []);
  const pillarsB = useMemo(() => computePillars(fighterB.attributes), []);

  // §16.7's prompt. Keyed off the round rather than off the result, so a
  // re-simulation triggered by an earlier corner call or a played moment cannot
  // change what the coach is saying about the round now being called — the
  // stream is derived from `boutSeed:corner:round` inside cornerAdvice.
  const advice = useMemo(() => {
    if (pendingCornerRound === null || !narrationPool || !career.coach) return null;
    return cornerAdvice({
      pool: narrationPool,
      temperament: career.coach.temperament,
      acuity: career.coach.acuity,
      fightIQ: fighterA.attributes.fightIQ,
      situation: deriveCornerSituation(
        result.events, revealCount, fighterA.id, fighterB.id, pendingCornerRound,
      ),
      boutSeed,
    });
  }, [pendingCornerRound, narrationPool, career.coach, fighterA, fighterB, result, revealCount, boutSeed]);

  function chooseCornerTactic(tactic: TacticId) {
    if (pendingCornerRound === null) return;
    const nextTactics = { ...tactics, [pendingCornerRound]: tactic };
    setTactics(nextTactics);
    // Same seed + an unchanged tactics prefix reproduces the already-revealed
    // events byte-for-byte — safe to swap the result out from under an
    // in-progress reveal without rewinding what is on screen.
    setResult(simulate(nextTactics, momentOverrides).result);
  }

  // A played moment contributes a performance (-1..+1) that tilts the
  // engine's roll for it, and the fight is re-simulated. Auto-resolve passes
  // performance 0 — identical to the unaided roll already in `result` — so
  // it needs no re-simulation at all (§7's "fair to skip").
  function resolveMoment(index: number, performance: MomentPerformance, played: boolean) {
    setHandledMoments((handled) => ({ ...handled, [index]: true }));
    if (!played || performance === 0) return;

    const nextOverrides: MomentOverrides = { ...momentOverrides, [index]: performance };
    setMomentOverrides(nextOverrides);
    setResult(simulate(tactics, nextOverrides).result);
  }

  // Accepts the engine's outcome for every remaining moment and reveals the
  // rest of the fight. No override is recorded, so `result` already reflects
  // exactly these outcomes — nothing to re-simulate.
  function skipToEnd() {
    const handled: Record<number, true> = { ...handledMoments };
    for (const event of result.events) {
      if (event.t === 'playerMoment') handled[event.index] = true;
    }
    setHandledMoments(handled);
    // §16.6: "Skip to end reveals the remainder without narrating it." The feed
    // is a window on the last three lines, so revealing every beat at once
    // leaves the closing lines on it and skips the rest — which is the same
    // behaviour the tape has always had.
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
    if (done || pendingCornerRound !== null || pendingMoment !== null) return;
    setRevealedBeats((count) => Math.min(beats.length, count + 1));
  }

  // The interval is set by the line CURRENTLY on screen — the one the player is
  // reading — not by the one about to arrive. That is what §16.6's formula
  // measures: how long this line needs before the next may replace it.
  // Loop 8.8: scaled by the player's playback speed (#/settings).
  const currentInterval = beatIntervalFor(feedLines[feedLines.length - 1]?.text) * speedFactor;

  useEffect(() => {
    if (showWalkout || !playing || done || pendingCornerRound !== null || pendingMoment !== null) return;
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
  }, [showWalkout, playing, done, pendingCornerRound, pendingMoment, currentInterval, beats.length, narrationState]);

  // §16.6: "By keyboard: space toggles, -> advances one beat."
  //
  // Both are skipped when the focus is on a control, because space activates a
  // button and the corner prompt and the moment bar are both operated that way.
  // The M6 gate's "full career by keyboard alone" runs through this screen.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== ' ' && event.key !== 'ArrowRight') return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest('button, a, input, select, textarea, summary, [tabindex]')) return;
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
      {narration ? (
        <Plate eyebrow={t('fight.commentary')} corner={false}>
          <CommentaryFeed lines={feedLines} reduceMotion={reduceMotion} />
        </Plate>
      ) : null}

      {/* §15.2: the player is always red, the opponent always blue. The corner
          class is set once per side here and every Meter under it inherits the
          fill — no component below takes a colour. */}
      <div class={styles.corners}>
        <div class="corner-red">
          <Plate eyebrow={hud.rockedA ? t('fight.hurt') : t('fight.corner.red')} corner>
            <FighterIdentity fighter={fighterA} />
            <Meter label={t('fight.health')} value={hud.healthA} tone={healthTone(hud.healthA)} />
            <Meter label={t('fight.stamina')} value={hud.staminaA} />
          </Plate>
        </div>
        <div class="corner-blue">
          <Plate eyebrow={hud.rockedB ? t('fight.hurt') : t('fight.corner.blue')} corner>
            <FighterIdentity fighter={fighterB} />
            <Meter label={t('fight.health')} value={hud.healthB} tone={healthTone(hud.healthB)} />
            <Meter label={t('fight.stamina')} value={hud.staminaB} />
          </Plate>
        </div>
      </div>

      <div class={styles.controls}>
        <Button
          variant="primary"
          onClick={() => setPlaying((p) => !p)}
          disabled={done || pendingCornerRound !== null || pendingMoment !== null}
        >
          {done ? t('fight.finished') : playing ? t('fight.pause') : t('fight.play')}
        </Button>
        {/* Skipping to the end auto-resolves every remaining moment: the
            result already holds the engine's own outcomes for any moment
            without an override, so this is the §7 skip path applied wholesale. */}
        <Button variant="ghost" onClick={skipToEnd} disabled={done}>
          {t('fight.skip')}
        </Button>
      </div>

      {pendingCornerRound !== null && (
        <CornerChoice
          fighterName={fighterA.name}
          nextRound={pendingCornerRound}
          advice={advice}
          coachName={career.coach?.name}
          onChoose={chooseCornerTactic}
        />
      )}

      {pendingMoment !== null && (
        <MomentBar
          kind={pendingMoment.event.kind}
          seed={`${boutSeed}:moment:${pendingMoment.event.index}`}
          onResolve={(performance, played) => resolveMoment(pendingMoment.event.index, performance, played)}
        />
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
    </Screen>
  );
}
