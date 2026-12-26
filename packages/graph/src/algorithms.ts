import { compare, type ModuleEdge } from '@repox/core';

export interface Graph {
  nodes: string[];
  out: Map<string, ModuleEdge[]>;
  in: Map<string, ModuleEdge[]>;
}

export function buildGraph(nodes: string[], edges: ModuleEdge[]): Graph {
  const graph: Graph = { nodes: [...nodes].sort(compare), out: new Map(), in: new Map() };
  for (const node of graph.nodes) {
    graph.out.set(node, []);
    graph.in.set(node, []);
  }
  for (const edge of edges) {
    if (!graph.out.has(edge.from) || !graph.in.has(edge.to)) continue;
    graph.out.get(edge.from)!.push(edge);
    graph.in.get(edge.to)!.push(edge);
  }
  return graph;
}

export const uniqueNeighbours = (edges: ModuleEdge[], end: 'from' | 'to'): string[] => [...new Set(edges.map((edge) => edge[end]))];

/**
 * Tarjan's strongly connected components, iterative. Type-only imports vanish at
 * compile time and cannot cause an initialisation cycle, so they are ignored.
 */
export function findCycles(graph: Graph): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const targets = (node: string) => uniqueNeighbours(graph.out.get(node)!.filter((edge) => edge.kind !== 'type'), 'to');

  for (const root of graph.nodes) {
    if (index.has(root)) continue;
    const enter = (node: string) => {
      index.set(node, index.size);
      low.set(node, index.get(node)!);
      stack.push(node);
      onStack.add(node);
      return { node, next: targets(node), at: 0 };
    };
    const work = [enter(root)];
    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const target = frame.next[frame.at++];
      if (target !== undefined) {
        if (!index.has(target)) work.push(enter(target));
        else if (onStack.has(target)) low.set(frame.node, Math.min(low.get(frame.node)!, index.get(target)!));
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.node, Math.min(low.get(parent.node)!, low.get(frame.node)!));
      if (low.get(frame.node) !== index.get(frame.node)) continue;
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== frame.node);
      if (component.length > 1 || targets(frame.node).includes(frame.node)) cycles.push(component.sort(compare));
    }
  }
  return cycles.sort((a, b) => b.length - a.length || compare(a[0]!, b[0]!));
}

/** PageRank over imports, scaled so the most central module is 1. Fixed iterations keep it reproducible. */
export function centrality(graph: Graph, iterations = 40, damping = 0.85): Map<string, number> {
  const count = graph.nodes.length;
  let rank = new Map(graph.nodes.map((node) => [node, 1 / count]));
  const targets = new Map(graph.nodes.map((node) => [node, uniqueNeighbours(graph.out.get(node)!, 'to')]));
  for (let i = 0; i < iterations; i++) {
    let dangling = 0;
    const next = new Map(graph.nodes.map((node) => [node, 0]));
    for (const node of graph.nodes) {
      const list = targets.get(node)!;
      if (list.length === 0) dangling += rank.get(node)!;
      for (const target of list) next.set(target, next.get(target)! + rank.get(node)! / list.length);
    }
    for (const node of graph.nodes) next.set(node, (1 - damping) / count + damping * (next.get(node)! + dangling / count));
    rank = next;
  }
  const max = Math.max(0, ...rank.values());
  return new Map([...rank].map(([node, value]) => [node, max === 0 ? 0 : value / max]));
}

/** 0 for an even distribution, approaching 1 when one item holds everything. */
export function gini(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  if (sorted.length === 0 || total === 0) return 0;
  const weighted = sorted.reduce((sum, value, i) => sum + (i + 1) * value, 0);
  return (2 * weighted) / (sorted.length * total) - (sorted.length + 1) / sorted.length;
}

export function normalisedEntropy(sizes: number[]): number {
  const positive = sizes.filter((size) => size > 0);
  const total = positive.reduce((sum, size) => sum + size, 0);
  if (positive.length < 2) return 0;
  const bits = positive.reduce((sum, size) => sum - (size / total) * Math.log2(size / total), 0);
  return bits / Math.log2(positive.length);
}

function ranks(values: number[]): number[] {
  const order = values.map((value, i) => [value, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let end = i;
    while (end + 1 < order.length && order[end + 1]![0] === order[i]![0]) end++;
    for (let j = i; j <= end; j++) out[order[j]![1]] = (i + end) / 2;
    i = end + 1;
  }
  return out;
}

/** Spearman correlation with averaged ties. Null when either side is constant or the sample is tiny. */
export function spearman(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 3) return null;
  const x = ranks(a);
  const y = ranks(b);
  const mean = (a.length - 1) / 2;
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = 0; i < x.length; i++) {
    xy += (x[i]! - mean) * (y[i]! - mean);
    xx += (x[i]! - mean) ** 2;
    yy += (y[i]! - mean) ** 2;
  }
  return xx === 0 || yy === 0 ? null : xy / Math.sqrt(xx * yy);
}
