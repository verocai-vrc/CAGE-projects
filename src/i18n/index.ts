// Language layer: every player-facing string lives in a pt-BR catalog and is
// reached through `t` / `tn`. Catalogs are imported statically so `MessageKey`
// is a literal union and an unknown key fails to compile.

import app from './pt-BR/app.json';
import camp from './pt-BR/camp.json';
import life from './pt-BR/life.json';
import offers from './pt-BR/offers.json';
import scout from './pt-BR/scout.json';
import ladder from './pt-BR/ladder.json';
import aftermath from './pt-BR/aftermath.json';
import card from './pt-BR/card.json';
import fight from './pt-BR/fight.json';
import content from './pt-BR/content.json';
import share from './pt-BR/share.json';
import chargen from './pt-BR/chargen.json';
import common from './pt-BR/common.json';
import hub from './pt-BR/hub.json';
import keys from './pt-BR/keys.json';
import newrun from './pt-BR/newrun.json';
import reveal from './pt-BR/reveal.json';
import settings from './pt-BR/settings.json';
import title from './pt-BR/title.json';
import gestures from './pt-BR/gestures.json';
import prompts from './pt-BR/prompts.json';

// Add each new catalog file to this list; nothing else needs to change.
const CATALOGS = [common, title, newrun, hub, settings, keys, chargen, reveal, app, camp, life, offers, scout, ladder, aftermath, card, fight, content, share, gestures, prompts];

type Catalog = Record<string, string>;
type Vars = Record<string, string | number>;

export type MessageKey =
  | keyof typeof common
  | keyof typeof title
  | keyof typeof newrun
  | keyof typeof hub
  | keyof typeof settings
  | keyof typeof keys
  | keyof typeof chargen
  | keyof typeof reveal
  | keyof typeof app
  | keyof typeof camp
  | keyof typeof life
  | keyof typeof offers
  | keyof typeof scout
  | keyof typeof ladder
  | keyof typeof aftermath
  | keyof typeof card
  | keyof typeof fight
  | keyof typeof content
  | keyof typeof share
  | keyof typeof gestures
  | keyof typeof prompts;

export function mergeCatalogs(parts: Catalog[]): Catalog {
  const merged: Catalog = {};
  for (const part of parts) {
    for (const [key, value] of Object.entries(part)) {
      if (Object.prototype.hasOwnProperty.call(merged, key)) {
        throw new Error(`i18n: duplicate key "${key}" across catalogs`);
      }
      merged[key] = value;
    }
  }
  return merged;
}

const messages = mergeCatalogs(CATALOGS);

function fill(key: string, template: string, vars: Vars): string {
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) {
      throw new Error(`i18n: "${key}" needs a value for {${name}}`);
    }
    return String(vars[name]);
  });
}

function lookup(key: string): string {
  if (!Object.prototype.hasOwnProperty.call(messages, key)) {
    throw new Error(`i18n: missing key "${key}"`);
  }
  return messages[key] as string;
}

/** Whether a key exists; for ids that come from content and may be unknown. */
export function hasMessage(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(messages, key);
}

/** `t` for a key built from an id: the fallback shows when the catalog has none. */
export function tOr(key: string, fallback: string): string {
  return hasMessage(key) ? fill(key, lookup(key), {}) : fallback;
}

export function t(key: MessageKey, vars: Vars = {}): string {
  return fill(key, lookup(key), vars);
}

const plurals = new Intl.PluralRules('pt-BR');

export function tn(base: string, count: number, vars: Vars = {}): string {
  const zeroKey = `${base}.zero`;
  const key =
    count === 0 && Object.prototype.hasOwnProperty.call(messages, zeroKey)
      ? zeroKey
      : `${base}.${plurals.select(count)}`;
  return fill(key, lookup(key), { ...vars, count: formatNumber(count) });
}

const numberFormat = new Intl.NumberFormat('pt-BR');

export function formatNumber(n: number): string {
  return numberFormat.format(n);
}

const decimalFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** One decimal place, with the pt-BR comma: "3,5". */
export function formatDecimal(n: number): string {
  return decimalFormat.format(n);
}

export function formatMoney(n: number): string {
  return `US$ ${formatNumber(n)}`;
}

export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) throw new Error(`i18n: not an ISO date "${iso}"`);
  return `${match[3]}/${match[2]}/${match[1]}`;
}
