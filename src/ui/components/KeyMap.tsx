// KeyMap.tsx — Loop 8.8: §16.9's "`?` opens the key map".
//
// One list, two surfaces: the Keyboard sheet on `#/settings`, and a modal
// opened by `?` from anywhere — including fight night, which has no back path
// and so could never send the player to `#/settings` to read it. A <dialog>
// because the browser gives it focus trapping, Esc to close and focus return
// for free, and it costs no stylesheet: the File register's class and a Sheet
// are the whole look, so it reads as a filed form on either register.

import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import { Button } from './Button';
import { FormRow } from './FormRow';
import { Sheet } from './Sheet';

/** Every key the game binds, and nothing it does not. Kept beside the one
 *  listener that adds to it; tests/settings.spec.ts checks each handler's key
 *  appears here. */
export const KEY_MAP: readonly (readonly [keys: string, action: string])[] = [
  ['Tab · Shift+Tab', t('keys.action.move')],
  [t('keys.key.press'), t('keys.action.press')],
  [t('keys.key.space'), t('keys.action.play')],
  ['→', t('keys.action.step')],
  [t('keys.key.any'), t('keys.action.skip')],
  ['← → ↑ ↓ · Home · End', t('keys.action.camp')],
  ['?', t('keys.action.open')],
  ['Esc', t('keys.action.close')],
];

export function KeyMapRows() {
  return (
    <>
      {KEY_MAP.map(([keys, action]) => (
        <FormRow key={keys} label={keys} value={action} />
      ))}
    </>
  );
}

/** Mounted once, at the app root. Ignores `?` typed into a field or pressed during a gesture. */
export function KeyMapDialog() {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== '?') return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest('input, textarea, select, [contenteditable]')) return;
      // A timed gesture keeps running behind a modal (its clock only pauses
      // when the page is hidden), so the key map waits until the pad is gone.
      if (document.querySelector('[data-gesture]')) return;
      const dialog = ref.current;
      if (!dialog || dialog.open) return;
      event.preventDefault();
      dialog.showModal();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <dialog
      ref={ref}
      id="key-map"
      aria-label={t('keys.aria')}
      class="reg-file"
      style={{ padding: 0, border: 0, background: 'transparent', color: 'var(--text)', width: 'min(92vw, 520px)' }}
    >
      <Sheet title={t('keys.title')}>
        <KeyMapRows />
        <form method="dialog" style={{ marginTop: 'var(--sp-4)' }}>
          <Button type="submit" variant="primary" block>{t('keys.close')}</Button>
        </form>
      </Sheet>
    </dialog>
  );
}
