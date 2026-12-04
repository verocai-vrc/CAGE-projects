/// <reference types="node" />

// The raw-text rule: player-facing copy lives in the pt-BR catalogs and is
// reached through t() / tn(). This walks every src/**/*.tsx with the TypeScript
// compiler API and fails on letters written straight into JSX.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', 'src');

/** Paths under src/ still carrying raw text; Task 5 empties this list. */
export const PENDING_FILES: string[] = [
  'ui/components/BudgetSplit.tsx',
  'ui/components/ChoiceCard.tsx',
  'ui/components/CommentaryFeed.tsx',
  'ui/components/MomentBar.tsx',
  'ui/components/Scorecard.tsx',
  'ui/components/ScoutCard.tsx',
  'ui/components/TaleOfTheTape.tsx',
  'ui/components/Walkout.tsx',
  'ui/screens/AftermathScreen.tsx',
  'ui/screens/CampScreen.tsx',
  'ui/screens/CareerCardScreen.tsx',
  'ui/screens/FightScreen.tsx',
  'ui/screens/LadderScreen.tsx',
  'ui/screens/LifeScreen.tsx',
  'ui/screens/OffersScreen.tsx',
  'ui/screens/ScoutScreen.tsx',
];

const TEXT_ATTRIBUTES = new Set([
  'title',
  'label',
  'eyebrow',
  'caption',
  'consequence',
  'instruction',
  'aria-label',
  'placeholder',
  'alt',
]);

const LETTER = /\p{L}/u;

function tsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (full === join(SRC, 'lab')) continue;
      out.push(...tsxFiles(full));
    } else if (name.endsWith('.tsx') && name !== 'KitScreen.tsx') {
      out.push(full);
    }
  }
  return out;
}

function hitsIn(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const hits: string[] = [];
  const rel = relative(join(SRC, '..'), file);
  const report = (node: ts.Node, what: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    hits.push(`${rel}:${line + 1} ${what}`);
  };
  // A literal with letters, also when it is a branch of `?:`, `&&`, `||` or `??`.
  const isText = (node: ts.Node): boolean => {
    if (ts.isParenthesizedExpression(node)) return isText(node.expression);
    if (ts.isConditionalExpression(node)) return isText(node.whenTrue) || isText(node.whenFalse);
    if (ts.isBinaryExpression(node)) return isText(node.right);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return LETTER.test(node.text);
    if (ts.isTemplateExpression(node)) {
      return [node.head, ...node.templateSpans.map((s) => s.literal)].some((p) => LETTER.test(p.text));
    }
    return false;
  };

  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && LETTER.test(node.text)) {
      report(node, `JSX text "${node.text.trim().slice(0, 40)}"`);
    } else if (
      ts.isJsxAttribute(node) &&
      TEXT_ATTRIBUTES.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      LETTER.test(node.initializer.text)
    ) {
      report(node, `attribute ${node.name.getText(source)}="${node.initializer.text.slice(0, 40)}"`);
    } else if (ts.isJsxExpression(node) &&
      !ts.isJsxAttribute(node.parent) &&
      node.expression &&
      isText(node.expression)) {
      report(node, 'string literal in JSX expression');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

describe('raw-text rule', () => {
  const pending = new Set(PENDING_FILES.map((f) => join(SRC, f)));

  it('lists only files that exist and still have raw text', () => {
    for (const f of PENDING_FILES) {
      expect(hitsIn(join(SRC, f)).length, `${f} is clean; remove it from PENDING_FILES`).toBeGreaterThan(0);
    }
  });

  it('finds no raw text in JSX outside PENDING_FILES', () => {
    const hits = tsxFiles(SRC)
      .filter((f) => !pending.has(f))
      .flatMap(hitsIn);
    expect(hits).toEqual([]);
  });
});
