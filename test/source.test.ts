import { existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { changedPaths, listRevisions, openRevision, openWorktree, PathEscapeError, resolveCommit, resolveInside } from '@repox/core';
import { analyzeProject } from '@repox/doctor';
import { describe, expect, it } from 'vitest';
import { git, project, repository, write } from './helpers.js';

describe('path guard', () => {
  it.each(['../secret', 'a/../../secret', '/etc/passwd', 'C:/Windows/win.ini', '..\\secret', 'a\0b', ''])('rejects %j', (path) => {
    const root = project({ 'repo/a.txt': 'x', secret: 'y' });
    expect(() => resolveInside(join(root, 'repo'), path)).toThrow(PathEscapeError);
  });

  it('does not follow a linked folder out of the project', () => {
    const root = project({ 'repo/a.ts': 'export {};', 'outside/secret.ts': 'export const secret = 1;' });
    // Junctions need no privilege on Windows; elsewhere the type is ignored.
    symlinkSync(join(root, 'outside'), join(root, 'repo', 'linked'), 'junction');
    expect(() => resolveInside(join(root, 'repo'), 'linked/secret.ts')).toThrow(PathEscapeError);
    expect(analyzeProject({ root: join(root, 'repo') }).report.modules.map((module) => module.path)).toEqual(['a.ts']);
  });
});

describe('limits', () => {
  it('records what was skipped and why', () => {
    const root = project({ 'big.ts': `//${'x'.repeat(2000)}`, 'bin.ts': 'a\0b', 'ok.ts': 'export {};' });
    const { report } = analyzeProject({ root, limits: { maxFileBytes: 1000 } });
    expect(report.modules.map((module) => module.path)).toEqual(['ok.ts']);
    expect(report.coverage.skipped).toEqual([{ path: 'big.ts', reason: 'too-large' }, { path: 'bin.ts', reason: 'binary' }]);
    expect(openWorktree(root, { maxFiles: 1, maxFileBytes: 1000 }).skipped).toEqual([{ path: 'bin.ts', reason: 'limit' }]);
  });
});

describe('Git', () => {
  it('reads a commit without touching the working tree', () => {
    const root = repository({ 'a.ts': 'export const a = 1;\n', 'ö ş.ts': "import { a } from './a';\n" });
    const clean = analyzeProject({ root }).report;
    write(root, { 'a.ts': 'export const changed = 1;\n' });
    const old = analyzeProject({ root, revision: 'HEAD' }).report;
    expect(old.fingerprint).toEqual(clean.fingerprint);
    expect(old.files).toEqual(['a.ts', 'ö ş.ts']);
    expect(old.modules.map((module) => module.churn)).toEqual([1, 1]);
    expect(analyzeProject({ root }).report.fingerprint.structure).not.toBe(clean.fingerprint.structure);
  });

  it('respects .gitignore and flags environment files that are not ignored', () => {
    const root = repository({ '.gitignore': 'ignored.ts\n', 'a.ts': '', 'ignored.ts': '', '.env': 'KEY=value-from-env\n' });
    const { report } = analyzeProject({ root });
    expect(report.files).not.toContain('ignored.ts');
    expect(report.findings.map((finding) => finding.ruleId)).toContain('security/env-file');
    expect(JSON.stringify(report)).not.toContain('value-from-env');
  });

  it('refuses revisions that look like options', () => {
    const root = repository({ 'a.ts': '' });
    for (const revision of ['--output=x', '-n1', '', 'HEAD\n']) expect(() => resolveCommit(root, revision)).toThrow();
    expect(() => openRevision(root, 'missing')).toThrow();
  });

  it('lists revisions and committed changes', () => {
    const root = repository({ 'a.ts': '', 'b.ts': '' });
    git(root, 'tag', '-a', 'v1', '-m', 'One');
    write(root, { 'b.ts': 'export {};\n' });
    git(root, 'commit', '-qam', 'Second');
    expect(changedPaths(root, 'v1')).toEqual(['b.ts']);
    const revisions = listRevisions(root);
    expect(revisions.find((item) => item.kind === 'tag')).toMatchObject({ name: 'v1', commit: git(root, 'rev-parse', 'v1^{commit}') });
    expect(revisions.filter((item) => item.kind === 'commit').map((item) => item.subject)).toEqual(['Second', 'First']);
  });

  it('does not run programs named in the repository configuration', () => {
    const root = repository({ 'a.ts': 'export {};\n', '.gitattributes': '*.ts filter=evil diff=evil\n' });
    const marker = join(root, 'executed').replaceAll('\\', '/');
    const command = `sh -c 'echo x > "${marker}"'`;
    for (const key of ['core.fsmonitor', 'core.pager', 'filter.evil.clean', 'filter.evil.smudge', 'diff.evil.textconv', 'diff.evil.command', 'diff.external', 'gpg.program']) git(root, 'config', key, command);
    git(root, 'config', 'log.showSignature', 'true');
    write(root, { 'a.ts': 'export const a = 1;\n' });
    analyzeProject({ root });
    analyzeProject({ root, revision: 'HEAD' });
    changedPaths(root, 'HEAD');
    listRevisions(root);
    expect(existsSync(marker)).toBe(false);
  });
});
