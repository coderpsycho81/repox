import { cpSync } from 'node:fs';
import { analyzeProject, applyRules, isUnbounded, parseRulePack, RulePackError, type ParseCache } from '@repox/doctor';
import { EXPORT_FORMATS, exportReport } from '@repox/report';
import type { Evidence, Report } from '@repox/core';
import { describe, expect, it } from 'vitest';
import { FIXTURE, project } from './helpers.js';

/** Copied out of this repository so its own Git history does not leak into the result. */
const fixture = (): string => {
  const root = project({});
  cpSync(FIXTURE, `${root}/storefront`, { recursive: true });
  return `${root}/storefront`;
};

function everyEvidence(value: unknown): Evidence[] {
  if (Array.isArray(value)) return value.flatMap(everyEvidence);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => (key === 'evidence' ? (item as Evidence[]) : everyEvidence(item)));
}

const summary = (report: Report) => ({
  findings: report.findings.map((finding) => [finding.severity, finding.ruleId, finding.evidence.map((item) => `${item.file}:${item.line ?? ''}`)]),
  edges: report.graph.edges.map((edge) => `${edge.from}:${edge.line} -${edge.kind}-> ${edge.to}`),
  cycles: report.graph.cycles,
  environment: report.reproduction.environment.map((env) => [env.name, env.documented]),
  steps: report.reproduction.steps.map((step) => step.command),
  risk: Object.fromEntries(report.modules.map((module) => [module.path, module.risk.score])),
  metrics: report.fingerprint.metrics,
  structure: report.fingerprint.structure,
});

describe('storefront fixture', () => {
  it('matches the golden report', async () => {
    const { report } = analyzeProject({ root: fixture() });
    await expect(JSON.stringify(summary(report), null, 2)).toMatchFileSnapshot('./golden/storefront.json');
  });

  it('is byte-for-byte repeatable', () => {
    const root = fixture();
    const cache: ParseCache = new Map();
    const first = JSON.stringify(analyzeProject({ root, cache }).report);
    expect(JSON.stringify(analyzeProject({ root, cache }).report)).toBe(first);
    expect(JSON.stringify(analyzeProject({ root: fixture() }).report)).toBe(first);
  });

  it('backs every claim with an existing file and line', () => {
    const { report, source } = analyzeProject({ root: fixture() });
    const evidence = everyEvidence(report);
    expect(evidence.length).toBeGreaterThan(40);
    for (const item of evidence) {
      const text = source.read(item.file);
      expect(text, item.file).not.toBeNull();
      if (item.line !== undefined) expect(item.line).toBeLessThanOrEqual(text!.split('\n').length);
    }
  });

  it('exports in both languages', () => {
    const { report } = analyzeProject({ root: fixture() });
    for (const format of EXPORT_FORMATS) {
      expect(exportReport(report, format, 'en').body).toContain('Import cycle across 2 files');
      expect(exportReport(report, format, 'tr').body).toContain('2 dosyayı kapsayan import döngüsü');
    }
  });
});

