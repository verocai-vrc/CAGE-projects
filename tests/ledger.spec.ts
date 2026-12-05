// Loop 7.17 — the ledger (DESIGN.md §16.5, §8.5).
//
// Two of these matter more than the rest, and both are §2 rules rather than
// feature checks:
//
//   - Nothing that must not be persisted is persisted. §2 discards event logs
//     after playback; §15.4 keeps wear derived; §16.6 keeps beats and lines out
//     of the save entirely. The ledger is the first thing that puts fight-shaped
//     data into a save file at all, so it is the first thing that could break
//     any of them.
//   - It costs what §16.5 says it costs, measured on a real career.

import { describe, expect, it } from 'vitest';
import { archetypes, balance, namePools, amateurMoments } from '../src/content';
import { loadNarration } from '../src/content/narration';
import { runBout } from '../src/career/bout';
import { deriveRival, headlineFrom, highlightsOf, ledgerOf, withLedger } from '../src/career/ledger';
import { generateOpponent, offerQuality } from '../src/career/matchmaking';
import { applyAftermath, checkRetirement, startCareer } from '../src/career/progression';
import { careerRng, originRng } from '../src/career/seed';
import { rollRandomOrigin } from '../src/career/origin';
import { sponsorPurseMultiplier } from '../src/career/life';
import { classifyCut, initialCutProgress } from '../src/career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { extractBeats } from '../src/narration/beats';
import { narrateBeats } from '../src/narration/select';
import { CareerStateSchema } from '../src/state/schema';
import type { CareerState } from '../src/state/store';
import type { FightSummary } from '../src/engine/types';

const pool = await loadNarration();

/** A whole career, played the way the hub and fight night play one. */
function playCareer(seed: string, maxFights = 20): CareerState {
  const origin = rollRandomOrigin(amateurMoments, originRng(seed));
  const face = serializeFaceCode(faceFromSeed(originRng(seed)));
  let career = startCareer(origin, seed, 'player-1', 'Your Fighter', { face });

  for (let index = 0; index < maxFights; index++) {
    if (career.retired || !career.player) break;
    const player = career.player;
    const opponent = generateOpponent(
      archetypes, namePools,
      careerRng(career.seed, 'opponent', index),
      { weightClass: player.weightClass, idPrefix: 'opp' },
      (rng) => serializeFaceCode(faceFromSeed(rng)),
    );
    const { result, seed: boutSeed } = runBout({
      careerSeed: career.seed, index, player, opponent,
      cutQuality: classifyCut(career.weightCutProgress, balance),
      tier: 'main', plans: {}, tactics: {}, cutWork: {}, prompts: {},
    });
    const beats = extractBeats(result);
    const lines = narrateBeats(beats, pool, {
      boutSeed,
      a: { name: player.name, nickname: player.nickname, gym: 'Ironside MMA', record: '0-0' },
      b: { name: opponent.name, nickname: opponent.nickname, gym: null, record: '0-0' },
      facts: career.coach ? { temperament: career.coach.temperament } : undefined,
    });
    const filed = withLedger(result, { opponent, headline: headlineFrom(beats, lines) });
    const offer = offerQuality(
      career.ranking, career.hype, balance, sponsorPurseMultiplier(career.lifeBars),
    );
    const after = applyAftermath(
      career, player, filed, offer, balance, careerRng(career.seed, 'injury', index),
    );
    career = {
      ...after,
      retired: checkRetirement(after, balance),
      weightCutProgress: initialCutProgress,
      activeBout: null,
    };
  }
  return career;
}

const career = playCareer('LEDGERONE');

// --- what a ledger entry holds ------------------------------------------------

