import { createHash } from 'node:crypto';

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** Hashes must agree between a Windows checkout and a Linux one. */
export const normaliseText = (text: string): string => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

/** 1-based line of the first line matching the needle; undefined when absent. */
export function lineOf(text: string, needle: string | RegExp, fromLine = 1): number | undefined {
  const lines = text.split('\n');
  for (let i = fromLine - 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (typeof needle === 'string' ? line.includes(needle) : needle.test(line)) return i + 1;
  }
  return undefined;
}

export const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export const dirname = (path: string): string => {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
};

/** Joins and normalises repository paths. Returns null when the result leaves the root. */
export function joinPath(dir: string, relative: string): string | null {
  const out: string[] = dir ? dir.split('/') : [];
  for (const part of relative.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

/**
 * Glob subset used by rule packs: `**` crosses folders, `*` and `?` do not.
 * Consecutive wildcards collapse so a pattern cannot trigger heavy backtracking.
 */
export function globToRegExp(glob: string): RegExp {
  if (glob.length > 256) throw new RangeError('Glob patterns are limited to 256 characters');
  let source = '';
  const pattern = glob.replace(/\*{3,}/g, '**').replace(/(?:\*\*\/){2,}/g, '**/');
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]!;
    if (char === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        source += '(?:[^/]+/)*';
        i += 2;
      } else {
        source += '.*';
        i += 1;
      }
    } else if (char === '*') source += '[^/]*';
    else if (char === '?') source += '[^/]';
    else source += escapeRegExp(char);
  }
  return new RegExp(`^${source}$`);
}
