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
  'ui/components/CornerChoice.tsx',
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

/** A literal with letters, also as a branch of `?:`, `&&`, `||`, `??` or `+`. */
function isText(node: ts.Node): boolean {
  if (ts.isParenthesizedExpression(node)) return isText(node.expression);
  if (ts.isConditionalExpression(node)) return isText(node.whenTrue) || isText(node.whenFalse);
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    const leftCounts =
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.QuestionQuestionToken ||
      op === ts.SyntaxKind.PlusToken;
    return isText(node.right) || (leftCounts && isText(node.left));
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return LETTER.test(node.text);
  if (ts.isTemplateExpression(node)) {
    return [node.head, ...node.templateSpans.map((s) => s.literal)].some((p) => LETTER.test(p.text));
  }
  return false;
}

/** The checker: raw-text hits ("file:line what") in one TSX source text. */
export function findRawText(fileName: string, text: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const hits: string[] = [];
  const report = (node: ts.Node, what: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    hits.push(`${fileName}:${line + 1} ${what}`);
  };
  const propName = (name: ts.PropertyName): string =>
    ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : '';

  // Text-bearing properties of object literals handed to a JSX attribute, such
  // as Screen's `back={{ label: '...', href }}`.
  const visitObjects = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      TEXT_ATTRIBUTES.has(propName(node.name)) &&
      isText(node.initializer)
    ) {
      report(node, `object property ${propName(node.name)}`);
    }
    ts.forEachChild(node, visitObjects);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node) && LETTER.test(node.text)) {
      report(node, `JSX text "${node.text.trim().slice(0, 40)}"`);
    } else if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(source);
      const init = node.initializer;
      if (TEXT_ATTRIBUTES.has(name) && ts.isStringLiteral(init) && LETTER.test(init.text)) {
        report(node, `attribute ${name}="${init.text.slice(0, 40)}"`);
      } else if (ts.isJsxExpression(init) && init.expression) {
        if (TEXT_ATTRIBUTES.has(name) && isText(init.expression)) {
          report(node, `attribute ${name}={...} holds a string literal`);
        }
        visitObjects(init.expression);
      }
    } else if (
      ts.isJsxExpression(node) &&
      !ts.isJsxAttribute(node.parent) &&
      node.expression &&
      isText(node.expression)
    ) {
      report(node, 'string literal in JSX expression');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function hitsIn(file: string): string[] {
  return findRawText(relative(join(SRC, '..'), file), readFileSync(file, 'utf8'));
}

describe('raw-text rule: the checker flags each form', () => {
  const flagged = (code: string) => findRawText('x.tsx', `const A = () => ${code};`);

  it.each([
    ['raw JSX text', '<p>Hello there</p>'],
    ['a literal attribute', '<Sheet title="Standing" />'],
    ['a template attribute', '<Button aria-label={`Previous ${x}`} />'],
    ['a plain string in an attribute expression', "<Row label={'Text'} />"],
    ['a ternary attribute', "<Screen title={failed ? \"That screen didn't load\" : 'Loading'} />"],
    ['an object-literal back label', "<Screen back={{ href: '/', label: 'Career file' }} />"],
    ['a child literal', "<p>{'Hello'}</p>"],
    ['a child ternary', "<p>{ok ? 'Yes' : 'No'}</p>"],
    ['a left-hand ||', "<p>{'Fallback' || name}</p>"],
    ['a left-hand ??', "<p>{'Fallback' ?? name}</p>"],
  ])('%s', (_name, code) => {
    expect(flagged(code).length).toBeGreaterThan(0);
  });

  it.each([
    ['catalog calls', "<Sheet title={t('a.b')}>{t('c.d')}</Sheet>"],
    ['class and href strings', '<a class={`row-${n}`} href={`#a-${n}`} />'],
    ['a non-text object property', "<Screen back={{ href: '/hub', label: t('a.b') }} />"],
    ['symbols only', '<span>{" · "}</span>'],
  ])('%s are not text', (_name, code) => {
    expect(flagged(code)).toEqual([]);
  });
});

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
