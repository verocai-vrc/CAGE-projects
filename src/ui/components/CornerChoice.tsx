// CornerChoice.tsx — Loop 2.3: the between-round player prompt (DESIGN.md
// §6.7). Presents the fixed TacticId set; the pick is precomputed into the
// next round's FighterPlan entry rather than pausing the engine mid-sim
// (see DESIGN.md front matter — engine call-signature stays pure).
//
// Loop 6.8: rebuilt on Plate/Button. This prompt is always the player's
// corner — fight.ts's PLAYER_SIDE is fixed to 'a', and FightScreen never
// offers a corner call for the opponent — so it renders inside a
// .corner-red wrapper the same way the fighter panels above it do.
//
// Loop 7.14 (§16.7): the five neutral verbs are gone. Each tactic is now a
// ChoiceCard carrying the coach's own instruction and an honest consequence
// chip, with one card marked as the corner's recommendation. Everything about
// which line is said, which tactic is pushed, and whether the chip on it is
// true is decided in narration/corner.ts; this component renders the answer and
// owns none of it.
//
// The `advice` prop is optional. Without a coach — the fixture path, and any
// caller that has not loaded the lazy narration chunk yet (§16.6) — the prompt
// falls back to five plain cards with honest chips and no recommendation, which
// is strictly the old behaviour plus the cost being stated. A corner prompt is
// not something fight night can decline to show.

import { Plate } from './Plate';
import { ChoiceCard } from './ChoiceCard';
import type { TacticId } from '../../engine/types';
import { CORNER_TACTICS, HONEST_CHIPS, TACTIC_LABELS, type CornerAdvice } from '../../narration/corner';
import styles from './CornerChoice.module.css';

interface CornerChoiceProps {
  fighterName: string;
  nextRound: number;
  /** §16.7's prompt. Omitted when no coach or no line pool is available. */
  advice?: CornerAdvice | null;
  /** The coach's name, for the plate eyebrow. */
  coachName?: string;
  onChoose: (tactic: TacticId) => void;
}

export function CornerChoice({ fighterName, nextRound, advice, coachName, onChoose }: CornerChoiceProps) {
  const cards =
    advice?.cards ??
    CORNER_TACTICS.map((tactic) => ({
      tactic,
      label: TACTIC_LABELS[tactic],
      instruction: null,
      consequence: HONEST_CHIPS[tactic],
      recommended: false,
      honest: true,
    }));

  return (
    <div class="corner-red">
      <Plate
        eyebrow={coachName ? `Round ${nextRound} — ${coachName}` : `Round ${nextRound}`}
        title={`Corner call — ${fighterName}`}
        corner
      >
        <div class={styles.choices}>
          {cards.map((card) => (
            <ChoiceCard
              key={card.tactic}
              label={card.label}
              instruction={card.instruction}
              consequence={card.consequence}
              recommended={card.recommended}
              onChoose={() => onChoose(card.tactic)}
            />
          ))}
        </div>
      </Plate>
    </div>
  );
}
