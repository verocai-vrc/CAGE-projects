// session.ts — Loop 7.1: the wiring that makes persistence actually run.
//
// persist.ts has been complete and tested since Loop 3.1 and called by no
// application code — `loadCareer`/`saveCareer` appeared only in
// tests/persist.spec.ts. Nothing was ever written, so nothing ever survived a
// reload. This is the twenty lines that were missing.
//
// Deliberately not a hook and not a component: hydration has to happen once,
// before the first render, and a `useEffect` in App would let the empty initial
// state paint first and — worse — let the autosave subscription overwrite a real
// save with that empty state before the load landed. main.tsx calls this ahead
// of `render`.

import { clearCareer, loadCareer, saveCareer, saveCareerImmediate, type LoadStatus } from './persist';
import { loadSettings, saveSettings } from './settings';
import { useCageStore } from './store';

let loadStatus: LoadStatus = 'empty';
let started = false;

/**
 * Why the session started the way it did — 'empty' on a first run, 'loaded'
 * when a save was restored, 'discarded' when one existed and could not be used.
 *
 * §16.2 routes this to the title screen so a dropped save gets a plain
 * explanation rather than a silent restart. That screen is Loop 8.2; until it
 * exists this is recorded rather than displayed, which is the honest order —
 * the status has to be captured at hydration time or it is gone.
 */
export function sessionLoadStatus(): LoadStatus {
  return loadStatus;
}

/**
 * Restore any saved career into the store, then keep the store written back.
 *
 * Idempotent: calling it twice is a no-op, so a hot reload in dev does not end
 * up with two subscriptions racing to write the same key.
 */
export function startSession(storage?: Storage): LoadStatus {
  if (started) return loadStatus;
  started = true;

  // Passing `undefined` through falls to persist.ts's own default parameter
  // (window.localStorage), so tests can inject a storage without app code
  // needing to know one exists.
  const result = loadCareer(storage);
  loadStatus = result.status;
  if (result.status === 'loaded') {
    useCageStore.getState().setCareer(result.career);
  }

  // Every store change is written back, debounced inside saveCareer (500ms) so
  // a BudgetSplit drag does not hit localStorage on every pointer move.
  //
  // Subscribing AFTER hydration matters: subscribing first would fire on the
  // hydrating `setCareer` and write the save back over itself, which is
  // harmless today but stops being harmless the moment a migration rewrites
  // state on load.
  // Loop 8.8: preferences load before anything renders, so a player who chose
  // larger text never sees one frame at the default size.
  const settingsStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (settingsStorage) useCageStore.getState().updateSettings(loadSettings(settingsStorage));

  useCageStore.subscribe((state, prev) => {
    if (state.settings !== prev.settings && settingsStorage) saveSettings(state.settings, settingsStorage);
    if (state.career === prev.career) return;
    saveCareer(state.career, storage);
  });

  // Loop 8.7: flush on the way out, which the post-8.6 review handed forward.
  //
  // The subscription above is debounced 500ms, and nothing wrote on unload — so
  // a tab closed inside that window lost the last change. §14 accepts that
  // losing a save costs one session, which is why this was recorded as a trade
  // rather than a defect; what it is not is a trade anybody chose. The window
  // is at its worst at exactly the two moments a run has something to lose: the
  // round a bout resumes from, and the fight that just retired the fighter.
  //
  // `pagehide` rather than `beforeunload`: it is the event that actually fires
  // on mobile Safari's back-forward cache path, where `beforeunload` does not,
  // and it does not risk a browser dialog. `saveCareerImmediate` bypasses the
  // debounce and clears its pending timer, so this cannot race the write it is
  // standing in for.
  //
  // Guarded on `window` because `startSession` is called from tests with an
  // injected storage and no DOM.
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      saveCareerImmediate(useCageStore.getState().career, storage);
    });
  }

  return loadStatus;
}

/** Test seam: forget that a session was started. Never called by app code. */
/**
 * Loop 8.8: wipe save. Returns the game to the title's NO-SAVE branch — not the
 * "discarded" one, which says "we couldn't read your last run" and would be a
 * lie about a run the player deleted on purpose.
 *
 * Order matters. `resetCareer` makes the subscription above schedule a debounced
 * save of the empty career; `clearCareer` then cancels that timer and removes
 * the key, so nothing writes an empty envelope back afterwards. Settings live
 * under their own key and are untouched.
 */
export function wipeSave(storage?: Storage): void {
  useCageStore.getState().resetCareer();
  clearCareer(storage);
  loadStatus = 'empty';
}

export function resetSessionForTests(): void {
  started = false;
  loadStatus = 'empty';
}
