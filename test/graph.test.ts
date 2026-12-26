import type { EdgeKind, ModuleEdge } from '@repox/core';
import { analyzeProject, diffFingerprints, jaccardDistance } from '@repox/doctor';
import { analyseImpact, buildGraph, centrality, findCycles, gini, normalisedEntropy, parseTarget, reachDependents, scoreRisk, spearman } from '@repox/graph';
import { describe, expect, it } from 'vitest';
import { project } from './helpers.js';

const edge = (from: string, to: string, kind: EdgeKind = 'static'): ModuleEdge => ({ from, to, line: 1, kind, names: ['*'] });

describe('cycles', () => {
  it('separates components and ignores type-only loops', () => {
    const graph = buildGraph(['a', 'b', 'c', 'd', 'e', 'f'], [edge('a', 'b'), edge('b', 'c'), edge('c', 'a'), edge('c', 'd'), edge('d', 'e'), edge('e', 'd'), edge('e', 'f'), edge('f', 'e', 'type')]);
    expect(findCycles(graph)).toEqual([['a', 'b', 'c'], ['d', 'e']]);
  });

  it('does not recurse on long chains', () => {
    const nodes = Array.from({ length: 20_000 }, (_, i) => `n${i}`);
    expect(findCycles(buildGraph(nodes, nodes.slice(1).map((node, i) => edge(nodes[i]!, node))))).toEqual([]);
  });
});

describe('metrics', () => {
  it('ranks the shared dependency as most central', () => {
    const scores = centrality(buildGraph(['a', 'b', 'hub'], [edge('a', 'hub'), edge('b', 'hub')]));
    expect(scores.get('hub')).toBe(1);
    expect(scores.get('a')).toBeLessThan(1);
  });

  it('matches known values', () => {
    expect(gini([1, 1, 1, 1])).toBeCloseTo(0);
    expect(gini([0, 0, 0, 1])).toBeCloseTo(0.75);
    expect(normalisedEntropy([5, 5])).toBe(1);
    expect(normalisedEntropy([5])).toBe(0);
    expect(spearman([1, 2, 3], [2, 4, 9])).toBeCloseTo(1);
    expect(spearman([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1);
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(jaccardDistance(new Set(), new Set())).toBe(0);
    expect(jaccardDistance(new Set(['a', 'b']), new Set(['b', 'c']))).toBeCloseTo(2 / 3);
  });

  it('redistributes weight when history is missing', () => {
    const all = scoreRisk({ reach: 1, centrality: 1, churn: null, testGap: 1, cycle: 1 });
    expect(all.score).toBe(100);
    expect(all.factors.map((factor) => factor.id)).not.toContain('churn');
    expect(scoreRisk({ reach: 0, centrality: 0, churn: 0, testGap: 0, cycle: 0 }).score).toBe(0);
  });
});

describe('impact', () => {
  it('decays per hop and halves over type-only edges', () => {
    const graph = buildGraph(['a', 'b', 'c', 't'], [edge('b', 'a'), edge('c', 'b'), edge('t', 'a', 'type')]);
    const reached = reachDependents(graph, new Map([['a', null]]));
    expect(reached.get('b')).toMatchObject({ distance: 1, strength: 0.6 });
    expect(reached.get('c')!.strength).toBeCloseTo(0.36);
    expect(reached.get('t')!.strength).toBeCloseTo(0.3);
  });

  it('follows a symbol through renamed re-exports only to files that use it', () => {
    const root = project({
      'lib.ts': 'export const used = 1;\nexport const other = 2;',
      'index.ts': "export { used as renamed, other } from './lib';",
      'a.ts': "import { renamed } from './index';\nexport const a = renamed;",
      'b.ts': "import { other } from './index';\nexport const b = other;",
      'c.ts': "import { a } from './a';",
    });
    const { report } = analyzeProject({ root });
    const affected = (target: string) => analyseImpact(report, [parseTarget(report, target)]).affected.map((item) => item.path);
    expect(affected('lib.ts#used')).toEqual(['index.ts', 'a.ts', 'c.ts']);
    expect(affected('lib.ts#other')).toEqual(['index.ts', 'b.ts']);
    expect(affected('lib.ts').sort()).toEqual(['a.ts', 'b.ts', 'c.ts', 'index.ts']);
    expect(() => parseTarget(report, 'lib.ts#nothing')).toThrow('Unknown symbol');
    const chain = analyseImpact(report, [parseTarget(report, 'lib.ts#used')]).affected.at(-1)!;
    expect(chain.via).toEqual(['lib.ts', 'index.ts', 'a.ts', 'c.ts']);
  });

  it('terminates inside cycles', () => {
    const root = project({ 'a.ts': "import './b';", 'b.ts': "import './a';" });
    const { report } = analyzeProject({ root });
    expect(analyseImpact(report, [{ path: 'a.ts', symbol: null }]).affected.map((item) => item.path)).toEqual(['b.ts']);
  });
});

describe('drift', () => {
  const analyse = (files: Record<string, string>) => analyzeProject({ root: project(files) }).report;
  const base = { 'src/a.ts': "import { b } from './b';\nexport const a = b;", 'src/b.ts': 'export const b = 1;' };
  const diff = (files: Record<string, string>) => diffFingerprints(analyse(base), analyse(files), { base: 'x', head: 'y' });

  it('is zero for body edits and keeps the structure hash', () => {
    const result = diff({ ...base, 'src/b.ts': 'export const b = 2;' });
    expect(result.drift).toBe(0);
    expect(result.base.structure).toBe(result.head.structure);
    expect(result.modules.changed).toEqual(['src/b.ts']);
  });

  it('recognises moved files instead of counting them as new', () => {
    const result = diff({ 'src/a.ts': base['src/a.ts'].replace('./b', './lib/b'), 'src/lib/b.ts': base['src/b.ts'] });
    expect(result.modules.moved).toEqual([{ from: 'src/b.ts', to: 'src/lib/b.ts' }]);
    expect(result.modules.added).toEqual([]);
    expect(result.edges.added).toEqual([]);
  });

  it('still recognises a move that had to rewrite its own imports', () => {
    const result = diff({ 'src/lib/a.ts': base['src/a.ts'].replace('./b', '../b'), 'src/b.ts': base['src/b.ts'] });
    expect(result.modules.moved).toEqual([{ from: 'src/a.ts', to: 'src/lib/a.ts' }]);
    expect(result.modules.added).toEqual([]);
  });

  it('grows with unrelated structure', () => {
    expect(diff({ 'other.ts': 'export {};' }).drift).toBeGreaterThan(60);
  });
});
