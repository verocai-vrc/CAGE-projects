/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatDate, formatMoney, formatNumber, mergeCatalogs, t, tn } from '../src/i18n';

describe('language core', () => {
  it('fills named placeholders and throws on a missing var', () => {
    expect(t('common.week', { n: 3 })).toBe('Semana 3');
    expect(() => t('common.week')).toThrow(/n/);
  });

  it('picks the plural form, with an explicit zero', () => {
    expect(tn('common.fights', 0)).toBe('nenhuma luta');
    expect(tn('common.fights', 1)).toBe('1 luta');
    expect(tn('common.fights', 2)).toBe('2 lutas');
  });

  it('throws when a plural key is missing', () => {
    expect(() => tn('common.nothing', 2)).toThrow(/common\.nothing/);
  });

  it('formats numbers, money and dates for pt-BR', () => {
    expect(formatNumber(12800)).toBe('12.800');
    expect(formatMoney(12800)).toBe('US$ 12.800');
    expect(formatDate('2026-12-04')).toBe('04/12/2026');
  });

  it('rejects a duplicate key across catalogs', () => {
    expect(() => mergeCatalogs([{ 'a.b': 'x' }, { 'a.b': 'y' }])).toThrow(/a\.b/);
  });

  it('declares the document language as pt-BR', () => {
    expect(readFileSync('index.html', 'utf8')).toMatch(/<html lang="pt-BR"/);
  });
});
