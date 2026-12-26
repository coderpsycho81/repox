import { analyzeProject } from '@repox/doctor';
import { describe, expect, it } from 'vitest';
import { buildTree, NO_FILTER, visibleFiles, visibleFindings } from '../packages/web/src/filter.js';
import { project } from './helpers.js';

const analyse = () => analyzeProject({ root: project({
  'package.json': '{"engines":{"node":"22"},"dependencies":{"x":"*"}}',
  'src/ui/a.ts': "import x from 'x';\nimport { b } from '../db/b';",
  'src/db/b.ts': 'export const b = process.env.B;',
  'README.md': '',
}) }).report;

describe('cross-filtering', () => {
  it('narrows files and findings together', () => {
    const report = analyse();
    const risks = { ...NO_FILTER, metric: 'risks' as const };
    const files = visibleFiles(report, risks);
    expect([...files]).toEqual(['package.json', 'src/db/b.ts']);
    expect(visibleFindings(report, risks, files).every((finding) => finding.severity !== 'low' && finding.severity !== 'info')).toBe(true);
    expect([...visibleFiles(report, { ...NO_FILTER, layer: 'ui' })]).toEqual(['src/ui/a.ts']);
    expect([...visibleFiles(report, { ...risks, query: 'DB' })]).toEqual(['src/db/b.ts']);
  });

  it('shows everything without filters', () => {
    const report = analyse();
    expect(visibleFiles(report, NO_FILTER).size).toBe(report.files.length);
    expect(visibleFindings(report, NO_FILTER, new Set())).toBe(report.findings);
  });

  it('puts folders before files', () => {
    const report = analyse();
    expect(buildTree(report.files).map((node) => node.name)).toEqual(['src', 'README.md', 'package.json']);
  });
});
