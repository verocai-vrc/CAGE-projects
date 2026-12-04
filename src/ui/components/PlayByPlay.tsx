// PlayByPlay.tsx — renders a FightEvent[] log up to `revealCount`, in order.
// Keyed by stable index on a monotonically-growing slice, so Preact only
// ever appends new nodes as revealCount grows and never remounts previously
// revealed lines (DESIGN.md §2 memory rules: reuse DOM nodes, no
// mount/unmount storm).
//
// Loop 6.8 (§15.2): a line naming one fighter renders that name in a
// corner-tinted span (--corner-text via a wrapping .corner-red/.corner-blue)
// rather than plain text — "every play-by-play line inherits its corner
// colour." describeEvent returns a structured segment list instead of a flat
// string so the actor's name can carry its own span.

import { useEffect, useRef } from 'preact/hooks';
import type { FightEvent, PositionState } from '../../engine/types';
import { formatDecimal, t, tOr, type MessageKey } from '../../i18n';
import { methodName } from '../../i18n/content';
import styles from './PlayByPlay.module.css';

const POSITION_LABEL: Record<PositionState, MessageKey> = {
  standing: 'fight.position.standing',
  clinch: 'fight.position.clinch',
  topControl: 'fight.position.topControl',
  bottomControl: 'fight.position.bottomControl',
};

// A line is plain text with at most one actor substring called out for
// corner tinting — never more than one, so a line never has to arbitrate
// between two fighters' colours in the same breath.
interface EventLine {
  before: string;
  actor?: { id: string; name: string };
  after: string;
}

// The catalog line decides where the actor's name sits in the sentence, so the
// word order is the translator's: the line is filled with a marker and split on
// it, and what comes before and after the marker becomes `before` and `after`.
const ACTOR_MARK = '\u0001';

function say(key: MessageKey, vars: Record<string, string | number>, actor?: { id: string; name: string }): EventLine {
  const text = t(key, actor ? { ...vars, actor: ACTOR_MARK } : vars);
  if (!actor) return { before: text, after: '' };
  const [before, after] = text.split(ACTOR_MARK);
  return { before, actor, after: after ?? '' };
}

function describeEvent(event: FightEvent, name: (id: string) => string): EventLine {
  const who = (id: string) => ({ id, name: name(id) });
  switch (event.t) {
    case 'strike':
      return say(
        event.kind === 'groundStrike' ? 'fight.log.groundStrike' : 'fight.log.strike',
        { round: event.round, damage: formatDecimal(event.damage) },
        who(event.by),
      );
    case 'takedown':
      return say(
        event.success ? 'fight.log.takedown.success' : 'fight.log.takedown.fail',
        { round: event.round },
        who(event.by),
      );
    case 'position':
      return say('fight.log.position', { round: event.round, state: tOr(POSITION_LABEL[event.state], event.state) });
    case 'knockdown':
      return say('fight.log.knockdown', { round: event.round }, who(event.who));
    case 'submissionAttempt':
      return say(
        event.escaped ? 'fight.log.submission.escaped' : 'fight.log.submission.locked',
        { round: event.round },
        who(event.by),
      );
    case 'cornerCall':
      return say('fight.log.cornerCall', {
        round: event.round,
        tactic: tOr(`fight.tactic.${event.tacticId}`, event.tacticId),
      });
    case 'checkEnd':
      return say(
        event.winner === 'even' ? 'fight.log.check.even' : event.winner === 'a' ? 'fight.log.check.a' : 'fight.log.check.b',
        { round: event.round, check: event.check },
      );
    case 'gamePlan':
      return say('fight.log.gamePlan', { round: event.round });
    case 'prompt':
      // 'auto' marks a prompt the plan answered; 'played' one the player took
      // by hand. Situation and action labels arrive with the prompt panel's
      // catalogue (Loop 9.14); until then the tape records the decision and
      // how it went.
      return say('fight.log.prompt', {
        round: event.round,
        verdict: t(event.outcome === 'success' ? 'fight.log.won' : 'fight.log.lost'),
        how: t(event.played ? 'fight.log.played' : 'fight.log.auto'),
      });
    case 'cut':
      return say('fight.log.cut', { round: event.round, level: event.level }, who(event.who));
    case 'cutWork':
      return say('fight.log.cutWork', { round: event.round, level: event.level }, who(event.who));
    case 'roundEnd':
      return say('fight.log.roundEnd', { round: event.round, a: event.scoreA, b: event.scoreB });
    case 'finish':
      return say('fight.log.finish', { round: event.round, method: methodName(event.method) }, who(event.who));
  }
}

interface PlayByPlayProps {
  events: FightEvent[];
  revealCount: number;
  fighterNames: Record<string, string>;
  /** Which corner each fighter id belongs to, for actor-name tinting. */
  cornerOf: Record<string, 'red' | 'blue'>;
}

export function PlayByPlay({ events, revealCount, fighterNames, cornerOf }: PlayByPlayProps) {
  const name = (id: string) => fighterNames[id] ?? id;
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [revealCount]);

  const visible = events.slice(0, revealCount);

  return (
    <div ref={containerRef} class={styles.root}>
      {visible.map((event, i) => {
        const { before, actor, after } = describeEvent(event, name);
        return (
          <div key={i} class={styles.line}>
            {before}
            {actor && (
              <span class={`${styles.actor} corner-${cornerOf[actor.id] ?? 'red'}`}>{actor.name}</span>
            )}
            {after}
          </div>
        );
      })}
    </div>
  );
}
