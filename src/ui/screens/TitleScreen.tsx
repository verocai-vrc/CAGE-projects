// TitleScreen.tsx — Loop 8.2: §16.3's four cold-open states.
//
// The game had no front door. `#/` rendered the career file, whose no-career
// branch ("No active career.") was doing the work of a title screen by accident:
// it was where a first-time player landed, where a returning player landed, and
// where a player whose save had just been thrown away landed — with no way to
// tell those three apart, because the screen could not see the difference.
//
// It can now. `sessionLoadStatus()` has been captured at hydration since Loop
// 7.1 and displayed nowhere; session.ts says so in its own comment ("that screen
// is Loop 8.2; until it exists this is recorded rather than displayed"). This is
// the screen that reads it.
//
// The four branches (§16.3 row 1):
//
//   no save        — a first run. The three ways in, which until now were three
//                    bare buttons on the career hub.
//   in progress    — a save was restored. Continue, with the record and week it
//                    is continuing from, so "continue" names what it resumes.
//   finished       — the career ended. The card is the artifact; a new run is
//                    the other branch. Continuing is not offered, because there
//                    is nothing to continue.
//   discarded      — a save existed and could not be read. §16.2: "a plain
//                    explanation, not a stack trace." The player lost a career
//                    and is owed a sentence about it in the register's voice.
//
// Register is File throughout: the title is the cover of the document, not the
// broadcast. It adds no CSS module of its own — Loop 8.1 handed forward that CSS
// raw sits at 27.65/28KB with four screens still to come, so this screen is
// built entirely from the existing kit (Screen, Sheet, FormRow, Button, Stamp)
// and the two inline flex rows the hub already uses for a row of controls.

import type { JSX } from 'preact';

import { amateurMoments, lifeEvents } from '../../content';
import { rollRandomOrigin } from '../../career/origin';
import { originRng, rollCareerSeed } from '../../career/seed';
import { buildDailySetup, todayDateString } from '../../career/daily';
import { faceFromSeed, serializeFaceCode } from '../portrait/faceCode';
import { startCareer } from '../../career/progression';
import type { LoadStatus } from '../../state/persist';
import { sessionLoadStatus } from '../../state/session';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { resolveRoute, HUB_ROUTE } from '../../routes';
import { Button } from '../components/Button';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';

/**
 * The row of controls every branch ends in — the hub's own idiom, not a new one.
 *
 * Typed explicitly because it is hoisted: written inline at the call site the
 * compiler infers `flexWrap` against `JSX.CSSProperties` and narrows it to the
 * literal union, but a bare `const` object widens it to `string` and stops
 * assigning. Every other inline style in the app is written at its call site,
 * which is why this is the only place that needs saying.
 */
const ROW: JSX.CSSProperties = {
  display: 'flex',
  gap: 'var(--sp-3)',
  flexWrap: 'wrap',
  marginTop: 'var(--sp-3)',
};

/**
 * Which cold open to show. Derived from the career in the store plus the status
 * the session captured at hydration — never from the route, and never stored.
 *
 * Order matters: a discarded save leaves the store empty, so `discarded` has to
 * be tested before `no save`, or a dropped career would silently look like a
 * first run. That silent case is the one §16.2 singles out as owed an
 * explanation, and it is exactly the one the old screen could not express.
 */
export type TitleBranch = 'discarded' | 'finished' | 'in-progress' | 'no-save';

export function titleBranch(
  hasPlayer: boolean,
  retired: boolean,
  status: LoadStatus,
): TitleBranch {
  if (!hasPlayer) return status === 'discarded' ? 'discarded' : 'no-save';
  return retired ? 'finished' : 'in-progress';
}

