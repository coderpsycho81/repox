import { execFile } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shortenPath } from '../packages/cli/src/format.js';
import { CLI, FIXTURE, project, repository, write } from './helpers.js';

/** Runs the compiled program, as a user would. */
const repox = (...args: string[]): Promise<{ code: number; out: string; err: string }> =>
  new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { env: { ...process.env, REPOX_LANG: 'en', NO_COLOR: '1' } }, (error, out, err) => resolve({ code: error ? Number(error.code) : 0, out, err }));
  });
const fixture = () => {
  const root = project({});
  cpSync(FIXTURE, join(root, 'storefront'), { recursive: true });
  return join(root, 'storefront');
};

describe('command line', () => {
  it('uses exit codes for thresholds and usage errors', async () => {
    const root = fixture();
    const runs = await Promise.all([
      repox('analyze', root), repox('analyze', root, '--fail-on', 'high'), repox('analyze', join(root, 'missing')), repox('analyse'), repox('analyze', '--nope'), repox('--help'),
    ]);
    expect(runs.map((run) => run.code)).toEqual([0, 1, 2, 2, 2, 0]);
    expect(runs[5]!.out).toContain('Usage: repox');
  });

  it('prints in Turkish on request', async () => {
    const { out } = await repox('analyze', fixture(), '--lang', 'tr');
    expect(out).toContain('Bulgular');
    expect(out).toContain('zod: bildirim ^4.0.0 istiyor');
  });

  it('answers impact for a symbol and rejects unknown ones', async () => {
    const root = fixture();
    const [known, unknown] = await Promise.all([repox('impact', 'src/shared/money.ts#parsePrice', '-C', root, '--json'), repox('impact', 'src/shared/money.ts#gone', '-C', root)]);
    expect(JSON.parse(known.out).affected.map((item: { path: string }) => item.path)).toEqual(['src/index.ts', 'test/money.test.ts']);
    expect(unknown).toMatchObject({ code: 2, err: expect.stringContaining('gone') });
  });

  it('compares a saved report, a folder and a revision', async () => {
    const root = repository({ 'a.ts': 'export const a = 1;\n' });
    const saved = join(project({}), 'base.json');
    expect((await repox('export', root, '--out', saved)).code).toBe(0);
    expect(JSON.parse(readFileSync(saved, 'utf8')).schemaVersion).toBe('1.0');
    write(root, { 'b.ts': "import { a } from './a';\n" });
    const [overwrite, drifted, same, invalid] = await Promise.all([
      repox('export', root, '--out', saved),
      repox('fingerprint', 'diff', 'HEAD', root, '-C', root, '--fail-above', '10'),
      repox('fingerprint', 'diff', saved, 'HEAD', '-C', root, '--json'),
      repox('fingerprint', 'diff', join(FIXTURE, 'package.json'), root),
    ]);
    expect([overwrite.code, drifted.code, invalid.code]).toEqual([2, 1, 2]);
    expect(JSON.parse(same.out).drift).toBe(0);
  });

  it('shows escape sequences from a repository as text', async () => {
    const root = project({ 'package.json': JSON.stringify({ engines: { node: '22' }, scripts: { postinstall: '\u001b[2Jhidden' } }) });
    const { out } = await repox('analyze', root);
    expect(out).toContain('\\x1b[2Jhidden');
    expect(out).not.toContain('\u001b[2J');
  });

  it('shortens the middle of a path', () => {
    expect(shortenPath('packages/core/src/adapters/python.ts', 30)).toBe('packages/…/adapters/python.ts');
    expect(shortenPath('a/b.ts', 30)).toBe('a/b.ts');
    expect(shortenPath('a/'.repeat(20) + 'averyveryverylongfilename.ts', 20)).toHaveLength(20);
  });
});
