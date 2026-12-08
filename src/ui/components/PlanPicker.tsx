// PlanPicker.tsx — Loop 9.14: the pre-fight choice (spec M9-D). Four plans, up to
// two marked: the fighter's own, and the one the scouting report points at —
// which at low fight IQ can be a false read (§16.5), shown with equal confidence.

import type { PlanOption } from '../../career/plans';
import type { GamePlanId } from '../../engine/types';
import { t } from '../../i18n';
import { descriptorLabel } from '../../i18n/content';
import { ChoiceCard } from './ChoiceCard';
import { FightSheet, SheetFooter } from './FightSheet';
import styles from './FightSheet.module.css';

interface PlanPickerProps {
  options: PlanOption[];
  /** What "Automático" picks: the fighter's own plan. */
  defaultPlan: GamePlanId;
  onChoose: (plan: GamePlanId) => void;
  onSkip: () => void;
}

export function PlanPicker({ options, defaultPlan, onChoose, onSkip }: PlanPickerProps) {
  return (
    <FightSheet
      kind="plan"
      label={t('prompts.sheet.plan')}
      eyebrow={t('prompts.plan.eyebrow')}
      title={t('prompts.plan.title')}
    >
      <div class={styles.cards}>
        {options.map(({ plan, recommended, reason }) => (
          <ChoiceCard
            key={plan.id}
            label={t(`prompts.plan.${plan.id}.name`)}
            consequence={t(`prompts.plan.${plan.id}.chip`)}
            recommended={recommended}
            flag={t('prompts.recommended')}
            onChoose={() => onChoose(plan.id)}
          >
            <span class={styles.text}>{t(`prompts.plan.${plan.id}.pitch`)}</span>
            {recommended && (
              <span class={styles.text}>
                {reason ? t('prompts.plan.reason', { descriptor: descriptorLabel(reason) }) : t('prompts.plan.own')}
              </span>
            )}
          </ChoiceCard>
        ))}
      </div>
      <SheetFooter
        autoHint={t('prompts.plan.autoHint', { plan: t(`prompts.plan.${defaultPlan}.name`) })}
        onAuto={() => onChoose(defaultPlan)}
        onSkip={onSkip}
      />
    </FightSheet>
  );
}
