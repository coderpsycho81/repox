import { compare, type EdgeKind, type Evidence, type ImpactedModule, type ImpactResult, type ModuleEdge, type ModuleRecord, type Report, type RiskFactorId, type RiskScore } from '@repox/core';
import { msg } from '@repox/i18n';
import { buildGraph, type Graph } from './algorithms.js';

/** Influence kept per import hop. */
export const HOP_DECAY = 0.6;
/** A type-only import breaks the build at worst, not the running program. */
export const TYPE_EDGE_FACTOR = 0.5;
/** Past six hops the remaining strength is below 3 %, so the score stops counting. */
export const SCORE_DEPTH = 6;

export const RISK_WEIGHTS: Record<RiskFactorId, number> = { reach: 0.35, centrality: 0.25, churn: 0.2, testGap: 0.1, cycle: 0.1 };

const round = (value: number, digits = 4): number => Number(value.toFixed(digits));
const edgeStrength = (kind: EdgeKind) => HOP_DECAY * (kind === 'type' ? TYPE_EDGE_FACTOR : 1);

export interface Reached {
  distance: number;
  strength: number;
  /** The import that brought this module in. */
  edge: ModuleEdge;
}

/** Level-by-level walk over importers. Among equally short paths the strongest wins. */
export function reachDependents(graph: Graph, seeds: Map<string, Reached | null>, maxDepth = Infinity): Map<string, Reached> {
  const seen = new Map<string, Reached>();
  let frontier = new Map<string, { distance: number; strength: number }>();
  for (const [path, reached] of seeds) {
    if (reached) seen.set(path, reached);
    frontier.set(path, reached ?? { distance: 0, strength: 1 });
  }
  let depth = 0;
  while (frontier.size > 0 && depth < maxDepth) {
    depth++;
    const next = new Map<string, Reached>();
    for (const [path, state] of frontier) {
      for (const edge of graph.in.get(path) ?? []) {
        if (seeds.has(edge.from) || seen.has(edge.from)) continue;
        const strength = state.strength * edgeStrength(edge.kind);
        const known = next.get(edge.from);
        if (!known || strength > known.strength) next.set(edge.from, { distance: state.distance + 1, strength, edge });
      }
    }
    for (const [path, reached] of next) seen.set(path, reached);
    frontier = next;
  }
  return seen;
}

export function scoreRisk(values: Record<RiskFactorId, number | null>): RiskScore {
  const available = (Object.keys(RISK_WEIGHTS) as RiskFactorId[]).filter((id) => values[id] !== null);
  const total = available.reduce((sum, id) => sum + RISK_WEIGHTS[id], 0);
  const factors = available.map((id) => {
    const weight = RISK_WEIGHTS[id] / total;
    const value = Math.min(1, Math.max(0, values[id]!));
    return { id, value: round(value), weight: round(weight), points: round(value * weight * 100, 1) };
  });
  const score = available.reduce((sum, id) => sum + (Math.min(1, Math.max(0, values[id]!)) * RISK_WEIGHTS[id] * 100) / total, 0);
  return { score: Math.round(score), factors };
}

/** Weighted dependents on a log scale: the step from 0 to 10 matters more than from 100 to 110. */
export function reachValue(reached: Iterable<Reached>, moduleCount: number): number {
  let sum = 0;
  for (const { strength, distance } of reached) if (distance <= SCORE_DEPTH) sum += strength;
  return moduleCount <= 1 ? 0 : Math.log1p(sum) / Math.log1p((moduleCount - 1) * HOP_DECAY);
}

type RiskInput = Pick<ModuleRecord, 'centrality' | 'churn' | 'tested' | 'cycle'>;

/** Several targets score as their worst member on every axis except reach, which is taken over the union. */
export function riskOf(modules: RiskInput[], reach: number, maxChurn: number): RiskScore {
  const churn = modules.map((module) => module.churn).filter((value) => value !== null);
  return scoreRisk({
    reach,
    centrality: Math.max(0, ...modules.map((module) => module.centrality)),
    churn: churn.length === 0 ? null : maxChurn === 0 ? 0 : Math.log1p(Math.max(...churn)) / Math.log1p(maxChurn),
    testGap: modules.some((module) => !module.tested) ? 1 : 0,
    cycle: modules.some((module) => module.cycle !== null) ? 1 : 0,
  });
}

export class ImpactTargetError extends Error {
  readonly reason: 'file' | 'symbol';
  readonly target: string;
  constructor(reason: 'file' | 'symbol', target: string) {
    super(`Unknown ${reason}: ${target}`);
    this.reason = reason;
    this.target = target;
  }
}

