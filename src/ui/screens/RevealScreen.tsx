// RevealScreen.tsx — Loop 4.4: the payoff DESIGN.md §9.2 calls for. Six
// fiction-only choices finally show numbers: a radar chart, an overall
// rating, the archetype name, and the exploitable weakness called out
// explicitly. Reuses StatRadar unchanged (built generic in Loop 2.2 for
// exactly this). Only the full wrapper path (ChargenWrapper) renders this —
// the §9.3 skip path jumps straight to the pro debut without it.
//
// Loop 6.11 rebuilds it on the component kit: the authored portrait (Loop
// 6.5's face, debut/no-wear — this is the character's first ever look) sits
// beside the radar, and archetype/weakness read as a stamped commission
// license rather than plain paragraphs, matching the paperwork register
// (§15.1) the rest of The File is built on.

import { t } from '../../i18n';
import { computePillars } from '../../engine';
import type { Origin } from '../../engine/types';
import { archetypes } from '../../content';
import { attributesFromOrigin } from '../../career/origin';
import { Portrait } from '../portrait/Portrait';
import { StatRadar } from '../components/StatRadar';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';
import { Button } from '../components/Button';
import styles from './RevealScreen.module.css';

function humanize(id: string): string {
  return id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface RevealScreenProps {
  origin: Origin;
  face: string;
  onBeginCareer: () => void;
  /**
   * Loop 8.1 (§16.3 row 5): "← re-roll the montage". The reveal is the last
   * screen before a career is committed and it was the last screen with no way
   * out — a player who read their statline and did not like it had the URL bar
   * and nothing else.
   *
   * It is a callback rather than a `back` href because the reveal is a step
   * inside `ChargenWrapper` rather than a route of its own: going back means
   * discarding the six choices, not changing the hash.
   */
  onRedoMontage: () => void;
}

export function RevealScreen({ origin, face, onBeginCareer, onRedoMontage }: RevealScreenProps) {
  const attributes = attributesFromOrigin(origin);
  const pillars = computePillars(attributes);
  const values = [pillars.striking, pillars.grappling, pillars.durability, pillars.mind];
  const overall = Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
  const pillarAxes = [
    t('reveal.axis.striking'),
    t('reveal.axis.grappling'),
    t('reveal.axis.durability'),
    t('reveal.axis.mind'),
  ];
  const archetypeLabel = archetypes.find((a) => a.id === origin.archetype)?.label ?? origin.archetype;

  return (
    <Screen register="file" id="reveal-screen" eyebrow={t('reveal.eyebrow')} title={t('reveal.title')}>
      <Sheet title={t('reveal.record')} caption={`${origin.amateurRecord.wins}-${origin.amateurRecord.losses}`}>
        <div class={styles.body}>
          <div class={styles.portraitCol}>
            <Portrait face={face} size="8rem" />
          </div>
          <div class={styles.radarCol}>
            <StatRadar axes={pillarAxes} series={[{ name: t('reveal.you'), corner: 'red', values }]} />
          </div>
        </div>

        <div class={styles.license}>
          <Stamp>{archetypeLabel}</Stamp>
          <span class={styles.overall}>{t('reveal.overall', { n: overall })}</span>
        </div>

        <p class={styles.weakness}>
          {t('reveal.weakness')}{' '}
          <strong>{origin.weakness ? humanize(origin.weakness) : t('reveal.weakness.none')}</strong>
        </p>
      </Sheet>

      <Button variant="primary" block onClick={onBeginCareer}>
        {t('reveal.begin')}
      </Button>
      <Button variant="ghost" block onClick={onRedoMontage}>
        {t('reveal.redo')}
      </Button>
    </Screen>
  );
}