describe('every fight leaves something a player would recognise (§16.5)', () => {
  it('records a name, a face, and the sentence that fired', () => {
    expect(career.fightHistory.length).toBeGreaterThanOrEqual(10);
    for (const summary of career.fightHistory) {
      expect(summary.opponentName, 'an entry with no opponent name').not.toBe('');
      expect(summary.opponentFaceCode).toMatch(/^[0-9a-z]{12}$/);
      expect(summary.headline, 'an entry with no headline').not.toBe('');
    }
  });

  it('the headline is a line the player actually read, never a generated one', () => {
    // §16.5: "The player's memory is made of the sentence they actually read at
    // the time." So every headline has to BE one of the authored lines with its
    // slots filled — which is only true because it is lifted out of the bout's
    // narration rather than composed for the ledger.
    //
    // Matched on the literal fragments a template is made of, in order, rather
    // than by compiling the template into a regex: a template is content, and
    // content is allowed to contain regex metacharacters.
    const templates = pool.map((line) => line.text.split(/\{[A-Z_]+\}/));

    for (const summary of career.fightHistory) {
      const headline = summary.headline;
      const matched = templates.some((fragments) => {
        let at = 0;
        for (const [i, fragment] of fragments.entries()) {
          if (fragment === '') continue;
          const found = headline.indexOf(fragment, at);
          if (found === -1) return false;
          // The first fragment must open the line, or a short fragment matches
          // almost anything.
          if (i === 0 && found !== 0) return false;
          at = found + fragment.length;
        }
        const last = fragments[fragments.length - 1];
        return last === '' || headline.endsWith(last);
      });
      expect(matched, `headline is not an authored line: "${headline}"`).toBe(true);
    }
  });

  it('never quotes the walkout', () => {
    // The walkout scores 100 like the terminal beats do (§16.6 orders mandatory
    // beats against each other with it), so without the `open` exclusion in
    // headlineFrom every headline in the game would be a walkout line.
    const openings = pool
      .filter((line) => line.on === 'open')
      .map((line) => line.text.split(/\{[A-Z_]+\}/)[0])
      .filter((fragment) => fragment !== '');
    for (const summary of career.fightHistory) {
      for (const opening of openings) {
        expect(
          summary.headline.startsWith(opening),
          `a walkout line became a headline: "${summary.headline}"`,
        ).toBe(false);
      }
    }
  });

  it('headlineFrom is empty when there is nothing to quote', () => {
    // The degraded path: narration failed to load, the bout still gets an entry.
    expect(headlineFrom([], [])).toBe('');
  });
});

// --- §2 -----------------------------------------------------------------------

describe('§2: what a save must never contain', () => {
  const serialized = JSON.stringify(career);

  it('holds no event log', () => {
    // The single most expensive thing that could leak in. A bout is ~118 events.
    expect(serialized).not.toMatch(/"events"/);
    expect(serialized).not.toMatch(/"groundStrike"/);
    expect(serialized).not.toMatch(/"checkEnd"/);
    expect(serialized).not.toMatch(/"cornerCall"/);
  });

  it('holds no beats and no narration state', () => {
    expect(serialized).not.toMatch(/"salience"/);
    expect(serialized).not.toMatch(/"throughEvent"/);
    expect(serialized).not.toMatch(/"beatIndex"/);
    expect(serialized).not.toMatch(/"lineId"/);
  });

  it('holds no wear object — wear stays derived (§15.4)', () => {
    expect(serialized).not.toMatch(/"cauliflower"/);
    expect(serialized).not.toMatch(/"browScars"/);
    expect(serialized).not.toMatch(/"swelling"/);
    expect(serialized).not.toMatch(/"weathering"/);
  });

  it('round-trips through the save schema unchanged', () => {
    const parsed = CareerStateSchema.parse(JSON.parse(serialized));
    expect(parsed.fightHistory).toEqual(career.fightHistory);
  });
});

// --- the budget ---------------------------------------------------------------

describe('the ledger costs what §16.5 says it costs', () => {
  it('is under 150 bytes per fight across a full career', () => {
    // The Verify item, measured as the marginal cost: the same career with the
    // four fields blanked, against the same career with them filled.
    const blank = (summary: FightSummary): FightSummary => ({
      ...summary,
      opponentName: '',
      opponentFaceCode: '',
      opponentNickname: null,
      headline: '',
    });
    const withEntries = JSON.stringify(career.fightHistory).length;
    const without = JSON.stringify(career.fightHistory.map(blank)).length;
    const perFight = (withEntries - without) / career.fightHistory.length;
    console.log(
      `  ledger: ${career.fightHistory.length} fights, ${withEntries - without} bytes total, ` +
        `${perFight.toFixed(1)} bytes/fight`,
    );
    expect(perFight, `${perFight.toFixed(1)} bytes per fight`).toBeLessThanOrEqual(150);
  });

  it("a whole career's save stays in single-digit KB", () => {
    // §16.5 budgets "~3KB across a full career" for the ledger. The save as a
    // whole is what a player actually pays, and it is the number that would
    // notice if an event log ever leaked in.
    // Measured at 10.5KB for a 20-fight career, of which the ledger is 1.85KB.
    // The ceiling here is not a design budget — §15.9 has none for the save —
    // it is a tripwire: ONE retained event log is ~10KB on its own, so a save
    // that suddenly doubles is a save that kept something §2 says it must not.
    const bytes = JSON.stringify(career).length;
    console.log(`  save: ${bytes} bytes for a ${career.fightHistory.length}-fight career`);
    expect(bytes).toBeLessThan(16_000);
  });
});

