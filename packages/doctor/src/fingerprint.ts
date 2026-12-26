import { readFileSync } from 'node:fs';
import { basename, compare, dirname, sha256, SCHEMA_VERSION, type DriftComponent, type Fingerprint, type FingerprintDiff, type ModuleEdge, type ModuleRecord, type Report } from '@repox/core';
import { gini, normalisedEntropy, spearman } from '@repox/graph';
import { isObject } from './manifests.js';

const round = (value: number): number => Number(value.toFixed(4));
const edgeKey = (edge: { from: string; to: string }): string => `${edge.from}\0${edge.to}`;

export function buildFingerprint(modules: ModuleRecord[], edges: ModuleEdge[], cycles: string[][]): Fingerprint {
  const structure = modules.map((module) => [module.path, module.exports.map((symbol) => symbol.name).sort(compare)]);
  const uniqueEdges = [...new Set(edges.map(edgeKey))].sort(compare);
  const folders = new Map<string, number>();
  for (const module of modules) folders.set(dirname(module.path), (folders.get(dirname(module.path)) ?? 0) + module.loc);
  const history = modules.filter((module) => module.churn !== null);
  const coupling = spearman(history.map((module) => module.churn!), history.map((module) => module.fanIn));
  return {
    structure: sha256(JSON.stringify([structure, uniqueEdges])),
    content: sha256(JSON.stringify(modules.map((module) => [module.path, module.contentHash]))),
    metrics: {
      modules: modules.length,
      edges: uniqueEdges.length,
      cycles: cycles.length,
      modulesInCycles: cycles.reduce((sum, cycle) => sum + cycle.length, 0),
      maxFanIn: Math.max(0, ...modules.map((module) => module.fanIn)),
      folderEntropy: round(normalisedEntropy([...folders.values()])),
      fanInConcentration: round(gini(modules.map((module) => module.fanIn))),
      churnCoupling: coupling === null ? null : round(coupling),
    },
  };
}

export const DRIFT_WEIGHTS: Record<DriftComponent['id'], number> = { modules: 0.3, imports: 0.35, dependencies: 0.15, cycles: 0.1, folders: 0.1 };

/** 1 - |A∩B| / |A∪B|; two empty sets are identical. */
export function jaccardDistance(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let shared = 0;
  for (const value of a) if (b.has(value)) shared++;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : 1 - shared / union;
}

const minus = (a: ReadonlySet<string>, b: ReadonlySet<string>): string[] => [...a].filter((value) => !b.has(value)).sort(compare);

/**
 * Pairs removed files with added ones, only where the match is unambiguous. Identical
 * contents come first. Moving a file usually rewrites its relative imports, so the second
 * pass accepts the same file name with the same exports.
 */
function detectMoves(base: Map<string, ModuleRecord>, head: Map<string, ModuleRecord>): Map<string, string> {
  const moves = new Map<string, string>();
  const signatures: ((module: ModuleRecord) => string | null)[] = [
    (module) => (module.loc === 0 ? null : module.contentHash),
    (module) => (module.exports.length === 0 ? null : JSON.stringify([basename(module.path), module.exports.map((symbol) => symbol.name).sort(compare)])),
  ];
  for (const signature of signatures) {
    const taken = new Set(moves.values());
    const index = (from: Map<string, ModuleRecord>, other: Map<string, ModuleRecord>) => {
      const found = new Map<string, string[]>();
      for (const [path, module] of from) {
        const key = other.has(path) || moves.has(path) || taken.has(path) ? null : signature(module);
        if (key !== null) found.set(key, [...(found.get(key) ?? []), path]);
      }
      return found;
    };
    const added = index(head, base);
    for (const [key, from] of index(base, head)) {
      const to = added.get(key);
      if (from.length === 1 && to?.length === 1) moves.set(from[0]!, to[0]!);
    }
  }
  return moves;
}

