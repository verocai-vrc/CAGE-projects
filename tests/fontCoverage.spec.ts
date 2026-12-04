// Loop 9.2 — the self-hosted font subsets must cover every character pt-BR text can use.
// The README's UNI line is the single source; coverage.json mirrors it for tooling.

/// <reference types="node" />

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FONTS = join(ROOT, 'src/ui/styles/fonts');

const readme = readFileSync(join(FONTS, 'README.md'), 'utf8');
const readmeUni = /^UNI="([^"]+)"/m.exec(readme)?.[1] ?? '';

function parseRanges(uni: string): [number, number][] {
  return uni.split(',').map((part) => {
    const [lo, hi] = part.replace(/U\+/gi, '').split('-');
    const a = parseInt(lo, 16);
    return [a, hi ? parseInt(hi, 16) : a];
  });
}

const ranges = parseRanges(readmeUni);
const covered = (ch: string): boolean => {
  const cp = ch.codePointAt(0) as number;
  return ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
};

function jsonFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) jsonFiles(p, out);
    else if (e.name.endsWith('.json')) out.push(p);
  }
  return out;
}

function ptBrFiles(): string[] {
  const files = jsonFiles(join(ROOT, 'src/i18n/pt-BR'));
  const walk = (dir: string, inPtBr: boolean): void => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p, inPtBr || e.name === 'pt-BR');
      else if (inPtBr && e.name.endsWith('.json')) files.push(p);
    }
  };
  walk(join(ROOT, 'src/content'), false);
  return files;
}

describe('font coverage', () => {
  it('README has a UNI line', () => {
    expect(readmeUni).not.toBe('');
  });

  it('coverage.json matches the README UNI line exactly', () => {
    const json = JSON.parse(readFileSync(join(FONTS, 'coverage.json'), 'utf8')) as { unicodes: string };
    expect(json.unicodes).toBe(readmeUni);
  });

  it('covers ª and º', () => {
    expect(covered('ª')).toBe(true);
    expect(covered('º')).toBe(true);
  });

  it('covers every character in every pt-BR catalog and pt-BR content file', () => {
    const chars = new Set<string>();
    for (const f of ptBrFiles()) for (const ch of readFileSync(f, 'utf8')) chars.add(ch);
    for (const ch of chars) {
      if (ch === '\n' || ch === '\r' || ch === '\t') continue;
      expect(covered(ch), `U+${(ch.codePointAt(0) as number).toString(16).toUpperCase()} ${ch}`).toBe(true);
    }
  });
});
