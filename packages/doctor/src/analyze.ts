import { basename as nodeBasename, resolve } from 'node:path';
import {
  compare, DEFAULT_LIMITS, ecmascriptAdapter, EcmascriptResolver, hasCredential, isSensitiveFile, normaliseText, packageName, openRevision, openWorktree, pythonAdapter, PythonResolver,
  basename, redactReport, SCHEMA_VERSION, sha256, type EvidenceList, type FileSource, type Finding, type Limits, type ModuleEdge, type ModuleRecord, type ParsedModule, type Report, type Resolution,
} from '@repox/core';
import { buildGraph, centrality, findCycles, reachDependents, reachValue, riskOf, SCORE_DEPTH, uniqueNeighbours, type Graph } from '@repox/graph';
import { msg } from '@repox/i18n';
import { analyseDependencies, type ExternalImport } from './dependencies.js';
import { buildDna } from './dna.js';
import { finding, sortFindings } from './findings.js';
import { buildFingerprint } from './fingerprint.js';
import { layerOf } from './layers.js';
import { npmWorkspaces, readLockfiles, readManifests } from './manifests.js';
import { planReproduction } from './reproduction.js';
import { applyRules, parseRulePack, type BoundaryRule } from './rules.js';

export const TOOL_VERSION = '0.1.0';

/** Parsed modules keyed by path and content, so `watch` only re-parses what changed. */
export type ParseCache = Map<string, { hash: string; module: ParsedModule }>;

export interface AnalyzeOptions {
  root: string;
  revision?: string;
  limits?: Partial<Limits>;
  rules?: BoundaryRule[];
  cache?: ParseCache;
}

export interface Analysis {
  report: Report;
  source: FileSource;
  /** Package names defined by the project itself; hidden in `paths` redaction. */
  internalPackages: Set<string>;
}

const PROJECT_RULES = ['.repox/rules.yaml', '.repox/rules.yml', '.repox/rules.json'];

interface Linked {
  edges: ModuleEdge[];
  externals: ExternalImport[];
  findings: Finding[];
}

function link(source: FileSource, parsed: Map<string, ParsedModule>, workspaces: ReturnType<typeof npmWorkspaces>): Linked {
  const files = new Set(source.files);
  const ecmascript = new EcmascriptResolver(files, (path) => source.read(path), workspaces);
  const python = new PythonResolver(files);
  const edges: ModuleEdge[] = [];
  const externals: ExternalImport[] = [];
  const findings: Finding[] = [];
  const local = new Set(workspaces.map((workspace) => workspace.name));
  for (const [from, module] of parsed) {
    for (const item of module.imports) {
      const results: { resolution: Resolution; names: string[] }[] = from.endsWith('.py') ? python.resolve(from, item) : [{ resolution: ecmascript.resolve(from, item), names: item.names }];
      for (const { resolution, names } of results) {
        if (resolution.kind === 'module') {
          // A workspace package is both an internal edge and a dependency that has to be declared.
          const name = packageName(item.specifier);
          if (local.has(name) && !from.endsWith('.py')) externals.push({ module: from, name, line: item.line, kind: item.kind });
          if (!parsed.has(resolution.path) || resolution.path === from) continue;
          edges.push({ from, to: resolution.path, line: item.line, kind: item.kind, names, ...(item.reexports && { reexports: item.reexports }) });
        } else if (resolution.kind === 'package') externals.push({ module: from, name: resolution.name, line: item.line, kind: item.kind });
        else if (resolution.kind === 'missing' && layerOf(from) !== 'test') {
          const specifier = '.'.repeat(item.level ?? 0) + item.specifier;
          findings.push(finding('imports/unresolved', 'architecture', 'medium', msg('finding.unresolved', { specifier }), [{ file: from, line: item.line, reason: msg('evidence.unresolved', { specifier }) }]));
        }
      }
    }
  }
  edges.sort((a, b) => compare(a.from, b.from) || a.line - b.line || compare(a.to, b.to));
  return { edges, externals, findings };
}

/** Shortest loop through the first member: a short, checkable proof that the component is cyclic. */
function cycleEvidence(cycle: string[], graph: Graph): EvidenceList {
  const members = new Set(cycle);
  const start = cycle[0]!;
  const via = new Map<string, ModuleEdge>();
  const queue = [start];
  while (queue.length > 0 && !via.has(start)) {
    for (const edge of graph.out.get(queue.shift()!)!) {
      if (edge.kind === 'type' || !members.has(edge.to) || via.has(edge.to)) continue;
      via.set(edge.to, edge);
      queue.push(edge.to);
    }
  }
  const loop: ModuleEdge[] = [];
  for (let edge = via.get(start)!; ; edge = via.get(edge.from)!) {
    loop.unshift(edge);
    if (edge.from === start) break;
  }
  return loop.map((edge) => ({ file: edge.from, line: edge.line, reason: msg('evidence.imports', { target: edge.to }) })) as EvidenceList;
}

function reachableFromTests(paths: string[], graph: Graph): Set<string> {
  const seen = new Set(paths.filter((path) => layerOf(path) === 'test'));
  const queue = [...seen];
  while (queue.length > 0) {
    for (const target of uniqueNeighbours(graph.out.get(queue.pop()!)!, 'to')) {
      if (seen.has(target)) continue;
      seen.add(target);
      queue.push(target);
    }
  }
  return seen;
}

