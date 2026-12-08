// Display text for content ids. Structural JSON keeps ids and numbers; whatever
// the player reads about them lives in pt-BR/content.json and is looked up here.
// An id the catalog does not know falls back to the id itself, so a new piece of
// content shows something recognisable until it is translated.

import type { FightMethod, FightTier } from '../engine/types';
import { formatNumber, t, tOr, type MessageKey } from './index';

export const archetypeName = (id: string): string => tOr(`content.archetype.${id}.name`, id);
export const attributeLabel = (id: string): string => tOr(`content.attribute.${id}.label`, id);
export const weaknessText = (id: string): string => tOr(`content.weakness.${id}.text`, id);
export const judgeName = (id: string): string => tOr(`content.judge.${id}.name`, id);
export const descriptorLabel = (id: string): string => tOr(`content.descriptor.${id}`, id);
export const actionName = (id: string): string => tOr(`prompts.action.${id}`, id);
export const stanceName = (id: string): string => tOr(`content.stance.${id}`, id);
export const weightClassName = (id: string): string => tOr(`content.weightClass.${id}`, id);
export const nationalityName = (id: string): string => tOr(`content.nationality.${id}`, id);
export const bodyPartName = (id: string): string => tOr(`content.bodyPart.${id}`, id);
export const methodName = (method: FightMethod | string): string => tOr(`content.method.${method}`, method);

/** "9-3-1", with the no-contests clause only when there are any. */
export function recordText(record: { wins: number; losses: number; draws: number; noContests: number }): string {
  const base = `${record.wins}-${record.losses}-${record.draws}`;
  return record.noContests > 0 ? t('content.record.noContests', { base, n: record.noContests }) : base;
}

/** "#7", or the unranked wording. */
export function rankingText(ranking: number | null): string {
  return ranking === null ? t('common.unranked') : `#${formatNumber(ranking)}`;
}

/** Catalog key for each fight tier's name. */
export const TIER_KEYS: Record<FightTier, MessageKey> = {
  prelim: 'tier.prelim',
  main: 'tier.main',
  title: 'tier.title',
};
