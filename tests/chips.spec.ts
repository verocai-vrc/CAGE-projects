// Loop 9.14 — the consequence chip on a prompt card, read from the action's own data.

import { describe, expect, it } from 'vitest';
import { actions } from '../src/content';
import { actionById } from '../src/engine';
import { actionChip } from '../src/fight/chips';
import { hasMessage } from '../src/i18n';
import { actionName } from '../src/i18n/content';

describe('actionChip', () => {
  it('actionChip summarises the action from its own data', () => {
    expect(actionChip(actionById('pressure'))).toBe('+ ataque · − fôlego');
    expect(actionChip(actionById('drive'))).toBe('queda · − fôlego se falhar');
    expect(actionChip(actionById('cover'))).toBe('+ defesa · − ataque');
    expect(actionChip(actionById('swarm'))).toBe('+ ataque · − fôlego');
  });

  it('every action has a chip, and none leaks an id or a number', () => {
    for (const action of actions) {
      const chip = actionChip(action);
      expect(chip.length).toBeGreaterThan(0);
      expect(chip).not.toMatch(/undefined|\d|[a-z][A-Z]/);
    }
  });
});

describe('actionName', () => {
  it('every action in the catalogue has its own pt-BR name', () => {
    for (const action of actions) expect(hasMessage(`prompts.action.${action.id}`), action.id).toBe(true);
    expect(actionName('shoot')).toBe('Entrar na queda');
    expect(actionName('sprawl')).toBe('Sprawl');
  });
});
