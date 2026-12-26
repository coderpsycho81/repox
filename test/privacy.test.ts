import { cpSync } from 'node:fs';
import { maskSecrets, redactReport } from '@repox/core';
import { analyzeProject } from '@repox/doctor';
import { analyseImpact, parseTarget } from '@repox/graph';
import { exportReport } from '@repox/report';
import { describe, expect, it } from 'vitest';
import { FIXTURE, project } from './helpers.js';

const token = `ghp_${'a1B2'.repeat(9)}`;

describe('secret masking', () => {
  it.each([
    ['provider token', `const t = "${token}"`, token],
    ['URL credentials', 'postgres://admin:hunter22@db/x', 'hunter22'],
    ['quoted assignment', 'password: "correct-horse"', 'correct-horse'],
    ['shell assignment', 'API_KEY=abcdef123456 npm start', 'abcdef123456'],
  ])('hides a %s', (_name, text, secret) => {
    expect(maskSecrets(text)).not.toContain(secret);
  });

  it('leaves ordinary code and prose alone', () => {
    for (const text of ['token: string', "'error.token': 'This page has no session'", 'https://example.com/a:b', 'const secret = process.env.SECRET']) expect(maskSecrets(text)).toBe(text);
  });

  it('keeps line numbers when masking a multi-line key', () => {
    const text = 'a\n-----BEGIN PRIVATE KEY-----\nxx\nyy\n-----END PRIVATE KEY-----\nb';
    expect(maskSecrets(text).split('\n')).toHaveLength(6);
    expect(maskSecrets(text)).not.toContain('xx');
  });

  it('keeps secrets out of the report and reports where they are', () => {
    const root = project({ 'a.ts': `export const key = '${token}';`, 'package.json': JSON.stringify({ engines: { node: '22' }, scripts: { build: `deploy --token ${token}` } }) });
    const { report } = analyzeProject({ root });
    expect(JSON.stringify(report)).not.toContain(token);
    expect(report.findings.filter((finding) => finding.ruleId === 'security/possible-secret').map((finding) => finding.evidence[0].file)).toEqual(['a.ts', 'package.json']);
  });
});

describe('path redaction', () => {
  const root = () => {
    const dir = project({});
    cpSync(FIXTURE, `${dir}/storefront`, { recursive: true });
    return `${dir}/storefront`;
  };

  it('leaves no project name, path, symbol, variable or command behind', () => {
    const { report, internalPackages } = analyzeProject({ root: root() });
    const redacted = redactReport(report, 'paths', internalPackages);
    const words = ['storefront', 'orders', 'OrderList', 'listOrders', 'money', 'formatPrice', 'pricing', 'rates', 'retry', 'client.ts', 'Missing', 'DATABASE_URL', 'POOL_SIZE', 'TAX_RATE', 'setup.js', 'ui-without-db', 'src/', 'interface reads', 'Arayüz veriye'];
    for (const text of [JSON.stringify(redacted), ...(['json', 'markdown', 'html'] as const).map((format) => exportReport(redacted, format, 'tr').body)]) {
      expect(words.filter((word) => text.includes(word))).toEqual([]);
    }
  });

  it('keeps the graph usable', () => {
    const { report, internalPackages } = analyzeProject({ root: root() });
    const redacted = redactReport(report, 'paths', internalPackages);
    const index = report.modules.findIndex((module) => module.path === 'src/db/client.ts');
    const count = (source: typeof report, path: string) => analyseImpact(source, [parseTarget(source, path)]).affected.length;
    expect(count(redacted, redacted.modules[index]!.path)).toBe(count(report, 'src/db/client.ts'));
    expect(new Set(redacted.files).size).toBe(report.files.length);
  });
});