describe('exports of hostile content', () => {
  it('escapes names that contain markup', () => {
    const { report } = analyzeProject({ root: project({ 'package.json': JSON.stringify({ dependencies: { '<img src=x onerror=alert(1)>': '*' } }) }) });
    const html = exportReport(report, 'html', 'en').body;
    expect(html).not.toContain('<img');
    expect(html).toContain("default-src 'none'");
    expect(exportReport(report, 'markdown', 'en').body.replace(/`[^`]*`/g, '')).not.toMatch(/(?<!\\)<img/);
  });
});

describe('lockfiles', () => {
  const rulesFor = (files: Record<string, string>) => analyzeProject({ root: project(files) }).report.findings.map((finding) => finding.ruleId);
  const manifest = JSON.stringify({ engines: { node: '22' }, dependencies: { a: '^2.0.0' } });

  it('reads the project part of a pnpm lockfile with two documents', () => {
    const tool = "---\nlockfileVersion: '9.0'\nimporters:\n  .:\n    packageManagerDependencies:\n      pnpm:\n        specifier: 12.0.0\n        version: 12.0.0\n---\n";
    const project = (range: string) => `${tool}lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      left:\n        specifier: ${range}\n        version: 1.0.0\npackages:\n  left@1.0.0: {}\n`;
    const manifest = '{"dependencies":{"left":"^1.0.0"}}';
    const same = rulesFor({ 'package.json': manifest, 'pnpm-lock.yaml': project('^1.0.0') });
    expect(same).not.toContain('deps/lock-mismatch');
    expect(same).not.toContain('config/unparsable');
    expect(rulesFor({ 'package.json': manifest, 'pnpm-lock.yaml': project('^2.0.0') })).toContain('deps/lock-mismatch');
  });

  it('reads pnpm importers', () => {
    const lock = (specifier: string) => `lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      a:\n        specifier: ${specifier}\n        version: 1.0.0\npackages:\n  a@1.0.0: {}\n`;
    expect(rulesFor({ 'package.json': manifest, 'pnpm-lock.yaml': lock('^1.0.0') })).toContain('deps/lock-mismatch');
    expect(rulesFor({ 'package.json': manifest, 'pnpm-lock.yaml': lock('^2.0.0') })).not.toContain('deps/lock-mismatch');
  });

  it('reads yarn classic and berry requests', () => {
    expect(rulesFor({ 'package.json': manifest, 'yarn.lock': 'a@^1.0.0:\n  version "1.0.0"\n' })).toContain('deps/lock-missing');
    expect(rulesFor({ 'package.json': manifest, 'yarn.lock': 'a@^2.0.0:\n  version "2.0.0"\n' })).toEqual([]);
    expect(rulesFor({ 'package.json': manifest, 'yarn.lock': '"a@npm:^2.0.0":\n  version: 2.0.0\n' })).toEqual([]);
  });

  it('reads poetry locks with normalised names', () => {
    const files = { 'pyproject.toml': '[tool.poetry]\nname = "x"\n[tool.poetry.dependencies]\npython = "^3.12"\nPy_Yaml = "^6"\nmissing = "^1"\n', 'poetry.lock': '[[package]]\nname = "py-yaml"\nversion = "6.0"\n' };
    expect(rulesFor(files)).toEqual(['deps/lock-missing']);
  });

  it('reports files it cannot parse and carries on', () => {
    expect(rulesFor({ 'package.json': '{ nope', 'a.ts': 'export {};' })).toEqual(['config/unparsable']);
  });

  it('knows which ranges have no upper bound', () => {
    expect(['*', '>=1.0.0', 'latest', ''].map(isUnbounded)).toEqual([true, true, true, true]);
    expect(['^1.0.0', '~1.2', '1.x', '>=1 <3', 'workspace:*'].map(isUnbounded)).toEqual([false, false, false, false, false]);
  });
});

describe('rule packs', () => {
  it('accepts JSON and YAML and honours exceptions', () => {
    const rules = parseRulePack('{"version":1,"rules":[{"id":"x","from":"a/**","disallow":"b/**","allow":"b/public.ts"}]}', 'pack');
    const edge = (to: string) => ({ from: 'a/1.ts', to, line: 3, kind: 'static' as const, names: [] });
    expect(applyRules(rules, [edge('b/public.ts')])).toEqual([]);
    expect(applyRules(rules, [edge('b/private.ts')])[0]!.evidence[0]).toMatchObject({ file: 'a/1.ts', line: 3 });
  });

  it.each(['[]', 'version: 2\nrules: []', 'version: 1\nrules:\n  - id: Bad Id\n    from: a\n    disallow: b', 'version: 1\nrules:\n  - id: a', '{'])('rejects %j', (text) => {
    expect(() => parseRulePack(text, 'pack')).toThrow(RulePackError);
  });
});