export function TitleScreen() {
  const career = useCageStore((s) => s.career);
  const setCareer = useCageStore((s) => s.setCareer);
  const status = sessionLoadStatus();

  const branch = titleBranch(career.player !== null, career.retired, status);

  // §9.3's skip path and the daily, lifted from CareerScreen's no-career branch
  // unchanged — same seeds, same face roll, same startCareer fold. Loop 8.3
  // moves all three onto `#/new` and this screen links to it instead; until then
  // the title is where they live, because it is now where a new run begins.
  function skipToRandomProspect() {
    const seed = rollCareerSeed();
    const rng = originRng(seed);
    const origin = rollRandomOrigin(amateurMoments, rng);
    const face = serializeFaceCode(faceFromSeed(rng));
    setCareer(startCareer(origin, seed, 'player-1', 'Your Fighter', { face }));
    navigate(HUB_ROUTE);
  }

  function startTodaysProspect() {
    const seed = todayDateString();
    const { origin } = buildDailySetup(seed, amateurMoments, lifeEvents);
    const face = serializeFaceCode(faceFromSeed(originRng(seed)));
    setCareer(startCareer(origin, seed, 'player-1', 'Your Fighter', { face }));
    navigate(HUB_ROUTE);
  }

  /**
   * Resume where the run actually is, not where it was left.
   *
   * §16.3's verify for this loop: "'continue' resumes at the correct screen via
   * `resolveRoute`." Asking the resolver for the hub is what makes that true
   * without this screen knowing anything about bouts — a career with an accepted
   * bout resolves on to fight night, and one without stays at the hub. The
   * alternative, a `career.activeBout ? '/fight' : '/hub'` here, would be a
   * second copy of the rule §16.3 exists to have exactly one of.
   */
  function resume() {
    navigate(resolveRoute(career, career.activeBout ? '/fight' : HUB_ROUTE));
  }

  const record = career.player?.record;

  return (
    <Screen register="file" id="title-screen" eyebrow="Commission record" title="CAGE" plate="home">
      {branch === 'discarded' && (
        // Not a stack trace, and not an apology either — the register is
        // paperwork, so a lost save reads as a file that could not be produced.
        // `medical` is the sheet §15.2 reserves for bad news.
        <Sheet variant="medical" title="Previous file unreadable">
          <p>
            A saved career was found, but it could not be read — it was written by an
            older version of the game, or it was damaged. It has been set aside, and a
            new career will start clean.
          </p>
        </Sheet>
      )}

      {branch === 'in-progress' && (
        <Sheet title="Career in progress" caption={`Week ${career.week}`}>
          <FormRow label="Fighter" value={career.player!.name} />
          {record && (
            <FormRow label="Record" value={`${record.wins}-${record.losses}-${record.draws}`} />
          )}
          <FormRow
            label="Standing"
            value={career.ranking === null ? 'Unranked' : `#${career.ranking}`}
          />
          <div style={ROW}>
            <Button variant="primary" onClick={resume}>
              {career.activeBout ? 'Back to the bout' : 'Continue career'}
            </Button>
            {/* §16.3 row 14: the card is legal with any career, not only a
                finished one — mid-career it is the progress report. Offering it
                here costs nothing and means the title is not a dead end for a
                player who opened the game to look something up rather than
                to play. */}
            <a href="#/card">
              <Button variant="ghost">Career card</Button>
            </a>
          </div>
        </Sheet>
      )}

      {branch === 'finished' && (
        <Sheet title="Career closed">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-4)', flexWrap: 'wrap' }}>
            <Stamp>Career over</Stamp>
            {record && (
              <span>
                {career.player!.name} — {record.wins}-{record.losses}-{record.draws}
              </span>
            )}
          </div>
          <div style={ROW}>
            <a href="#/card">
              <Button variant="primary">View career card</Button>
            </a>
          </div>
        </Sheet>
      )}

      {/* The three ways in. Shown on every branch except the one that already
          has a run to return to: a finished career starts a new one from here,
          a discarded save starts its replacement, and a first run starts. */}
      {branch !== 'in-progress' && (
        <Sheet title={branch === 'no-save' ? 'New career' : 'Start again'}>
          <div style={ROW}>
            <a href="#/chargen">
              <Button variant="primary">Create your fighter</Button>
            </a>
            <Button variant="ghost" onClick={skipToRandomProspect}>
              Skip: random prospect
            </Button>
            <Button variant="ghost" onClick={startTodaysProspect}>
              Today's prospect
            </Button>
          </div>
        </Sheet>
      )}
    </Screen>
  );
}
