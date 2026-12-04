// prefs.ts — Loop 8.8: where the settings slice meets the document.
//
// Two consumers, one answer. CSS reads reduced motion from a `data-rm`
// attribute on <html> (index.css); JS reads it from `prefersReducedMotion()`.
// Both are fed by `reducedMotionFor` (state/settings.ts), which takes the OS
// media feature as an INPUT rather than racing it. Before this loop the CSS
// keyed on `@media (prefers-reduced-motion)` and the JS on `matchMedia`
// separately, and neither had anywhere to put "the player said so".

import { useCageStore } from '../state/store';
import { reducedMotionFor, TEXT_SCALE, type Settings } from '../state/settings';

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';

function systemQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(REDUCE_QUERY)
    : null;
}

/** §15.7's "is motion reduced right now" — the OS feature, unless the player
 *  overrode it in `#/settings`. Every JS motion gate in the game calls this. */
export function prefersReducedMotion(): boolean {
  return reducedMotionFor(useCageStore.getState().settings.motion, systemQuery()?.matches ?? false);
}

export function applyDocumentSettings(settings: Settings, root: HTMLElement = document.documentElement): void {
  root.toggleAttribute('data-rm', reducedMotionFor(settings.motion, systemQuery()?.matches ?? false));
  root.style.fontSize = settings.textSize === 'normal' ? '' : TEXT_SCALE[settings.textSize];
}

/** Applies now, then follows both inputs: the settings slice, and the OS
 *  feature (a player can flip it mid-session, and `system` must follow). */
export function startDocumentSettings(): void {
  const apply = () => applyDocumentSettings(useCageStore.getState().settings);
  apply();
  useCageStore.subscribe((state, prev) => {
    if (state.settings !== prev.settings) apply();
  });
  systemQuery()?.addEventListener('change', apply);
}