export function diffFingerprints(base: Report, head: Report, labels: { base: string; head: string }): FingerprintDiff {
  const baseModules = new Map(base.modules.map((module) => [module.path, module]));
  const headModules = new Map(head.modules.map((module) => [module.path, module]));
  const moves = detectMoves(baseModules, headModules);
  const moved = (path: string) => moves.get(path) ?? path;

  // Base paths are rewritten through the moves first, so relocating a folder is not counted as a rewrite.
  const basePaths = new Set([...baseModules.keys()].map(moved));
  const headPaths = new Set(headModules.keys());
  const baseEdges = new Map(base.graph.edges.map((edge) => [edgeKey({ from: moved(edge.from), to: moved(edge.to) }), edge]));
  const headEdges = new Map(head.graph.edges.map((edge) => [edgeKey(edge), edge]));
  const ranges = (report: Report) => new Map(report.dependencies.direct.map((dep) => [`${dep.ecosystem}:${dep.name}`, dep.range]));
  const baseDeps = ranges(base);
  const headDeps = ranges(head);
  const depSet = (deps: Map<string, string>) => new Set([...deps].map(([name, range]) => `${name}@${range}`));

  const before = base.fingerprint.metrics;
  const after = head.fingerprint.metrics;
  const cycleShare = (metrics: typeof before) => (metrics.modules === 0 ? 0 : metrics.modulesInCycles / metrics.modules);
  const values: Record<DriftComponent['id'], number> = {
    modules: jaccardDistance(basePaths, headPaths),
    imports: jaccardDistance(new Set(baseEdges.keys()), new Set(headEdges.keys())),
    dependencies: jaccardDistance(depSet(baseDeps), depSet(headDeps)),
    cycles: Math.abs(cycleShare(after) - cycleShare(before)),
    folders: Math.abs(after.folderEntropy - before.folderEntropy),
  };
  const ids = Object.keys(DRIFT_WEIGHTS) as DriftComponent['id'][];
  const pickEdges = (keys: string[], edges: Map<string, ModuleEdge>) => keys.map((key) => edges.get(key)!).map(({ from, to, line }) => ({ from, to, line }));

  return {
    base: { label: labels.base, structure: base.fingerprint.structure, metrics: before },
    head: { label: labels.head, structure: head.fingerprint.structure, metrics: after },
    drift: Number(ids.reduce((sum, id) => sum + values[id] * DRIFT_WEIGHTS[id] * 100, 0).toFixed(1)),
    components: ids.map((id) => ({ id, value: round(values[id]), weight: DRIFT_WEIGHTS[id], points: Number((values[id] * DRIFT_WEIGHTS[id] * 100).toFixed(1)) })),
    modules: {
      added: minus(headPaths, basePaths),
      removed: minus(basePaths, headPaths),
      moved: [...moves].map(([from, to]) => ({ from, to })).sort((a, b) => compare(a.from, b.from)),
      changed: [...baseModules].filter(([path, module]) => headModules.has(path) && headModules.get(path)!.contentHash !== module.contentHash).map(([path]) => path).sort(compare),
    },
    edges: {
      added: pickEdges(minus(new Set(headEdges.keys()), new Set(baseEdges.keys())), headEdges),
      removed: pickEdges(minus(new Set(baseEdges.keys()), new Set(headEdges.keys())), baseEdges),
    },
    dependencies: {
      added: minus(new Set(headDeps.keys()), new Set(baseDeps.keys())),
      removed: minus(new Set(baseDeps.keys()), new Set(headDeps.keys())),
      changed: [...baseDeps].filter(([name, range]) => headDeps.has(name) && headDeps.get(name) !== range).map(([name, from]) => ({ name, from, to: headDeps.get(name)! })).sort((a, b) => compare(a.name, b.name)),
    },
  };
}

export class SnapshotError extends Error {}

/** Checks the parts of a saved report that the comparison relies on. */
export function readSnapshot(path: string): Report {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new SnapshotError(path);
  }
  const report = data as Report;
  const valid =
    isObject(data) && data['schemaVersion'] === SCHEMA_VERSION &&
    // Pseudonyms are numbered per report, so two redacted reports do not share a namespace.
    data['redaction'] === 'secrets' &&
    Array.isArray(report.modules) && report.modules.every((m) => typeof m?.path === 'string' && Array.isArray(m.exports) && typeof m.contentHash === 'string' && typeof m.loc === 'number') &&
    Array.isArray(report.graph?.edges) && report.graph.edges.every((e) => typeof e?.from === 'string' && typeof e.to === 'string') &&
    Array.isArray(report.dependencies?.direct) && report.dependencies.direct.every((d) => typeof d?.name === 'string' && typeof d.range === 'string') &&
    typeof report.fingerprint?.structure === 'string' && isObject(report.fingerprint.metrics);
  if (!valid) throw new SnapshotError(path);
  return report;
}
