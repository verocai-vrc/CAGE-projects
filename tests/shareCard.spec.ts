import { describe, expect, it } from 'vitest';
import { amateurMoments, archetypes, balance, namePools } from '../src/content';
import { lifeEvents } from '../src/content/lifeDeck';
import { runBout } from '../src/career/bout';
import { buildDailySetup } from '../src/career/daily';
import { withLedger } from '../src/career/ledger';
import { sponsorPurseMultiplier } from '../src/career/life';
import { generateOpponent, offerQuality } from '../src/career/matchmaking';
import { applyAftermath, checkRetirement, startCareer } from '../src/career/progression';
import { careerRng } from '../src/career/seed';
import { classifyCut, initialCutProgress } from '../src/career/weightcut';
import { faceFromSeed, serializeFaceCode } from '../src/ui/portrait/faceCode';
import { computeCareerCardData, formatShareText } from '../src/career/shareCard';
import type { Fighter } from '../src/engine/types';
import type { FightSummary } from '../src/engine/types';
import { initialCareerState, type CareerState } from '../src/state/store';

const player: Fighter = {
  id: 'player-1',
  name: 'Your Fighter',
  nickname: null,
  nationality: 'USA',
  face: '000000000',
  weightClass: 'lightweight',
  stance: 'orthodox',
  attributes: {
    power: 50,
    technique: 50,
    speed: 50,
    wrestling: 50,
    groundControl: 50,
    chin: 50,
    cardio: 50,
    fightIQ: 50,
  },
  archetype: 'striker',
  weakness: null,
  record: { wins: 0, losses: 0, draws: 0, noContests: 0 },
  traits: [],
  condition: { health: 100, injuries: [] },
};

function fightSummary(overrides: Partial<FightSummary>): FightSummary {
  return {
    seed: 'internal-seed-should-not-leak',
    fighterAId: 'player-1',
    fighterBId: 'opp-internal-id-should-not-leak',
    winnerId: 'player-1',
    method: 'UD',
    endRound: 3,
    scorecardTotals: [],
    knockdownsA: 0,
    knockdownsB: 0,
    opponentName: 'Fixture Opponent',
    opponentFaceCode: '000000000000',
    opponentNickname: null,
    headline: '',
    ...overrides,
  };
}

describe('computeCareerCardData', () => {
  it('returns null when there is no active player', () => {
    expect(computeCareerCardData(initialCareerState)).toBeNull();
  });

  it('computes record, finishes, and grade from fight history for a dominant run', () => {
    const career: CareerState = {
      ...initialCareerState,
      player: { ...player, record: { wins: 5, losses: 0, draws: 0, noContests: 0 } },
      ranking: 1,
      purse: 250000,
      retired: true,
      fightHistory: [
        fightSummary({ winnerId: 'player-1', method: 'KO' }),
        fightSummary({ winnerId: 'player-1', method: 'TKO' }),
        fightSummary({ winnerId: 'player-1', method: 'SUB' }),
        fightSummary({ winnerId: 'player-1', method: 'UD' }),
        fightSummary({ winnerId: 'player-1', method: 'SD' }),
      ],
    };
    const card = computeCareerCardData(career);
    expect(card).not.toBeNull();
    expect(card!.finishes).toBe(3);
    expect(card!.wins).toBe(5);
    expect(card!.grade).toBe('S');
    expect(card!.fightGlyphs).toEqual([
      'win-finish',
      'win-finish',
      'win-finish',
      'win-decision',
      'win-decision',
    ]);
  });

  it('computes a low grade for an early, loss-heavy run', () => {
    const career: CareerState = {
      ...initialCareerState,
      player: { ...player, record: { wins: 1, losses: 3, draws: 0, noContests: 0 } },
      ranking: null,
      purse: 5000,
      retired: true,
      fightHistory: [
        fightSummary({ winnerId: 'player-1', method: 'UD' }),
        fightSummary({ winnerId: 'opp-internal-id-should-not-leak', method: 'KO' }),
        fightSummary({ winnerId: 'opp-internal-id-should-not-leak', method: 'SUB' }),
        fightSummary({ winnerId: 'opp-internal-id-should-not-leak', method: 'UD' }),
      ],
    };
    const card = computeCareerCardData(career);
    expect(card!.grade).toBe('F');
    expect(card!.fightGlyphs).toEqual(['win-decision', 'loss', 'loss', 'loss']);
  });

  it('classifies a draw distinctly from a win or a loss', () => {
    const career: CareerState = {
      ...initialCareerState,
      player: { ...player, record: { wins: 0, losses: 0, draws: 1, noContests: 0 } },
      fightHistory: [fightSummary({ winnerId: null, method: 'DRAW' })],
    };
    expect(computeCareerCardData(career)!.fightGlyphs).toEqual(['draw']);
  });
});

