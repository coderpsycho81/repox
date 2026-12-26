import { en } from './en.js';
import { tr } from './tr.js';

export const LOCALES = ['en', 'tr'] as const;
export type Locale = (typeof LOCALES)[number];
export type MessageKey = keyof typeof en;

export const catalogues: Record<Locale, Record<MessageKey, string>> = { en, tr };

type NamesIn<S extends string> = S extends `${string}{${infer Slot}}${infer Rest}` ? (Slot extends `${infer Name}|${string}` ? Name : Slot) | NamesIn<Rest> : never;
type Value = string | number;

/** Placeholders are read from the English text, so a missing parameter is a compile error. */
export type Params<K extends MessageKey> = Record<NamesIn<(typeof en)[K]>, Value> & { [N in NamesIn<(typeof en)[K]> as `${N}_tr`]?: string };
type Args<K extends MessageKey> = [NamesIn<(typeof en)[K]>] extends [never] ? [] : [Params<K>];

/** A sentence that has not been put into a language yet. Reports store these, not text. */
export interface MessageRef {
  key: MessageKey;
  params?: Record<string, Value>;
}

export function msg<K extends MessageKey>(key: K, ...[params]: Args<K>): MessageRef {
  return params ? { key, params: params as Record<string, Value> } : { key };
}

export const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale);

export function isMessageRef(value: unknown): value is MessageRef {
  return typeof value === 'object' && value !== null && 'key' in value && typeof value.key === 'string' && Object.hasOwn(en, value.key);
}

/** First supported language in order of preference; English otherwise. */
export function matchLocale(preferences: readonly string[]): Locale {
  for (const preference of preferences) {
    const language = preference.toLowerCase().split(/[-_.]/)[0];
    if (isLocale(language)) return language;
  }
  return 'en';
}

/** Command line: explicit setting, then POSIX variables, then the operating system. */
export function detectLocale(env: Record<string, string | undefined>): Locale {
  const explicit = env['REPOX_LANG'] || env['LC_ALL'] || env['LC_MESSAGES'] || env['LANG'];
  return matchLocale([explicit || Intl.DateTimeFormat().resolvedOptions().locale]);
}

const NUMBERS: Record<Locale, Intl.NumberFormat> = { en: new Intl.NumberFormat('en'), tr: new Intl.NumberFormat('tr') };
const PLURALS: Record<Locale, Intl.PluralRules> = { en: new Intl.PluralRules('en'), tr: new Intl.PluralRules('tr') };

export function render(locale: Locale, ref: MessageRef): string {
  const template = catalogues[locale][ref.key] ?? ref.key;
  return template.replace(/\{(\w+)(?:\|([^|}]*)\|([^}]*))?\}/g, (slot, name: string, one?: string, other?: string) => {
    // User-supplied text, such as rule descriptions, can carry its own translation.
    const value = ref.params?.[`${name}_${locale}`] ?? ref.params?.[name];
    if (value === undefined) return slot;
    if (one !== undefined) return PLURALS[locale].select(Number(value)) === 'one' ? one : other!;
    return typeof value === 'number' ? NUMBERS[locale].format(value) : value;
  });
}

export interface Translator {
  locale: Locale;
  t<K extends MessageKey>(key: K, ...args: Args<K>): string;
  render(ref: MessageRef): string;
  number(value: number): string;
}

export const createTranslator = (locale: Locale): Translator => ({
  locale,
  t: (key, ...args) => render(locale, msg(key, ...args)),
  render: (ref) => render(locale, ref),
  number: (value) => NUMBERS[locale].format(value),
});
