// ledger.ts — Loop 7.17: a career you can recount (DESIGN.md §16.5).
//
// §8.5 has promised since M3 that the career card names "the rival you never
// beat" and "three highlight fight-moments", and nothing implemented either.
// The obstacle was never the UI: it was that a finished bout left behind a
// scoreline and nothing a player would recognise. `FightSummary` knew the
// method, the round and two ids.
//
// §16.5's answer is four fields and a rule about what they may cost:
//
//   opponentName · opponentFaceCode · opponentNickname · headline
//
// "The player's memory is made of the sentence they actually read at the time,
// which is the only kind of memory this game can honestly manufacture." So the
// headline is not generated for the ledger — it is lifted out of the narration
// that was on screen during the bout, which means the entry and the memory are
// literally the same words.
//
// §2 IS UNTOUCHED. No `FightEvent[]`, no `Beat[]`, no `WearLayers` is persisted;
// wear is still derived from the summary and `condition.injuries` alone. This
// module exists so remembering a fight costs a line of text rather than a log.

import type { Beat } from '../narration/beats';
import type { NarratedLine } from '../narration/select';
import type { Fighter, FightResult, FightSummary } from '../engine/types';

/**
 * The line that goes in the ledger (§16.5: "the narration line that fired at
 * the bout's highest-salience beat").
 *
 * Two rules on top of that sentence, both needed to make it produce a headline
 * rather than an artefact:
 *
 * 1. `open` is excluded. §16.6 scores it 100 so it orders correctly against the
 *    other mandatory beats within its round, but the walkout is the one beat
 *    that says nothing about how the fight went — "Here we go" is not what a
 *    player remembers about a bout six fights later.
 * 2. Ties go to the LATER beat. `finish` and `decision` also score 100, and
 *    both are terminal, so this is what makes a bout's headline the way it
 *    ended rather than the way it opened.
 *
 * An enormous exchange can outscore them (§16.6 scores it
 * `10 + 4 x damage + 3 x streak`, so it passes 100 at ~23 damage) and when it
 * does, that IS the headline — a round that violent is what the fight was about.
 *
 * Returns '' when there is nothing to quote, which is the degraded path from
 * §16.6: a bout whose narration pool failed to load still gets a ledger entry,
 * just without a sentence on it.
 */
export function headlineFrom(beats: readonly Beat[], lines: readonly NarratedLine[]): string {
  let best: NarratedLine | null = null;
  let bestSalience = -Infinity;
  for (const line of lines) {
    const beat = beats[line.beatIndex];
    if (!beat || beat.kind === 'open') continue;
    if (beat.salience >= bestSalience) {
      bestSalience = beat.salience;
      best = line;
    }
  }
  return best?.text ?? '';
}

export interface LedgerStamp {
  opponent: Fighter;
  headline: string;
}

/**
 * Stamp the ledger fields into a finished bout.
 *
 * Pure, and applied at the same seam `seed` is (career/bout.ts): the engine has
 * fighter A and fighter B, and only the career knows which of them the player
 * was watching from.
 */
export function withLedger(result: FightResult, stamp: LedgerStamp): FightResult {
  return {
    ...result,
    summary: {
      ...result.summary,
      opponentName: stamp.opponent.name,
      opponentFaceCode: stamp.opponent.face,
      opponentNickname: stamp.opponent.nickname,
      headline: stamp.headline,
    },
  };
}

/** One line of the ledger, as a screen wants to read it. */
export interface LedgerEntry {
  summary: FightSummary;
  /** Index in `fightHistory` — the bout number, zero-based. */
  index: number;
  outcome: 'win' | 'loss' | 'draw';
}

/** The career's fights, newest last, with the result read from the player's side. */
export function ledgerOf(history: readonly FightSummary[], playerId: string): LedgerEntry[] {
  return history.map((summary, index) => ({
    summary,
    index,
    outcome:
      summary.winnerId === null ? 'draw' : summary.winnerId === playerId ? 'win' : 'loss',
  }));
}

export interface Rival {
  name: string;
  faceCode: string;
  nickname: string | null;
  /** How many times they met. */
  meetings: number;
  /**
   * The head-to-head, from the player's side. Loop 8.7 splits `wins` and
   * `draws` out of what used to be `meetings - losses`, because a draw is not a
   * win and the screens were printing it as one.
   */
  wins: number;
  losses: number;
  draws: number;
  /** The headline from the meeting that stung most — the last loss to them. */
  headline: string;
}