// --- the rival ----------------------------------------------------------------

describe('§8.5\'s rival, derived rather than tracked', () => {
  const player = 'p';
  const entry = (over: Partial<FightSummary>): FightSummary => ({
    seed: 's', fighterAId: player, fighterBId: 'o',
    winnerId: null, method: 'UD', endRound: 3,
    scorecardTotals: [], knockdownsA: 0, knockdownsB: 0,
    opponentName: 'Someone', opponentFaceCode: '000000000000',
    opponentNickname: null, headline: 'It went the distance.',
    ...over,
  });

  it('is null for a career that never lost', () => {
    expect(deriveRival([entry({ winnerId: player })], player)).toBeNull();
    expect(deriveRival([], player)).toBeNull();
  });

  it('names the man with the most wins over the player', () => {
    const history = [
      entry({ opponentName: 'One Off', winnerId: 'o' }),
      entry({ opponentName: 'Nemesis', winnerId: 'o' }),
      entry({ opponentName: 'Nemesis', winnerId: 'o', headline: 'He taps! Nemesis gets it.' }),
    ];
    const rival = deriveRival(history, player);
    expect(rival?.name).toBe('Nemesis');
    expect(rival?.losses).toBe(2);
    expect(rival?.meetings).toBe(2);
    // The headline comes from the LAST loss, which is the one that still stings.
    expect(rival?.headline).toBe('He taps! Nemesis gets it.');
  });

  it('a man the player has beaten more often than not is not a rival', () => {
    // §8.5's phrase is "the rival you never beat". A fighter with a losing
    // record against the player is a scalp.
    const history = [
      entry({ opponentName: 'Old Foe', winnerId: 'o' }),
      entry({ opponentName: 'Old Foe', winnerId: player }),
      entry({ opponentName: 'Old Foe', winnerId: player }),
    ];
    expect(deriveRival(history, player)).toBeNull();
  });

  it('between one-off losses, names the most recent', () => {
    // The defect a played career surfaced: with eight losses to eight different
    // men, ranking by insertion order named the one from twenty bouts ago.
    const history = [
      entry({ opponentName: 'Long Ago', winnerId: 'o' }),
      entry({ opponentName: 'A Win', winnerId: player }),
      entry({ opponentName: 'Last Week', winnerId: 'o', headline: 'Lights out.' }),
    ];
    const rival = deriveRival(history, player);
    expect(rival?.name).toBe('Last Week');
    expect(rival?.headline).toBe('Lights out.');
  });

  it('a repeat beating outranks a more recent one-off', () => {
    const history = [
      entry({ opponentName: 'Twice', winnerId: 'o' }),
      entry({ opponentName: 'Twice', winnerId: 'o' }),
      entry({ opponentName: 'Once', winnerId: 'o' }),
    ];
    expect(deriveRival(history, player)?.name).toBe('Twice');
  });

  // Loop 8.7 — the note the post-8.6 review handed forward, now a fix.
  //
  // "`deriveRival` counts a draw as a win. It excludes an opponent when
  // `meetings - losses >= losses`, so a fighter who beat you once and drew with
  // you twice is filed as 'evened up — a scalp, not a rival'." §8.5's phrase is
  // "the rival you never beat", and a draw is not a beating.
  it('a draw is not a win: a man who beat you once and drew twice is still a rival', () => {
    const history = [
      entry({ opponentName: 'Unfinished', winnerId: 'o', headline: 'He gets the nod.' }),
      entry({ opponentName: 'Unfinished', winnerId: null }),
      entry({ opponentName: 'Unfinished', winnerId: null }),
    ];
    const rival = deriveRival(history, player);
    expect(rival?.name).toBe('Unfinished');
    expect(rival?.wins).toBe(0);
    expect(rival?.losses).toBe(1);
    expect(rival?.draws).toBe(2);
    expect(rival?.meetings).toBe(3);
  });

  it('but a real win still evens it up, however many draws sit beside it', () => {
    const history = [
      entry({ opponentName: 'Even', winnerId: 'o' }),
      entry({ opponentName: 'Even', winnerId: player }),
      entry({ opponentName: 'Even', winnerId: null }),
    ];
    expect(deriveRival(history, player)).toBeNull();
  });

  it('the head-to-head it reports adds up to the meetings it counted', () => {
    const history = [
      entry({ opponentName: 'Nemesis', winnerId: 'o' }),
      entry({ opponentName: 'Nemesis', winnerId: 'o' }),
      entry({ opponentName: 'Nemesis', winnerId: null }),
      entry({ opponentName: 'Nemesis', winnerId: player }),
    ];
    const rival = deriveRival(history, player)!;
    expect(rival.wins + rival.losses + rival.draws).toBe(rival.meetings);
    expect(rival.wins).toBe(1);
    expect(rival.draws).toBe(1);
  });

  it('a real career either has a rival with a losing head-to-head, or none', () => {
    const rival = deriveRival(career.fightHistory, career.player!.id);
    if (rival) {
      // Loop 8.7: against `wins`, not against `meetings - losses`. The old form
      // of this assertion was the bug written down as a check — it passed for a
      // rival the player had drawn with, because it counted those draws as wins
      // on both sides of the comparison.
      expect(rival.losses).toBeGreaterThan(rival.wins);
      expect(rival.wins + rival.losses + rival.draws).toBe(rival.meetings);
      expect(rival.name).not.toBe('');
    }
  });
});

