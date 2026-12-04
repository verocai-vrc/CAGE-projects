// SettingsScreen.tsx — Loop 8.8 (§16.3 row 15): the accessibility promises
// §15 and §16 make, as settings rather than assumptions.
//
//   entry       title; hub
//   back        wherever it was opened from
//   on reload   always legal
//
// Built from the kit alone — Screen, Sheet, FormRow, Button — because §15.9's
// CSS line had 80 bytes left when this loop began. Each choice is a row of
// Buttons carrying `aria-pressed`, the selected one `primary`: keyboard-operable
// with nothing added, and announced as a toggle by a screen reader.

import { useState } from 'preact/hooks';
import { useCageStore } from '../../state/store';
import { wipeSave } from '../../state/session';
import {
  MOTION_OPTIONS,
  SPEED_OPTIONS,
  TEXT_SIZE_OPTIONS,
  type Settings,
} from '../../state/settings';
import { HUB_ROUTE, SETTINGS_ROUTE, TITLE_ROUTE } from '../../routes';
import { navigate } from '../../router';
import { Button } from '../components/Button';
import { FormRow } from '../components/FormRow';
import { KeyMapRows } from '../components/KeyMap';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';

// §16.3 row 15: "← wherever it was opened from". Session-only, like the route
// itself (§16.2): the link that opens settings records where it was, and a cold
// load or reload — which has no "from" — falls back to the career's home.
let returnRoute: string | null = null;

/** Call from the link that opens settings. */
export function openSettingsFrom(route: string): void {
  returnRoute = route;
}

/** The href for any "Settings" link, with its return recorded on click. */
export function settingsLinkProps(from: string) {
  return { href: `#${SETTINGS_ROUTE}`, onClick: () => openSettingsFrom(from) };
}

const LABELS: Record<string, string> = {
  system: 'Follow system',
  reduce: 'Reduce',
  full: 'Full',
  slow: 'Slow',
  normal: 'Normal',
  fast: 'Fast',
  large: 'Large',
  larger: 'Larger',
  on: 'On',
  off: 'Off',
};

function Choice<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <FormRow label={label}>
      <div role="group" aria-label={label} style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-2)' }}>
        {options.map((option) => (
          <Button
            key={option}
            variant={option === value ? 'primary' : 'ghost'}
            aria-pressed={option === value}
            onClick={() => onPick(option)}
          >
            {LABELS[option]}
          </Button>
        ))}
      </div>
    </FormRow>
  );
}

export function SettingsScreen() {
  const settings = useCageStore((s) => s.settings);
  const update = useCageStore((s) => s.updateSettings);
  const hasCareer = useCageStore((s) => s.career.player !== null);
  // Wipe is two presses on purpose: the first arms it and says what it costs.
  const [confirming, setConfirming] = useState(false);

  const back = returnRoute ?? (hasCareer ? HUB_ROUTE : TITLE_ROUTE);
  const set = <K extends keyof Settings>(key: K) => (value: Settings[K]) => update({ [key]: value });

  function wipe() {
    wipeSave();
    returnRoute = null;
    setConfirming(false);
    navigate(TITLE_ROUTE);
  }

  return (
    <Screen
      register="file"
      id="settings-screen"
      eyebrow="Preferences"
      title="Settings"
      back={{ href: back, label: back === TITLE_ROUTE ? 'Title' : 'Career file' }}
    >
      <Sheet title="Display">
        <Choice label="Motion" options={MOTION_OPTIONS} value={settings.motion} onPick={set('motion')} />
        <Choice label="Text size" options={TEXT_SIZE_OPTIONS} value={settings.textSize} onPick={set('textSize')} />
      </Sheet>

      <Sheet title="Fight night">
        <Choice label="Playback speed" options={SPEED_OPTIONS} value={settings.speed} onPick={set('speed')} />
        <Choice
          label="Commentary"
          options={['on', 'off'] as const}
          value={settings.commentary ? 'on' : 'off'}
          onPick={(v) => update({ commentary: v === 'on' })}
        />
        {!settings.commentary && (
          <FormRow prose label="Off" value="Fights play on the tape alone — every event, no commentators." />
        )}
      </Sheet>

      <Sheet title="Keyboard" caption="? anywhere">
        <KeyMapRows />
      </Sheet>

      <Sheet title="Save">
        {!hasCareer ? (
          <p>No saved career on this device.</p>
        ) : confirming ? (
          <>
            <p style={{ marginBottom: 'var(--sp-4)' }}>
              This deletes your career from this device. It cannot be undone. Your settings are kept.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-2)' }}>
              <Button variant="primary" onClick={wipe}>Yes, wipe it</Button>
              <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
            </div>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setConfirming(true)}>Wipe save…</Button>
        )}
      </Sheet>
    </Screen>
  );
}
