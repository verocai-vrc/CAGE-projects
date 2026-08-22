// FightScreen.tsx — Loop 2.1: replays a FightResult.events[] log at a
// controllable pace (DESIGN.md §6.7, §7). The fixture fighters + seed here
// match the Loop 1.7 determinism test (tests/fight.spec.ts) — a known-good,
// provably deterministic FightResult — since the career layer that will
// supply a real matchup doesn't exist until M3.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { computePillars, simulateFight } from '../../engine';
import { mulberry32 } from '../../engine/rng';
import type {
  Fighter,
  FightRecord,
  FightEvent,
  FightResult,
  MomentOverrides,
  MomentPerformance,
  Tactics,
  TacticId,
} from '../../engine/types';
import { archetypes, balance, judges } from '../../content';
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
import { faceFromSeed, serializeFaceCode } from '../portrait/faceCode';
import { generateCoach } from '../../career/coach';
import { cornerAdvice, type CornerSituation } from '../../narration/corner';
import { extractBeats } from '../../narration/beats';
import { narrateBeats, type FighterView } from '../../narration/select';
import { loadNarration } from '../../content/narration';
import type { NarrationLine } from '../../narration/types';
import { CommentaryFeed, MS_PER_CHARACTER, type FeedLine } from '../components/CommentaryFeed';
import styles from './FightScreen.module.css';

const FIXTURE_SEED = 2026;
const PILLAR_AXES = ['Striking', 'Grappling', 'Durability', 'Mind'] as const;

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
function viewOf(fighter: Fighter, gym: string): FighterView {
  const { wins, losses, draws } = fighter.record;
  return { name: fighter.name, nickname: fighter.nickname, gym, record: `${wins}-${losses}-${draws}` };
}

// Loop 6.3: these carried nationality: 'fixture', which rendered the neutral flag
// on the one screen where a fighter most needs to read as a person. The sentinel
// still resolves safely (§15.5), but a demo matchup with real names should carry
// the nationalities those names imply. Loop 7.16 deletes this fixture entirely,
// when the career starts supplying the real matchup.
function fighterFromArchetype(
  id: string,
  name: string,
  archetypeId: string,
  nationality: string,
  face: string,
  record: FightRecord,
  nickname: string | null,
): Fighter {
  const archetype = archetypes.find((entry) => entry.id === archetypeId);
  if (!archetype) throw new Error(`FightScreen fixture: missing archetype '${archetypeId}'`);
  return {
    id,
    name,
    nickname,
    nationality,
    face,
    weightClass: 'lightweight',
    stance: 'orthodox',
    attributes: { ...archetype.attributes },
    archetype: archetype.id,
    weakness: null,
    record,
    traits: [],
    condition: { health: 100, injuries: [] },
  };
}

// Faces drawn once at module load from a fixed, dedicated RNG stream — not
// FIXTURE_SEED, which seeds the fight simulation and must stay untouched or the
// Loop 1.7 determinism test this fixture matches would drift.
const fixtureFaceRng = mulberry32(424242);
// Loop 7.4: hand-written rather than drawn, because this is a demo matchup, not
// a generated one — two contenders deep enough into a career to be headlining.
// Loop 7.16 deletes all of it when the career supplies the real matchup.
const fighterA = fighterFromArchetype(
  'fighter-a', 'Riko Tanaka', 'striker', 'Japan',
  serializeFaceCode(faceFromSeed(fixtureFaceRng)),
  { wins: 14, losses: 3, draws: 0, noContests: 0 },
  'Silent Lantern',
);
const fighterB = fighterFromArchetype(
  'fighter-b', 'Deshawn Cole', 'wrestler', 'USA',
  serializeFaceCode(faceFromSeed(fixtureFaceRng)),
  { wins: 11, losses: 5, draws: 1, noContests: 0 },
  // Loop 7.6: ~35% of fighters have none (§16.5). The demo matchup shows both
  // states, so any layout that assumes a nickname is always there breaks here.
  null,
);
// Loop 7.14 (§16.7): the corner speaks, so the fixture needs someone to speak.
// Drawn from its own stream for the same reason the faces are — FIXTURE_SEED
// seeds the simulation and the Loop 1.7 determinism test pins it. Loop 7.16
// deletes this along with the fixture matchup and reads the real coach off
// CareerState.
const fixtureCoach = generateCoach(mulberry32(90210), 'fixture-coach');

