// LadderScreen.tsx — Loop 8.6 (§16.3 row 13): the ranking becomes a place.
//
// §4: "Single weight class in v1. A ranking ladder from ~#15 to the title."
// `CareerState.ranking` has held that integer since Loop 3.4 and no player has
// ever seen the ladder it indexes — only their own rung, printed as a bare `#7`
// on the hub, with nothing above it and nothing below it. A number without a
// scale is not a position, which is why "fighting up the ladder pays more" read
// as flavour text in the offers copy rather than as a description of anything.
//
// What the screen owes, per §16.3 row 13:
//
//   entry       hub
//   back        the hub
//   empty       unranked -> "you are not ranked yet" + what ranks you
//   reload      hub if no career
//
// The empty state is the interesting column, and it is NOT an empty screen: an
// unranked player still sees all fifteen rungs, with none of them marked as
// theirs. That is the honest picture and it is the useful one — the ladder is
// what they are trying to get onto, so hiding it from the people not yet on it
// would hide the goal from exactly the players who need it named.
//
// NO STYLESHEET, on purpose. §15.9's CSS line has stood at 27.73/28KB for three
// loops running and this loop already spent ~90 bytes of its 270 on the
// `sr-only` utility that makes §15.7's counting numbers accessible. The ladder
// is a `Sheet` per rung composing `FighterIdentity` and `FormRow`, exactly as
// `ScoutCard` was, and the one thing it needs that the kit does not have — the
// player's rung reading differently from the rest — is `Sheet`'s existing
// `carbon` variant rather than a rule of its own.

import { rungsFor, winsToTitle, LADDER_DEPTH } from '../../career/ladder';
import { balance } from '../../content';
import { t, tn, formatNumber } from '../../i18n';
import { useCageStore } from '../../state/store';
import { HUB_ROUTE } from '../../routes';
import { Button } from '../components/Button';
import { FighterIdentity } from '../components/FighterIdentity';
import { FormRow } from '../components/FormRow';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Stamp } from '../components/Stamp';

const ladderBack = () => ({ href: HUB_ROUTE, label: t('app.back.career') });

export function LadderScreen() {
  const career = useCageStore((s) => s.career);

  // `resolveRoute` makes `#/ladder` illegal without a career, so this is the
  // one-frame narrowing guard Loop 8.1 documented rather than an empty state.
  if (!career.player) return null;

  const rungs = rungsFor(career);
  const wins = winsToTitle(career.ranking) ?? 0;

  return (
    <Screen
      register="file"
      id="ladder-screen"
      eyebrow={t('ladder.eyebrow')}
      title={t('ladder.title')}
      plate="home"
      back={ladderBack()}
    >
      {career.ranking === null ? (
        // §16.3 row 13's empty state. "What ranks you" is one sentence and one
        // control, because the answer is one thing: win a fight.
        //
        // THE CONTROL BRANCHES ON `retired`, and the review found out why. The
        // link went unconditionally to `#/offers` — which is illegal for a
        // retired career, so a player who never made the ladder and then
        // retired was told to go win a fight and was silently bounced to the
        // hub when they tried. That is the dead end §16.3's empty-state column
        // exists to prevent, produced by an empty state.
        //
        // A finished career gets the truth instead: the ladder is a record of
        // a division they are no longer in, and the card is what their run
        // amounts to.
        <Sheet title={career.retired ? t('ladder.never.title') : t('ladder.unranked.title')}>
          {career.retired ? (
            <p>
              {t('ladder.never.body', {
                depth: LADDER_DEPTH,
                rank: balance.unrankedEntryRanking,
              })}
            </p>
          ) : (
            <p>
              {t('ladder.unranked.body', {
                depth: LADDER_DEPTH,
                rank: balance.unrankedEntryRanking,
                moves: balance.rankingMoveOnWin,
              })}
            </p>
          )}
          <a href={career.retired ? '#/card' : '#/offers'}>
            <Button variant="primary">
              {career.retired ? t('ladder.card') : t('ladder.seeSlate')}
            </Button>
          </a>
        </Sheet>
      ) : (
        <Sheet title={career.retired ? t('ladder.finished.title') : t('ladder.standing.title')}>
          <FormRow label={t('offers.yourRanking')} value={`#${formatNumber(career.ranking)}`} />
          {/* "Wins to the title" is a forecast, and a finished career has no
              future to forecast. Same class of mistake as the empty state
              above: a screen that does not know the run ended. */}
          {career.retired ? (
            <FormRow
              label={t('ladder.finished')}
              prose
              value={wins === 0 ? t('ladder.champion.finished') : tn('ladder.short', wins)}
            />
          ) : (
            <FormRow
              label={t('ladder.winsToTitle')}
              value={wins === 0 ? t('ladder.youHoldIt') : formatNumber(wins)}
            />
          )}
        </Sheet>
      )}

      {/* The player's rung is the carbon sheet, and its mark is BLUE rather
          than vermilion — measured, not aesthetic. `--stamp` on `--paper` is
          4.64:1, which tokens.css calls "the least headroom of any pair in the
          palette"; on `--paper-carbon` the same mark falls to 3.87:1 and axe
          fails it. `--stamp-blue` on carbon is 5.69:1.

          The fix is at this call site rather than in `Stamp`, for the same
          reason Loop 8.4's `ChoiceCard` fix was at its: vermilion on white
          stock is correct everywhere it is already used, and a component is not
          wrong for having been put somewhere new. Commission blue is also the
          better reading — "YOU" on a ladder is an annotation, not a rubber
          stamp on a form. */}
      {rungs.map(({ ranking, fighter, isPlayer }) => (
        <Sheet key={ranking} variant={isPlayer ? 'carbon' : 'white'}>
          <FormRow
            label={ranking === 1 ? t('ladder.champion') : `#${formatNumber(ranking)}`}
            value={isPlayer ? <Stamp tone="blue">{t('ladder.you')}</Stamp> : ''}
          />
          <FighterIdentity fighter={fighter} compact />
        </Sheet>
      ))}
    </Screen>
  );
}
