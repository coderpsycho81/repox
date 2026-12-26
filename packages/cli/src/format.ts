import { styleText } from 'node:util';
import type { Evidence, Severity } from '@repox/core';

export const heading = (text: string): string => styleText('bold', text);
export const faint = (text: string): string => styleText('dim', text);

const SEVERITY_STYLE: Record<Severity, Parameters<typeof styleText>[0]> = { high: 'red', medium: 'yellow', low: 'cyan', info: 'dim' };
export const severity = (level: Severity, text: string): string => styleText(SEVERITY_STYLE[level], text);

export const location = (item: Evidence): string => (item.line ? `${item.file}:${item.line}` : item.file);

/** Keeps the file name and the top folder, which identify a path better than its middle. */
export function shortenPath(path: string, width: number): string {
  if (path.length <= width) return path;
  const parts = path.split('/');
  const name = parts.pop()!;
  const first = parts.shift() ?? '';
  let tail = name;
  while (parts.length > 0 && first.length + tail.length + parts.at(-1)!.length + 4 <= width) tail = `${parts.pop()}/${tail}`;
  const short = first ? `${first}/…/${tail}` : tail;
  return short.length <= width ? short : `…${path.slice(-(width - 1))}`;
}

/** Repository text can contain terminal escape sequences; print them as visible characters. */
export const printable = (text: string): string => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`);

export function columns(rows: (string | number)[][]): string {
  const widths: number[] = [];
  for (const row of rows) row.forEach((value, i) => (widths[i] = Math.max(widths[i] ?? 0, String(value).length)));
  return rows.map((row) => `  ${row.map((value, i) => (typeof value === 'number' ? String(value).padStart(widths[i]!) : value.padEnd(widths[i]!))).join('  ').trimEnd()}`).join('\n');
}