const emptyTactics: Tactics = {};

// Corner choices are precomputed into `tactics` (DESIGN.md §6.7 / Loop 2.3
// recommendation) rather than pausing the engine mid-sim. Re-running
// simulateFight from the same seed with an updated tactics map reproduces a
// byte-identical event prefix up to the round the choice was made, then
// diverges from there — so replaying it from revealCount 0 is safe and cheap.
//
// Why the prefix is stable: a round-N tactic is only read from round N
// onward, so every roll before round N sees identical inputs and draws the
// same values from the same seeded stream. Note this holds *per round*, not
// per tick — RNG consumption within a round is outcome-dependent (a landed
// strike draws extra values for the significant-strike and finish rolls),
// so a tactic that changes hit rates shifts the stream from that point on.
// Only ever extend `tactics` at rounds that haven't been revealed yet.
// Player moments (Loop 2.4) ride the same re-simulate mechanism: the engine
// resolves every moment itself (that IS the auto-resolve path), and playing
// one by hand adds a MomentOverrides entry and re-runs. RNG consumption per
// moment is constant, so an override changes the outcome without moving any
// later moment to a different exchange.
function buildResult(tactics: Tactics, momentOverrides: MomentOverrides): FightResult {
  return simulateFight(fighterA, fighterB, tactics, mulberry32(FIXTURE_SEED), momentOverrides);
}