describe('formatShareText', () => {
  it('produces visibly distinct text for a title win vs an early loss', () => {
    const titleRun = computeCareerCardData({
      ...initialCareerState,
      player: { ...player, record: { wins: 8, losses: 0, draws: 0, noContests: 0 } },
      ranking: 1,
      purse: 250000,
      retired: true,
      fightHistory: Array.from({ length: 8 }, () => fightSummary({ winnerId: 'player-1', method: 'KO' })),
    })!;
    const earlyLoss = computeCareerCardData({
      ...initialCareerState,
      player: { ...player, record: { wins: 0, losses: 1, draws: 0, noContests: 0 } },
      ranking: null,
      purse: 3000,
      retired: true,
      fightHistory: [fightSummary({ winnerId: 'opp-internal-id-should-not-leak', method: 'KO' })],
    })!;

    const titleText = formatShareText(titleRun, 'Your Fighter');
    const lossText = formatShareText(earlyLoss, 'Your Fighter');
    expect(titleText).not.toBe(lossText);
    expect(titleText).toContain('Nota S');
    expect(lossText).toContain('Nota F');
  });

  it('never leaks fighter ids, opponent ids, or seeds into the text', () => {
    const card = computeCareerCardData({
      ...initialCareerState,
      player: { ...player, record: { wins: 2, losses: 1, draws: 0, noContests: 0 } },
      ranking: 4,
      purse: 40000,
      fightHistory: [
        fightSummary({ winnerId: 'player-1', method: 'SUB' }),
        fightSummary({ winnerId: 'player-1', method: 'UD' }),
        fightSummary({ winnerId: 'opp-internal-id-should-not-leak', method: 'TKO' }),
      ],
    })!;
    const text = formatShareText(card, 'Your Fighter');
    expect(text).not.toContain('internal-seed-should-not-leak');
    expect(text).not.toContain('opp-internal-id-should-not-leak');
    expect(text).not.toContain('player-1');
    expect(text).not.toContain('{');
  });

  // Loop 8.7's verify: "share text copies clean with no ids or JSON". The test
  // above covers the ids for one hand-built career; this covers the shape of the
  // output for a REAL one, on the two failure modes a share button actually has
  // — pasting a fragment of the save, and pasting something that needs a
  // monospace column to make sense.
  it('is four lines of prose and glyphs, with no structural punctuation anywhere', () => {
    const card = computeCareerCardData({
      ...initialCareerState,
      player: { ...player, record: { wins: 9, losses: 3, draws: 1, noContests: 0 } },
      ranking: 2,
      purse: 187_400,
      retired: true,
      fightHistory: [
        fightSummary({ winnerId: 'player-1', method: 'KO' }),
        fightSummary({ winnerId: null, method: 'DRAW' }),
        fightSummary({ winnerId: 'opp-1', method: 'UD' }),
      ],
    })!;
    const text = formatShareText(card, 'Your Fighter');

    const lines = text.split('\n');
    expect(lines).toHaveLength(4);
    // No JSON, no arrays, no quoted keys. And no ids: every id this game mints
    // is a word followed by a hyphen and a suffix (`player-1`, `opp-3`,
    // `injury-k2f`), which is a shape the record's own `9-3-1` is not.
    expect(text).not.toMatch(/[{}[\]"\\]/);
    expect(text).not.toMatch(/[a-z]{3,}-[a-z0-9]/);
    // Nothing a paste into a chat window would mangle: no tabs, no trailing
    // whitespace, no blank lines in the middle.
    expect(text).not.toMatch(/\t| $|\n\n/m);
    // Every line carries something.
    expect(lines.every((line) => line.trim().length > 0)).toBe(true);
    // The numbers on it are the numbers on the card, not a second computation.
    expect(text).toContain('9-3-1');
    expect(text).toContain(`Nota ${card.grade}`);
    expect(text).toContain('#2');
  });

  it('renders a placeholder row rather than an empty line when no fights have happened yet', () => {
    const card = computeCareerCardData({ ...initialCareerState, player })!;
    const text = formatShareText(card, 'Your Fighter');
    expect(text.split('\n').at(-1)).toBe('—');
  });
});

// Loop 8.9: handed forward from 8.7. The daily is the one run two strangers can
// compare, so "the same way" has to mean the same card, byte for byte.
describe('the daily run card is reproducible', () => {
  it('two players who play the same daily the same way get identical share text', () => {
    const play = (): string => {
      const date = '2026-08-15';
      const { origin } = buildDailySetup(date, amateurMoments, lifeEvents);
      let career = startCareer(origin, date, 'player-1', 'Lutador');
      for (let index = 0; index < 6; index++) {
        const player = career.player!;
        const opponent = generateOpponent(
          archetypes, namePools,
          careerRng(career.seed, 'opponent', index),
          { weightClass: player.weightClass, idPrefix: 'opp' },
          (rng) => serializeFaceCode(faceFromSeed(rng)),
        );
        const { result } = runBout({
          careerSeed: career.seed, index, player, opponent,
          cutQuality: classifyCut(career.weightCutProgress, balance),
          tier: 'main', plans: {}, tactics: {}, cutWork: {}, prompts: {},
        });
        const filed = withLedger(result, { opponent, headline: 'Filed.' });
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
      return formatShareText(computeCareerCardData(career)!, 'Lutador');
    };
    const first = play();
    expect(first.length).toBeGreaterThan(0);
    expect(play()).toBe(first);
  });
});
