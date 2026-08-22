// AftermathScreen.tsx — Loop 7.16: what the fight cost and what it bought.
//
// §16.3 lists `#/aftermath` as [Broadcast -> File]: the bout ends in the arena
// and the consequences are filed. This is the minimum that makes the loop close
// — hub -> offer -> fight night -> aftermath -> hub, by clicking — and Loop 8.6
// (§16.3) is the loop that gives it the full treatment: §15.7's counting
// numbers, the ledger entry, and any gym-move offer.
//
// It renders `lastAftermath`, which is SESSION state (state/store.ts): the
// deltas across one `applyAftermath` call, captured at the moment they were
// applied because afterwards they cannot be recovered — the career holds the
// new hype and the new ranking and no memory of the old ones. So a reload here
// lands on the hub instead, which is right: the aftermath is a moment in a run,
// not a place in it.

import { useEffect } from 'preact/hooks';
import { useCageStore } from '../../state/store';
import { currentRoute, navigate } from '../../router';
import { Button } from '../components/Button';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';

const OUTCOME_LABEL: Record<'win' | 'loss' | 'draw', string> = {
  win: 'Win',
  loss: 'Loss',
  draw: 'Draw',
};

/** A ranking move, in the direction a player reads it: 1 is the top. */
function rankingLine(before: number | null, after: number | null): string {
  if (after === null) return 'Unranked';
  if (before === null) return `Entered the rankings at #${after}`;
  if (after === before) return `#${after}, unchanged`;
  return after < before ? `#${before} → #${after}` : `#${before} → #${after}`;
}

export function AftermathScreen() {
  const report = useCageStore((state) => state.lastAftermath);
  const retired = useCageStore((state) => state.career.retired);

  // Nothing to report means the player got here by reloading or by typing the
  // hash. §16.3's `resolveRoute` (Loop 8.1) will own this rule for every screen;
  // until then each screen states its own precondition.
  useEffect(() => {
    if (report) return;
    // Same guard as fight night's, for the same reason: a redirect that fires
    // while the app is already on its way somewhere else is a redirect that
    // wins a race it should not be in.
    if (currentRoute() !== '/aftermath') return;
    navigate('/', { replace: true });
  }, [report]);

  if (!report) {
    return (
      <Screen register="file" id="aftermath-screen" title="Aftermath">
        <Sheet>
          <p>No recent fight to report.</p>
          <a href="#/"><Button variant="primary">Back to the career file</Button></a>
        </Sheet>
      </Screen>
    );
  }

  const opponent = report.opponentNickname
    ? `${report.opponentName} “${report.opponentNickname}”`
    : report.opponentName;

  return (
    <Screen
      register="file"
      id="aftermath-screen"
      eyebrow="Bout report"
      title={OUTCOME_LABEL[report.outcome]}
      plate="medical"
    >
      <Sheet title="Result">
        <FormRow label="Opponent" value={opponent} />
        <FormRow label="Method" value={`${report.method}, round ${report.endRound}`} />
        <FormRow label="Purse" value={`$${report.purseEarned.toLocaleString('en-US')}`} />
        <FormRow label="Hype" value={`${report.hypeBefore} → ${report.hypeAfter}`} />
        <FormRow label="Ranking" value={rankingLine(report.rankingBefore, report.rankingAfter)} />
        <FormRow
          label="Injuries"
          value={
            report.injuries.length === 0
              ? 'None'
              : report.injuries.map((injury) => `${injury.bodyPart} (${injury.severity})`).join(', ')
          }
        />
      </Sheet>

      {retired && (
        <Sheet title="Career">
          <Stamp>Retired</Stamp>
          <p>That was the last one. The card is filed.</p>
          <a href="#/card"><Button variant="primary">View the career card</Button></a>
        </Sheet>
      )}

      {!retired && (
        <a href="#/"><Button variant="primary">Back to the career file</Button></a>
      )}
    </Screen>
  );
}