function winnerName(result: FightResult): string {
  if (!result.winnerId) return 'No one';
  return result.winnerId === fighterA.id ? fighterA.name : fighterB.name;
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

const emptyOverrides: MomentOverrides = {};

export function FightScreen() {
  // The walkout (§15.7) plays once per mount of this screen — i.e. once per
  // fight — never re-triggered by the corner-call/moment re-simulations
  // below, which only ever touch `result`. Skips itself immediately under
  // prefers-reduced-motion (Walkout.tsx), so the initial value already
  // matches "does not play at all" rather than "plays instantly".
  const [showWalkout, setShowWalkout] = useState(() => !prefersReducedMotion());
  // §16.6: the tape is off by default. It opens itself only on the degraded
  // path, where it is the only surface left describing the fight.
  const [tapeOpen, setTapeOpen] = useState(false);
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
  const [narrationState, setNarrationState] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => {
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

  const [tactics, setTactics] = useState<Tactics>(emptyTactics);
  const [momentOverrides, setMomentOverrides] = useState<MomentOverrides>(emptyOverrides);
  const [result, setResult] = useState<FightResult>(() => buildResult(emptyTactics, emptyOverrides));
  // §16.6: playback is re-paced from events to BEATS. This is the cursor, and
  // the event cursor below is derived from it — never the other way round, so
  // "all events belonging to a beat reveal together" holds by construction
  // rather than by keeping two counters in step.
  const [revealedBeats, setRevealedBeats] = useState(0);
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
      boutSeed: String(FIXTURE_SEED),
      a: viewOf(fighterA, 'Ironside MMA'),
      b: viewOf(fighterB, 'Apex Grappling Academy'),
      facts: { temperament: fixtureCoach.temperament },
    });
  }, [beats, narrationPool]);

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
    if (lastRevealed.round >= balance.roundsPerFight) return null;
    const nextRound = lastRevealed.round + 1;
    if (tactics[fighterA.id]?.rounds[nextRound] !== undefined) return null;
    return nextRound;
  }, [result, revealCount, tactics]);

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
    if (pendingCornerRound === null || !narrationPool) return null;
    return cornerAdvice({
      pool: narrationPool,
      temperament: fixtureCoach.temperament,
      acuity: fixtureCoach.acuity,
      fightIQ: fighterA.attributes.fightIQ,
      situation: deriveCornerSituation(
        result.events, revealCount, fighterA.id, fighterB.id, pendingCornerRound,
      ),
      boutSeed: String(FIXTURE_SEED),
    });
  }, [pendingCornerRound, narrationPool, result, revealCount]);

  function chooseCornerTactic(tactic: TacticId) {
    if (pendingCornerRound === null) return;
    const nextTactics: Tactics = {
      ...tactics,
      [fighterA.id]: {
        cutQuality: tactics[fighterA.id]?.cutQuality ?? 'clean',
        rounds: { ...tactics[fighterA.id]?.rounds, [pendingCornerRound]: tactic },
      },
    };
    setTactics(nextTactics);
    // Same seed + an unchanged tactics prefix reproduces the already-revealed
    // events byte-for-byte (see buildResult) — safe to swap the result out
    // from under an in-progress reveal without rewinding what's on screen.
    setResult(buildResult(nextTactics, momentOverrides));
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
    setResult(buildResult(tactics, nextOverrides));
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

  /** One beat forward, honouring the two things that must interrupt playback. */
  function advanceOneBeat() {
    if (done || pendingCornerRound !== null || pendingMoment !== null) return;
    setRevealedBeats((count) => Math.min(beats.length, count + 1));
  }

  // The interval is set by the line CURRENTLY on screen — the one the player is
  // reading — not by the one about to arrive. That is what §16.6's formula
  // measures: how long this line needs before the next may replace it.
  const currentInterval = beatIntervalFor(feedLines[feedLines.length - 1]?.text);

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
    <Screen register="broadcast" id="fight-screen" eyebrow={`${fighterA.name} vs ${fighterB.name}`} title="Fight night" plate="cage">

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

      <Plate eyebrow="Attribute spread">
        <StatRadar
          axes={[...PILLAR_AXES]}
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
        <Plate eyebrow="Commentary" corner={false}>
          <CommentaryFeed lines={feedLines} reduceMotion={reduceMotion} />
        </Plate>
      ) : null}

      {/* §15.2: the player is always red, the opponent always blue. The corner
          class is set once per side here and every Meter under it inherits the
          fill — no component below takes a colour. */}
      <div class={styles.corners}>
        <div class="corner-red">
          <Plate eyebrow={hud.rockedA ? 'Hurt' : 'Red corner'} corner>
            <FighterIdentity fighter={fighterA} />
            <Meter label="Health" value={hud.healthA} tone={healthTone(hud.healthA)} />
            <Meter label="Stamina" value={hud.staminaA} />
          </Plate>
        </div>
        <div class="corner-blue">
          <Plate eyebrow={hud.rockedB ? 'Hurt' : 'Blue corner'} corner>
            <FighterIdentity fighter={fighterB} />
            <Meter label="Health" value={hud.healthB} tone={healthTone(hud.healthB)} />
            <Meter label="Stamina" value={hud.staminaB} />
          </Plate>
        </div>
      </div>

      <div class={styles.controls}>
        <Button
          variant="primary"
          onClick={() => setPlaying((p) => !p)}
          disabled={done || pendingCornerRound !== null || pendingMoment !== null}
        >
          {done ? 'Finished' : playing ? 'Pause' : 'Play'}
        </Button>
        {/* Skipping to the end auto-resolves every remaining moment: the
            result already holds the engine's own outcomes for any moment
            without an override, so this is the §7 skip path applied wholesale. */}
        <Button variant="ghost" onClick={skipToEnd} disabled={done}>
          Skip to end
        </Button>
      </div>

      {pendingCornerRound !== null && (
        <CornerChoice
          fighterName={fighterA.name}
          nextRound={pendingCornerRound}
          advice={advice}
          coachName={fixtureCoach.name}
          onChoose={chooseCornerTactic}
        />
      )}

      {pendingMoment !== null && (
        <MomentBar
          kind={pendingMoment.event.kind}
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
        <summary class={styles.tapeSummary}>Tape</summary>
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
        <Plate title={`${winnerName(result)} wins by ${result.method}`} eyebrow={`Round ${result.endRound}`} />
      )}
    </Screen>
  );
}