function securityFindings(source: FileSource): Finding[] {
  const findings: Finding[] = [];
  for (const path of source.files) {
    if (isSensitiveFile(path)) {
      // Presence is enough to report. The file is not opened.
      if (source.info.commit && /^\.env/.test(basename(path))) findings.push(finding('security/env-file', 'security', 'high', msg('finding.envFile'), [{ file: path, reason: msg('evidence.notIgnored') }]));
      continue;
    }
    if (layerOf(path) === 'test' || !/\.([cm]?[jt]sx?|py|json|ya?ml|toml|env\.example)$/.test(path) || /(-lock\.(json|yaml)|\.lock)$/.test(path)) continue;
    const text = source.read(path);
    if (!text || !hasCredential(text)) continue;
    const line = text.split('\n').findIndex(hasCredential) + 1;
    findings.push(finding('security/possible-secret', 'security', 'medium', msg('finding.possibleSecret'), [{ file: path, ...(line > 0 && { line }), reason: msg('evidence.secretPattern') }]));
  }
  return findings;
}

export function analyzeProject(options: AnalyzeOptions): Analysis {
  const root = resolve(options.root);
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const source = options.revision ? openRevision(root, options.revision, limits) : openWorktree(root, limits);

  const parsed = new Map<string, ParsedModule>();
  const facts = new Map<string, { loc: number; hash: string }>();
  for (const path of source.files) {
    const adapter = [ecmascriptAdapter, pythonAdapter].find((candidate) => candidate.language(path));
    const raw = adapter ? source.read(path) : null;
    if (!adapter || raw === null) continue;
    const text = normaliseText(raw);
    const hash = sha256(text);
    const cached = options.cache?.get(path);
    const module = cached?.hash === hash ? cached.module : adapter.parse(path, text);
    options.cache?.set(path, { hash, module });
    parsed.set(path, module);
    facts.set(path, { hash, loc: text.split('\n').filter((line) => line.trim() !== '').length });
  }

  const { manifests, unparsable } = readManifests(source);
  const locks = readLockfiles(source);
  const workspaces = npmWorkspaces(manifests);
  const linked = link(source, parsed, workspaces);
  const paths = [...parsed.keys()].sort(compare);
  const graph = buildGraph(paths, linked.edges);
  const cycles = findCycles(graph);
  const cycleOf = new Map(cycles.flatMap((cycle, index) => cycle.map((path) => [path, index] as const)));
  const central = centrality(graph);
  const churn = source.churn();
  const maxChurn = Math.max(0, ...paths.map((path) => churn?.get(path) ?? 0));
  const tested = reachableFromTests(paths, graph);

  const modules = paths.map((path): ModuleRecord => {
    const base = { centrality: Number(central.get(path)!.toFixed(4)), churn: churn ? (churn.get(path) ?? 0) : null, cycle: cycleOf.get(path) ?? null, tested: tested.has(path) };
    const reach = reachValue(reachDependents(graph, new Map([[path, null]]), SCORE_DEPTH).values(), paths.length);
    return {
      path,
      language: ecmascriptAdapter.language(path) ?? 'python',
      layer: layerOf(path),
      loc: facts.get(path)!.loc,
      contentHash: facts.get(path)!.hash,
      exports: parsed.get(path)!.exports,
      fanIn: uniqueNeighbours(graph.in.get(path)!, 'from').length,
      fanOut: uniqueNeighbours(graph.out.get(path)!, 'to').length,
      ...base,
      risk: riskOf([base], reach, maxChurn),
    };
  });

  const dependencies = analyseDependencies(source, manifests, locks.lockfiles, linked.externals);
  const reproduction = planReproduction(source, manifests, locks.lockfiles, parsed, dependencies.findings);
  const projectRules = PROJECT_RULES.flatMap((path) => {
    const text = source.read(path);
    return text === null ? [] : parseRulePack(text, path);
  });
  const findings = sortFindings([
    ...dependencies.findings,
    ...reproduction.findings,
    ...linked.findings,
    ...securityFindings(source),
    ...applyRules([...projectRules, ...(options.rules ?? [])], linked.edges),
    ...cycles.map((cycle) => finding('arch/cycle', 'architecture', cycle.every((path) => layerOf(path) === 'test') ? 'low' : 'medium', msg('finding.cycle', { count: cycle.length }), cycleEvidence(cycle, graph))),
    ...[...unparsable, ...locks.unparsable].map((file) => finding('config/unparsable', 'reproduction', 'medium', msg('finding.unparsable'), [{ file: file.path, ...('line' in file && typeof file.line === 'number' && { line: file.line }), reason: msg('evidence.unparsable') }])),
  ]);

  const report: Report = {
    schemaVersion: SCHEMA_VERSION,
    tool: { name: 'repox', version: TOOL_VERSION },
    // The folder name only: an absolute path would leak the user name into shared reports.
    project: { name: nodeBasename(root), source: source.info },
    redaction: 'secrets',
    files: source.files,
    dna: buildDna(source, manifests, modules, linked.edges, parsed),
    modules,
    graph: { edges: linked.edges, cycles },
    dependencies: dependencies.dependencies,
    findings,
    reproduction: reproduction.plan,
    fingerprint: buildFingerprint(modules, linked.edges, cycles),
    coverage: { filesListed: source.files.length, modulesAnalysed: modules.length, skipped: [...source.skipped].sort((a, b) => compare(a.path, b.path)) },
  };
  return { report: redactReport(report, 'secrets'), source, internalPackages: new Set(manifests.flatMap((manifest) => manifest.name ?? [])) };
}