/** `src/a.ts#create` → file and symbol. A path that itself contains `#` is matched first. */
export function parseTarget(report: Report, input: string): { path: string; symbol: string | null } {
  const text = input.replace(/\\/g, '/').replace(/^\.\//, '');
  const known = (path: string) => report.modules.find((module) => module.path === path);
  if (known(text)) return { path: text, symbol: null };
  const hash = text.lastIndexOf('#');
  const path = hash < 0 ? text : text.slice(0, hash);
  const module = known(path);
  if (!module) throw new ImpactTargetError('file', path);
  const symbol = text.slice(hash + 1);
  if (!module.exports.some((item) => item.name === symbol)) throw new ImpactTargetError('symbol', symbol);
  return { path, symbol };
}

/** Follows a symbol through re-exports; every other importer that uses it becomes a file-level seed. */
function symbolSeeds(graph: Graph, path: string, symbol: string): Map<string, Reached> {
  const seeds = new Map<string, Reached>();
  const visited = new Set<string>();
  const queue = [{ path, symbol, distance: 0, strength: 1 }];
  while (queue.length > 0) {
    const item = queue.shift()!;
    const key = `${item.path}#${item.symbol}`;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const edge of graph.in.get(item.path) ?? []) {
      if (!edge.names.includes(item.symbol) && !edge.names.includes('*')) continue;
      const strength = item.strength * edgeStrength(edge.kind);
      const reached = { distance: item.distance + 1, strength, edge };
      const known = seeds.get(edge.from);
      // A direct use outranks a re-export in the same file: it makes the whole file affected.
      if (edge.from !== path && (!known || (known.edge.reexports && !edge.reexports))) seeds.set(edge.from, reached);
      for (const [imported, exposed] of edge.reexports ?? []) {
        // `export *` does not forward the default export.
        if (imported === '*' && exposed === '*' && item.symbol === 'default') continue;
        if (imported !== '*' && imported !== item.symbol) continue;
        queue.push({ path: edge.from, symbol: exposed === '*' ? item.symbol : exposed, distance: item.distance + 1, strength });
      }
    }
  }
  return seeds;
}

export function analyseImpact(report: Report, targets: { path: string; symbol: string | null }[]): ImpactResult {
  const graph = buildGraph(report.modules.map((module) => module.path), report.graph.edges);
  const byPath = new Map(report.modules.map((module) => [module.path, module]));
  const targetPaths = new Set(targets.map((target) => target.path));
  const reached = new Map<string, Reached>();
  const merge = (found: Map<string, Reached>) => {
    for (const [path, item] of found) {
      if (targetPaths.has(path)) continue;
      const known = reached.get(path);
      if (!known || item.distance < known.distance || (item.distance === known.distance && item.strength > known.strength)) reached.set(path, item);
    }
  };

  const whole = targets.filter((target) => target.symbol === null);
  merge(reachDependents(graph, new Map(whole.map((target) => [target.path, null]))));
  for (const target of targets) {
    if (target.symbol === null) continue;
    const seeds = symbolSeeds(graph, target.path, target.symbol);
    // A re-exporting module only passes the symbol on; its other importers are not affected.
    const carriers = new Set([...seeds].filter(([, item]) => item.edge.reexports).map(([path]) => path));
    merge(seeds);
    merge(reachDependents(graph, new Map([...seeds].filter(([path]) => !carriers.has(path)))));
  }

  const chain = (path: string): string[] => {
    const via = [path];
    let edge = reached.get(path)?.edge;
    while (edge) {
      if (via.includes(edge.to)) break;
      via.push(edge.to);
      edge = targetPaths.has(edge.to) ? undefined : reached.get(edge.to)?.edge;
    }
    return via.reverse();
  };
  const affected: ImpactedModule[] = [...reached]
    .map(([path, item]) => {
      const evidence: Evidence = { file: item.edge.from, line: item.edge.line, reason: msg('evidence.imports', { target: item.edge.to }) };
      return { path, distance: item.distance, strength: round(item.strength), via: chain(path), evidence: [evidence] as [Evidence] };
    })
    .sort((a, b) => a.distance - b.distance || b.strength - a.strength || compare(a.path, b.path));

  const modules = [...targetPaths].map((path) => byPath.get(path)!);
  const maxChurn = Math.max(0, ...report.modules.map((module) => module.churn ?? 0));
  return {
    targets,
    risk: riskOf(modules, reachValue(reached.values(), report.modules.length), maxChurn),
    affected,
    affectedTests: affected.filter((item) => byPath.get(item.path)!.layer === 'test').map((item) => item.path),
  };
}
