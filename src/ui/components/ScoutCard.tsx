// ScoutCard.tsx — Loop 8.5: §16.5's three-second read.
//
// "Six scout cards side by side are distinguishable at a glance." That is the
// whole brief, and it decides the composition: this component adds almost
// nothing of its own and leans on `FighterIdentity`, which already carries the
// portrait, flag, name, nickname, record and style. Six cards are told apart by
// six FACES and six RECORDS long before anybody reads a tendency, so the parts
// that do that work are the parts that were already built and already tested.
//
// What this adds is the two lines FighterIdentity has no business knowing: the
// gym (§16.5's scout line) and the tendencies.
//
// ---------------------------------------------------------------------------
// The tendencies are rendered IDENTICALLY, and that is the mechanic
// ---------------------------------------------------------------------------
//
// §16.5: a false tendency must be "shown with identical confidence" as a true
// one. `Tendency.true` exists for tests and carries a NEVER RENDER THIS warning
// in identity.ts; this component honours it — there is no branch on it below,
// no class keyed to it, and no title attribute carrying it. A player with low
// `fightIQ` is misinformed, not warned that they are being misinformed (§6.6).
//
// The tendency count is therefore also not annotated. Two chips instead of
// three is what a low-IQ read looks like from the inside: you simply learned
// less, and nothing tells you so.

import type { Fighter, FightTier } from '../../engine/types';
import type { Tendency } from '../../career/identity';
import { t } from '../../i18n';
import { descriptorLabel, rankingText, TIER_KEYS } from '../../i18n/content';
import { FighterIdentity } from './FighterIdentity';
import { FormRow } from './FormRow';

interface ScoutCardProps {
  opponent: Fighter;
  /** Where they train. §16.5's line; null renders nothing rather than "Unknown". */
  gymName?: string | null;
  /** Already filtered to the player's fidelity by `tendenciesFor`. */
  tendencies: readonly Tendency[];
  /** Ladder position of the bout — 1 is the champion, null unranked. */
  ranking?: number | null;
  tier?: FightTier;
  children?: preact.ComponentChildren;
}

export function ScoutCard({ opponent, gymName, tendencies, ranking, tier, children }: ScoutCardProps) {
  return (
    <div>
      <FighterIdentity fighter={opponent} />
      {gymName && <FormRow label={t('scout.gym')} value={gymName} />}
      <FormRow label={t('hub.ranking')} value={rankingText(ranking ?? null)} />
      {tier && <FormRow label={t('offers.tier')} value={t(TIER_KEYS[tier])} />}
      {/* §16.5's empty state, and it belongs here rather than in identity.ts:
          a fighter who satisfies no predicate yields no tendencies, because
          inventing one is what §16.5's rule 1 forbids. "Nothing stands out" is
          the honest reading of a fighter with no exploitable shape — it is not
          a failure to scout, and it must not read as one. */}
      <FormRow
        label={t('scout.readsAs')}
        value={
          tendencies.length === 0
            ? t('scout.nothing')
            : tendencies.map((tendency) => descriptorLabel(tendency.id)).join(' · ')
        }
        prose
      />
      {children}
    </div>
  );
}
