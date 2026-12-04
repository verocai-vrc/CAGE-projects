// ChargenWrapper.tsx — Loop 4.3: the amateur wrapper (DESIGN.md §9.1). Six
// formative moments, fiction-only choices — this screen never renders a
// statDelta, a point total, or a running attribute number. Loop 4.4 adds
// the payoff: once the montage is done, RevealScreen takes over with the
// numbers the montage withheld, and only then does the player commit to a
// pro debut. Loop 6.5 adds step 0 ahead of the six moments — "who's in the
// mirror" — where the player authors their own FaceCode via PortraitEditor
// before the montage begins; that authored face is what flows into
// startCareer, replacing the seeded-but-unedited roll this screen used to make
// on its own. Loop 6.7 rebuilds the moment-choice step on the component kit —
// each moment is a Sheet, each option a full-width ghost Button with the
// fiction as its subtitle. The "Moment N of M" caption is a step counter, not
// a statline, so it does not trip §9.1's no-numbers rule (DESIGN.md §9.1 —
// that rule is about live stat deltas, and §9.1 explicitly clears the
// portrait step on the same grounds).

import { useMemo, useState } from 'preact/hooks';
import { t } from '../../i18n';
import type { MomentOption } from '../../state/schema';
import { amateurMoments } from '../../content';
import { buildOriginFromChoices } from '../../career/origin';
import { startCareer } from '../../career/progression';
import { originRng, rollCareerSeed } from '../../career/seed';
import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { PortraitEditor } from '../portrait/PortraitEditor';
import { useCageStore } from '../../state/store';
import { navigate } from '../../router';
import { HUB_ROUTE, NEW_RUN_ROUTE } from '../../routes';
import { RevealScreen } from './RevealScreen';

export function ChargenWrapper() {
  const setCareer = useCageStore((s) => s.setCareer);
  const [face, setFace] = useState<string | null>(null);
  const [chosen, setChosen] = useState<MomentOption[]>([]);
  // Loop 7.1: chargen owns the career's seed, rolled once when the screen
  // mounts and carried through to startCareer — so the face the editor opens on
  // is part of the same reproducible run as everything after it, rather than a
  // `chargen-face-${Date.now()}` roll belonging to nothing (§16.2).
  const seed = useMemo(() => rollCareerSeed(), []);
  const faceRng = useMemo(() => originRng(seed), [seed]);

  const momentIndex = chosen.length;
  const done = face !== null && momentIndex >= amateurMoments.length;
  const moment = face !== null && !done ? amateurMoments[momentIndex] : null;
  const origin = useMemo(() => (done ? buildOriginFromChoices(chosen) : null), [done, chosen]);

  function choose(option: MomentOption) {
    setChosen((prev) => [...prev, option]);
  }

  function beginProCareer() {
    if (!origin || !face) return;
    setCareer(startCareer(origin, seed, 'player-1', t('newrun.defaultName'), { face }));
    navigate(HUB_ROUTE);
  }

  /**
   * Loop 8.1 (§16.3 rows 3–5): a step back through chargen.
   *
   * Moment N returns to moment N−1 by dropping the last choice; moment 1 returns
   * to the portrait step; the portrait step leaves chargen entirely. The reveal
   * returns to moment 6 the same way, which is §16.3's "← re-roll the montage" —
   * the player re-reads the last choice they made rather than the whole run,
   * because dropping all six would be a restart wearing a back arrow.
   *
   * Nothing is persisted at any point: §16.3 row 3, "no partial chargen is
   * saved". So stepping back only ever moves this component's own state.
   */
  function stepBack() {
    if (chosen.length > 0) {
      setChosen((prev) => prev.slice(0, -1));
      return;
    }
    if (face !== null) {
      setFace(null);
      return;
    }
    // §16.3 row 3: "← new run (abandons)". Loop 8.1 sent this to the title
    // because `#/new` did not exist; Loop 8.3 builds it, so leaving chargen now
    // returns to the screen the player entered it from rather than skipping past
    // it to the front door. The other two paths are one click away there, which
    // is the point — backing out of the wrapper is most often a player deciding
    // they wanted the skip path instead.
    navigate(NEW_RUN_ROUTE);
  }

  // §16.3 rows 3–5's back column, resolved to one label per step. Chargen is one
  // route with several steps, so the affordance is a control over local state
  // rather than a link — but it reads and behaves like every other back path.
  const backLabel =
    chosen.length > 0
      ? t('chargen.back.previous')
      : face !== null
        ? t('chargen.back.mirror')
        : t('chargen.back.new');

  if (done && origin && face) {
    return (
      <RevealScreen
        origin={origin}
        face={face}
        onBeginCareer={beginProCareer}
        onRedoMontage={stepBack}
      />
    );
  }

  if (face === null) {
    return (
      <Screen
        register="file"
        id="chargen-wrapper"
        title={t('chargen.mirror.title')}
        back={{ label: backLabel, onClick: stepBack }}
      >
        <PortraitEditor rng={faceRng} onConfirm={setFace} />
      </Screen>
    );
  }

  return (
    <Screen
      register="file"
      id="chargen-wrapper"
      title={t('chargen.origin.title')}
      back={{ label: backLabel, onClick: stepBack }}
    >
      {moment && (
        <Sheet caption={t('chargen.moment', { n: momentIndex + 1, total: amateurMoments.length })}>
          <p style={{ marginBottom: 'var(--sp-4)' }}>{moment.prompt}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-3)' }}>
            {moment.options.map((option) => (
              <Button
                key={option.id}
                variant="ghost"
                block
                onClick={() => choose(option)}
                style={{ flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', height: 'auto', padding: 'var(--sp-3)' }}
              >
                <strong>{option.label}</strong>
                <span style={{ fontSize: 'var(--t-2)', color: 'var(--text-soft)', fontWeight: 400 }}>
                  {option.text}
                </span>
              </Button>
            ))}
          </div>
        </Sheet>
      )}
    </Screen>
  );
}
