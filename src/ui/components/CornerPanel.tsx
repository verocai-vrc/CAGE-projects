// CornerPanel.tsx — Loop 9.14: the corner between rounds (spec M9-H): the tactic
// call with the coach's read, cut work when the fighter is cut, and a change of
// game plan. Replaces Loop 2.3's CornerChoice.
//
// What the coach says, which tactic they push and whether its chip is honest are
// all decided in narration/corner.ts (§16.7); this renders the answer in the
// player's language.

import { useState } from 'preact/hooks';
import { gamePlans } from '../../content';
import type { GamePlanId, TacticId } from '../../engine/types';
import { t } from '../../i18n';
import { CORNER_TACTICS, type CornerAdvice } from '../../narration/corner';
import { Button } from './Button';
import { ChoiceCard } from './ChoiceCard';
import { FightSheet, SheetFooter } from './FightSheet';
import styles from './FightSheet.module.css';

interface CornerPanelProps {
  fighterName: string;
  /** The round about to start. */
  round: number;
  /** Absent when the career has no coach: plain cards, no recommendation. */
  advice: CornerAdvice | null;
  coachName?: string;
  cutLevel: number;
  /** The game plan in force for `round`. */
  plan: GamePlanId;
  /** What "Automático" calls. */
  autoTactic: TacticId;
  onTactic: (tactic: TacticId) => void;
  onWorkCut: () => void;
  onPlan: (plan: GamePlanId) => void;
  onAuto: () => void;
  onSkip: () => void;
}

export function CornerPanel({
  fighterName, round, advice, coachName, cutLevel, plan, autoTactic,
  onTactic, onWorkCut, onPlan, onAuto, onSkip,
}: CornerPanelProps) {
  const [workingCut, setWorkingCut] = useState(false);
  const [changingPlan, setChangingPlan] = useState(false);

  const cards = advice?.cards ?? CORNER_TACTICS.map((tactic) => ({
    tactic, instruction: null, recommended: false, honest: true,
  }));

  return (
    <FightSheet
      kind="corner"
      label={t('prompts.sheet.corner')}
      eyebrow={coachName
        ? t('prompts.corner.eyebrowCoach', { round, coach: coachName })
        : t('prompts.corner.eyebrow', { round })}
      title={t('prompts.corner.title', { name: fighterName })}
      round={round}
    >
      {cutLevel > 0 && (
        <div class={styles.row}>
          <Button block aria-pressed={workingCut} onClick={() => setWorkingCut((on) => !on)} data-cut>
            {t('prompts.corner.cut')}
          </Button>
          {workingCut && (
            <>
              <p class={styles.text}>{t('prompts.corner.cutHint', { level: cutLevel })}</p>
              <Button variant="primary" block onClick={onWorkCut} data-cut-confirm>
                {t('prompts.corner.cutGo')}
              </Button>
            </>
          )}
        </div>
      )}

      <div class={`${styles.cards} ${styles.row}`}>
        {cards.map((card) => (
          <ChoiceCard
            key={card.tactic}
            label={t(`fight.tactic.${card.tactic}`)}
            instruction={card.instruction}
            consequence={t(`prompts.corner.chip.${card.tactic}.${card.honest ? 'honest' : 'misleading'}`)}
            recommended={card.recommended}
            disabled={workingCut}
            onChoose={() => onTactic(card.tactic)}
          />
        ))}
      </div>

      <div class={styles.row}>
        <p class={styles.text}>{t('prompts.corner.currentPlan', { plan: t(`prompts.plan.${plan}.name`) })}</p>
        <Button block aria-expanded={changingPlan} onClick={() => setChangingPlan((open) => !open)} data-change-plan>
          {changingPlan ? t('prompts.corner.keepPlan') : t('prompts.corner.changePlan')}
        </Button>
        {changingPlan && (
          <div class={styles.cards}>
            {gamePlans.filter((option) => option.id !== plan).map((option) => (
              <ChoiceCard
                key={option.id}
                label={t(`prompts.plan.${option.id}.name`)}
                consequence={t(`prompts.plan.${option.id}.chip`)}
                onChoose={() => { setChangingPlan(false); onPlan(option.id); }}
              />
            ))}
          </div>
        )}
      </div>

      <SheetFooter
        autoHint={t('prompts.corner.autoHint', { tactic: t(`fight.tactic.${autoTactic}`) })}
        onAuto={onAuto}
        onSkip={onSkip}
      />
    </FightSheet>
  );
}