// --- highlights ---------------------------------------------------------------

describe('§8.5\'s three highlight moments', () => {
  it('returns at most three, all with something to quote', () => {
    const highlights = highlightsOf(career.fightHistory, career.player!.id);
    expect(highlights.length).toBeLessThanOrEqual(3);
    for (const summary of highlights) expect(summary.headline).not.toBe('');
  });

  it('prefers a win, and a finish over a decision', () => {
    const player = 'p';
    const make = (name: string, winner: string | null, method: FightSummary['method']): FightSummary => ({
      seed: 's', fighterAId: player, fighterBId: 'o', winnerId: winner, method, endRound: 3,
      scorecardTotals: [], knockdownsA: 0, knockdownsB: 0,
      opponentName: name, opponentFaceCode: '000000000000', opponentNickname: null,
      headline: `about ${name}`,
    });
    const history = [
      make('a-loss-decision', 'o', 'UD'),
      make('a-win-decision', player, 'UD'),
      make('a-loss-ko', 'o', 'KO'),
      make('a-win-ko', player, 'KO'),
    ];
    const picked = highlightsOf(history, player).map((s) => s.opponentName);
    expect(picked[0]).toBe('a-win-ko');
    expect(picked).toContain('a-win-decision');
    expect(picked).not.toContain('a-loss-decision');
  });
});

// --- the ledger view ----------------------------------------------------------

describe('ledgerOf reads the result from the fighter it is handed', () => {
  it('labels wins, losses and draws', () => {
    const player = 'p';
    const base: FightSummary = {
      seed: 's', fighterAId: player, fighterBId: 'o', winnerId: null, method: 'UD', endRound: 3,
      scorecardTotals: [], knockdownsA: 0, knockdownsB: 0,
      opponentName: 'X', opponentFaceCode: '000000000000', opponentNickname: null, headline: 'h',
    };
    const entries = ledgerOf(
      [{ ...base, winnerId: player }, { ...base, winnerId: 'o' }, { ...base, winnerId: null }],
      player,
    );
    expect(entries.map((e) => e.outcome)).toEqual(['win', 'loss', 'draw']);
    expect(entries.map((e) => e.index)).toEqual([0, 1, 2]);
  });
});
