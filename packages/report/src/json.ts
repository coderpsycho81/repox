import type { Report } from '@repox/core';
import { isMessageRef, render, type Locale } from '@repox/i18n';

/** Keeps keys and parameters for machines and adds `text` in the chosen language for people. */
export function toJson(report: Report, locale: Locale): string {
  const localise = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(localise);
    if (typeof value !== 'object' || value === null) return value;
    if (isMessageRef(value)) return { ...value, text: render(locale, value) };
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localise(item)]));
  };
  return `${JSON.stringify({ locale, ...(localise(report) as object) }, null, 2)}\n`;
}
