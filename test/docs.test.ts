import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const pages = readdirSync(join(root, 'docs/en'));
const pairs = [['README.md', 'README.tr.md'], ...pages.map((page) => [`docs/en/${page}`, `docs/tr/${page}`])] as [string, string][];

/** Heading levels, table rows and code fences: what has to match between translations. */
const shape = (text: string) => ({
  headings: [...text.matchAll(/^(#+) /gm)].map((match) => match[1]!.length),
  rows: [...text.matchAll(/^\|/gm)].length,
  fences: [...text.matchAll(/^```(\w*)/gm)].map((match) => match[1]),
});

describe('documentation', () => {
  it('has the same pages in both languages', () => expect(readdirSync(join(root, 'docs/tr'))).toEqual(pages));

  it.each(pairs)('%s matches %s in structure', (en, tr) => expect(shape(read(tr))).toEqual(shape(read(en))));

  it.each([...pairs.flat(), 'CONTRIBUTING.md', 'SECURITY.md'])('%s has working links', (page) => {
    const targets = [...read(page).matchAll(/(?:\]\(|src=")(?!https?:)([^)#"]+)/g)].map((match) => match[1]!);
    expect(targets.filter((target) => !existsSync(join(root, dirname(page), target)))).toEqual([]);
  });

  it('links the two README files to each other at the top', () => {
    const top = (page: string) => read(page).split('\n## ')[0];
    expect(top('README.md')).toContain('**English** · [Türkçe](README.tr.md)');
    expect(top('README.tr.md')).toContain('[English](README.md) · **Türkçe**');
  });

  it.each(['README.md', 'README.tr.md'])('%s has a contents list that matches its headings', (page) => {
    // GitHub's rule for heading anchors: lower case, no punctuation, dashes for spaces.
    const anchors = [...read(page).matchAll(/^#+ (.+)$/gm)].map((match) => match[1]!.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-'));
    expect([...read(page).matchAll(/\]\(#([^)]+)\)/g)].map((match) => match[1]!).filter((anchor) => !anchors.includes(anchor))).toEqual([]);
  });
});
