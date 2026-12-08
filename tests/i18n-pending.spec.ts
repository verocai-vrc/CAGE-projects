/// <reference types="node" />

// Content that still reaches the player in English is listed in
// src/i18n/pending.json. The list only ever shrinks: later milestones convert
// an entry and delete it from the file, and nothing new may be added.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import pending from '../src/i18n/pending.json';
import { amateurMoments, archetypes, attributeMeta, judges } from '../src/content';
import { DESCRIPTORS } from '../src/career/identity';
import { computeCareerCardData, formatShareText } from '../src/career/shareCard';
import { initialCareerState } from '../src/state/store';
import { hasMessage, t, type MessageKey } from '../src/i18n';
import {
  descriptorLabel,
  judgeName,
  weaknessText,
} from '../src/i18n/content';

const ROOT = join(__dirname, '..');

const ALLOWED_PENDING = [
  'src/content/events/life.json',
  'src/content/events/amateur.json',
  'src/content/narration',
  'src/content/names/nicknames.json',
];

describe('the pending-content list', () => {
  it('lists only paths that exist', () => {
    for (const path of pending.files) expect(existsSync(join(ROOT, path)), path).toBe(true);
  });

  it('is a subset of what the milestone started with', () => {
    for (const path of pending.files) expect(ALLOWED_PENDING, path).toContain(path);
  });
});

describe('content display text', () => {
  it('names every archetype, attribute, judge and descriptor in pt-BR', () => {
    for (const a of archetypes) expect(hasMessage(`content.archetype.${a.id}.name`), a.id).toBe(true);
    for (const a of attributeMeta) expect(hasMessage(`content.attribute.${a.id}.label`), a.id).toBe(true);
    for (const j of judges) expect(judgeName(j.id)).toBe(j.name);
    for (const d of DESCRIPTORS) expect(descriptorLabel(d.id).length).toBeGreaterThan(0);
  });

  it('has a sentence for every weakness the amateur content can assign', () => {
    const ids = JSON.stringify(amateurMoments).match(/"weakness":"([^"]+)"/g) ?? [];
    expect(ids.length).toBeGreaterThan(0);
    for (const raw of ids) {
      const id = raw.replace(/"weakness":"|"/g, '');
      expect(weaknessText(id), id).not.toMatch(/-/);
    }
  });

  it('names the three card tiers', () => {
    for (const tier of ['prelim', 'main', 'title'] as const) {
      expect(t(`tier.${tier}` as MessageKey).length).toBeGreaterThan(0);
    }
  });
});

describe('ids the engine and content can emit', () => {
  it.each([
    ['fight methods', 'content.method.', ['KO', 'TKO', 'SUB', 'UD', 'SD', 'MD', 'DRAW']],
    ['injury body parts', 'content.bodyPart.', ['hand', 'foot', 'knee', 'shoulder', 'ribs', 'eye', 'nose']],
    ['nationalities', 'content.nationality.', ['USA', 'Brazil', 'Japan', 'Ireland', 'Poland']],
    ['stances', 'content.stance.', ['orthodox', 'southpaw']],
    ['corner tactics', 'fight.tactic.', ['pressPace', 'shootTakedowns', 'protectLead', 'headhunt', 'balanced']],
    ['positions', 'fight.position.', ['standing', 'clinch', 'topControl', 'bottomControl']],
  ])('has text for every one of the %s', (_name, prefix, ids) => {
    for (const id of ids) expect(hasMessage(`${prefix}${id}`), `${prefix}${id}`).toBe(true);
  });
});

describe('the share text', () => {
  const card = computeCareerCardData({
    ...initialCareerState,
    player: {
      id: 'p',
      name: 'Seu lutador',
      nickname: null,
      nationality: 'usa',
      face: '000000000',
      weightClass: 'lightweight',
      stance: 'orthodox',
      attributes: {
        power: 50, technique: 50, speed: 50, wrestling: 50, groundControl: 50, chin: 50, cardio: 50, fightIQ: 50,
      },
      archetype: 'striker',
      weakness: null,
      record: { wins: 9, losses: 3, draws: 1, noContests: 0 },
      traits: [],
      condition: { health: 100, injuries: [] },
    },
    ranking: 2,
    purse: 187_400,
    retired: true,
  })!;
  const text = formatShareText(card, 'Seu lutador');

  it('has no English words from the old labels', () => {
    expect(text).not.toMatch(/\b(Record|Wins|Losses|Grade|Retired|Active|Unranked|finishes)\b/);
  });

  it('renders the purse in dollars the pt-BR way', () => {
    expect(text).toContain('US$ 187.400');
  });

  it('names the archetype instead of printing its id', () => {
    expect(text).toContain('Trocador');
    expect(text).not.toContain('striker');
  });
});

describe('the catalog tidy-ups', () => {
  it('uses one demonstrative in the load-failure message', () => {
    const body = t('app.error.body');
    expect(body).not.toMatch(/\bneste\b.*\bnesse\b|\bnesse\b.*\bneste\b/);
  });

  it('writes the default fighter name with a lower-case l', () => {
    expect(t('newrun.defaultName')).toBe('Seu lutador');
  });
});

// Keep the file reachable for readers who open the JSON directly.
describe('pending.json', () => {
  it('has the documented shape', () => {
    const raw = JSON.parse(readFileSync(join(ROOT, 'src/i18n/pending.json'), 'utf8')) as { files: string[] };
    expect(Array.isArray(raw.files)).toBe(true);
  });
});

it('the commentary and the nicknames are no longer pending (Loop 9.15)', () => {
  expect(pending.files).not.toContain('src/content/narration');
  expect(pending.files).not.toContain('src/content/names/nicknames.json');
});
