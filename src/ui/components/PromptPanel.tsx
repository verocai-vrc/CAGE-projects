// PromptPanel.tsx — Loop 9.14: a decision, then a gesture (spec M9-C). The fight
// is paused while the player decides; the gesture is timed. Mount one per prompt
// (keyed by its index) so a choice never carries over to the next.

import { useState } from 'preact/hooks';
import { actions } from '../../content';
import { actionById } from '../../engine';
import type { Attributes, FightEvent, PromptInput } from '../../engine/types';
import { actionChip } from '../../fight/chips';
import { qteSpec } from '../../fight/qte';
import { t } from '../../i18n';
import { actionName } from '../../i18n/content';
import { GesturePad } from '../gestures/GesturePad';
import { ChoiceCard } from './ChoiceCard';
import { FightSheet, SheetFooter } from './FightSheet';
import styles from './FightSheet.module.css';

interface PromptPanelProps {
  /** The prompt as the engine posed it: unanswered, so `action` is the plan's. */
  prompt: Extract<FightEvent, { t: 'prompt' }>;
  player: Attributes;
  opponent: Attributes;
  boutSeed: string;
  firstTime: boolean;
  onResolve: (input: PromptInput) => void;
  onAuto: () => void;
  onSkip: () => void;
}

export function PromptPanel({
  prompt, player, opponent, boutSeed, firstTime, onResolve, onAuto, onSkip,
}: PromptPanelProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const situation = t(`prompts.situation.${prompt.situation}`);

  function choose(id: string) {
    // An action with nothing to execute resolves at the engine's own odds.
    if (actionById(id).gesture === 'none') onResolve({ action: id, performance: 0 });
    else setChosen(id);
  }

  if (chosen !== null) {
    const spec = qteSpec({
      action: actionById(chosen), player, opponent, self: prompt.self, firstTime,
      seed: `${boutSeed}:prompt:${prompt.index}`,
    });
    return (
      <FightSheet
        kind="gesture"
        label={t('prompts.sheet.gesture')}
        eyebrow={t('prompts.gesture.eyebrow', { round: prompt.round })}
        title={actionName(chosen)}
        promptIndex={prompt.index}
        round={prompt.round}
      >
        {/* Skip sits above the pad, away from a thumb that is tapping. */}
        <SheetFooter onSkip={onSkip} />
        <GesturePad
          spec={spec}
          autoFocus
          onResolve={(performance) => onResolve({ action: chosen, performance })}
        />
      </FightSheet>
    );
  }

  return (
    <FightSheet
      kind="prompt"
      label={t('prompts.sheet.prompt')}
      eyebrow={t('prompts.prompt.eyebrow', { round: prompt.round })}
      title={situation}
      promptIndex={prompt.index}
      round={prompt.round}
    >
      <div class={`${styles.cards} ${styles.rows}`}>
        {actions
          .filter((action) => action.situation === prompt.situation)
          .map((action) => (
            <ChoiceCard
              key={action.id}
              label={actionName(action.id)}
              consequence={actionChip(action)}
              onChoose={() => choose(action.id)}
            />
          ))}
      </div>
      <SheetFooter
        autoHint={t('prompts.prompt.autoHint', { action: actionName(prompt.action) })}
        onAuto={onAuto}
        onSkip={onSkip}
      />
    </FightSheet>
  );
}