/**
 * §8.5's "rival you never beat", derived rather than tracked.
 *
 * The ranking rule, in order: most losses to that opponent, then most meetings,
 * then the MOST RECENT loss. A man who beat you twice is a rival; between men
 * who each beat you once, the one still owed a rematch is the last one to do it,
 * not the first. (Ranking by earliest instead named a fighter from twenty bouts
 * ago in a career whose most recent loss was five bouts back — the derivation
 * was right and the tie-break was reading the career backwards.)
 *
 * Nobody the player has beaten more often than they have lost to qualifies:
 * §8.5's phrase is "the rival you never beat", and a fighter the player has
 * evened up with is a scalp, not unfinished business.
 *
 * Loop 8.7 fixes what "beaten" counts as, which the post-8.6 review handed
 * forward as a note rather than a fix. The test was `meetings - losses >=
 * losses`, and `meetings - losses` is wins PLUS DRAWS — so a fighter who beat
 * the player once and drew with them twice was filed as evened up, "a scalp",
 * and never named. A draw is not a beating; §8.5's phrase is the whole
 * specification and it says beat. Wins are counted as wins now, and a man the
 * player has never actually beaten stays a rival however many times they went
 * the distance together.
 *
 * Returns null for a career that never lost, which is a real outcome and not an
 * empty state to apologise for.
 *
 * Opponents are matched by NAME rather than by id: `generateOpponent` mints a
 * fresh id per bout, so two meetings with the same fighter share nothing else.
 * Name collisions across a 20-fight career are what `matchmaking.ts` already
 * guards against within a slate; across a career two men with one name is a
 * coincidence the ledger can live with.
 */
export function deriveRival(history: readonly FightSummary[], playerId: string): Rival | null {
  interface Head {
    meetings: number;
    losses: number;
    draws: number;
    last: FightSummary;
    lastLoss: FightSummary | null;
    /** Position in `fightHistory` of the last loss — the recency tie-break. */
    lastLossAt: number;
  }
  const byName = new Map<string, Head>();

  for (const [at, summary] of history.entries()) {
    if (!summary.opponentName) continue;
    const drew = summary.winnerId === null;
    const lost = !drew && summary.winnerId !== playerId;
    const entry = byName.get(summary.opponentName);
    if (entry) {
      entry.meetings++;
      if (drew) entry.draws++;
      if (lost) { entry.losses++; entry.lastLoss = summary; entry.lastLossAt = at; }
      entry.last = summary;
    } else {
      byName.set(summary.opponentName, {
        meetings: 1,
        losses: lost ? 1 : 0,
        draws: drew ? 1 : 0,
        last: summary,
        lastLoss: lost ? summary : null,
        lastLossAt: lost ? at : -1,
      });
    }
  }

  let best: (Head & { name: string }) | null = null;
  for (const [name, entry] of byName) {
    if (entry.losses === 0) continue;
    const wins = entry.meetings - entry.losses - entry.draws;
    if (wins >= entry.losses) continue; // never beaten them more than they beat you
    const better =
      best === null ||
      entry.losses > best.losses ||
      (entry.losses === best.losses &&
        (entry.meetings > best.meetings ||
          (entry.meetings === best.meetings && entry.lastLossAt > best.lastLossAt)));
    if (better) best = { name, ...entry };
  }
  if (!best) return null;

  const source = best.lastLoss ?? best.last;
  return {
    name: best.name,
    faceCode: source.opponentFaceCode,
    nickname: source.opponentNickname,
    meetings: best.meetings,
    wins: best.meetings - best.losses - best.draws,
    losses: best.losses,
    draws: best.draws,
    headline: source.headline,
  };
}

/**
 * §8.5's "three highlight fight-moments".
 *
 * The three most recent bouts that produced a headline and a result the player
 * would tell someone about — wins first, then anything with a finish in it.
 * Deliberately not "the three highest-salience beats of the career": salience
 * is not persisted, and persisting it to rank three strings would be storing a
 * number to sort text that is already ordered by when it happened.
 */
export function highlightsOf(history: readonly FightSummary[], playerId: string, count = 3): FightSummary[] {
  const scored = history
    .map((summary, index) => {
      const won = summary.winnerId === playerId;
      const finished = summary.method === 'KO' || summary.method === 'TKO' || summary.method === 'SUB';
      return { summary, index, score: (won ? 2 : 0) + (finished ? 1 : 0) };
    })
    .filter((entry) => entry.summary.headline !== '');

  return scored
    .sort((a, b) => b.score - a.score || b.index - a.index)
    .slice(0, count)
    .map((entry) => entry.summary);
}
