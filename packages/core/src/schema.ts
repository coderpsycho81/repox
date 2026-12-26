import type { MessageRef } from '@repox/i18n';

export const SCHEMA_VERSION = '1.0';

/** A claim in a report always points at the place that supports it. */
export interface Evidence {
  /** Repository-relative path with forward slashes. */
  file: string;
  /** 1-based. Omitted when the evidence is the file itself. */
  line?: number;
  reason: MessageRef;
}

/** Non-empty by construction, so a finding without evidence does not compile. */
export type EvidenceList = [Evidence, ...Evidence[]];

export type Severity = 'high' | 'medium' | 'low' | 'info';
export type FindingCategory = 'dependency' | 'architecture' | 'reproduction' | 'security';

export interface Finding {
  /** Stable across runs: derived from the rule and its evidence, not from position. */
  id: string;
  ruleId: string;
  category: FindingCategory;
  severity: Severity;
  title: MessageRef;
  evidence: EvidenceList;
}

export type Language = 'typescript' | 'javascript' | 'python';

export type Layer = 'ui' | 'api' | 'domain' | 'data' | 'cli' | 'config' | 'test' | 'other';

export type EdgeKind = 'static' | 'type' | 'dynamic' | 'require' | 'reexport';

export interface ModuleEdge {
  from: string;
  to: string;
  line: number;
  kind: EdgeKind;
  /** Imported names. `*` means the whole module object. */
  names: string[];
  /** For re-exports: [name in target, name exposed by `from`]. */
  reexports?: [string, string][];
}

export interface ExportedSymbol {
  name: string;
  line: number;
}

export type RiskFactorId = 'reach' | 'centrality' | 'churn' | 'testGap' | 'cycle';

export interface RiskFactor {
  id: RiskFactorId;
  /** Normalised to 0..1. */
  value: number;
  /** Effective weight after redistribution when history is unavailable. */
  weight: number;
  /** Points contributed to the 0..100 score. */
  points: number;
}

export interface RiskScore {
  score: number;
  factors: RiskFactor[];
}

export interface ModuleRecord {
  path: string;
  language: Language;
  layer: Layer;
  loc: number;
  contentHash: string;
  exports: ExportedSymbol[];
  fanIn: number;
  fanOut: number;
  /** PageRank divided by the maximum in the graph. */
  centrality: number;
  /** Commits touching the file in the inspected window; null without Git history. */
  churn: number | null;
  /** Index into `graph.cycles`, or null. */
  cycle: number | null;
  tested: boolean;
  risk: RiskScore;
}

export type Ecosystem = 'npm' | 'pypi' | 'cargo' | 'go';
export type DependencyScope = 'runtime' | 'dev' | 'peer' | 'optional';

export interface DependencyRecord {
  name: string;
  ecosystem: Ecosystem;
  scope: DependencyScope;
  range: string;
  /** Resolved version from the lockfile, when one is present and readable. */
  locked: string | null;
  manifest: string;
  /** Modules importing the package. */
  usedBy: string[];
  evidence: EvidenceList;
}

export interface PackageHub {
  name: string;
  version: string;
  dependents: number;
  evidence: EvidenceList;
}

export interface DnaItem {
  id: string;
  label: MessageRef;
  value: string;
  evidence: EvidenceList;
}

export interface LayerSummary {
  layer: Layer;
  modules: number;
  loc: number;
}

export interface ProjectDna {
  languages: { language: Language; modules: number; loc: number }[];
  entryPoints: DnaItem[];
  runtimes: DnaItem[];
  configs: DnaItem[];
  layers: LayerSummary[];
  /** Import counts between layers, sorted by source then target. */
  layerEdges: { from: Layer; to: Layer; count: number }[];
}

/** What running a step would do. REPOX itself never runs steps. */
export type StepEffect = 'reads' | 'writes' | 'network' | 'executes';
export type StepKind = 'toolchain' | 'environment' | 'install' | 'build' | 'test' | 'start';

export interface ReproStep {
  id: string;
  kind: StepKind;
  title: MessageRef;
  command: string | null;
  /** Repository-relative; `.` is the root. */
  cwd: string;
  effects: StepEffect[];
  evidence: EvidenceList;
}

export interface EnvVariable {
  name: string;
  documented: boolean;
  evidence: EvidenceList;
}

export interface FailurePattern {
  id: string;
  title: MessageRef;
  remedy: MessageRef;
  evidence: EvidenceList;
}

export interface ReproductionPlan {
  steps: ReproStep[];
  environment: EnvVariable[];
  failurePatterns: FailurePattern[];
}

export interface FingerprintMetrics {
  modules: number;
  edges: number;
  cycles: number;
  modulesInCycles: number;
  maxFanIn: number;
  /** Shannon entropy of code size over folders, normalised to 0..1. */
  folderEntropy: number;
  /** Gini coefficient of fan-in: 0 is even, 1 is one hub. */
  fanInConcentration: number;
  /** Spearman rank correlation of churn and fan-in; null without history. */
  churnCoupling: number | null;
}

export interface Fingerprint {
  /** Hash of paths, exports and edges. Stable under edits that keep the structure. */
  structure: string;
  /** Hash of paths and line-ending-normalised contents. */
  content: string;
  metrics: FingerprintMetrics;
}

export interface SourceInfo {
  kind: 'worktree' | 'revision';
  /** Label supplied by the user for a revision, e.g. `v1.2.0`. */
  revision: string | null;
  commit: string | null;
  hasHistory: boolean;
}

export type SkipReason = 'too-large' | 'symlink' | 'binary' | 'unreadable' | 'limit';

export interface Coverage {
  filesListed: number;
  modulesAnalysed: number;
  skipped: { path: string; reason: SkipReason }[];
}

export type RedactionMode = 'secrets' | 'paths';

export interface Report {
  schemaVersion: typeof SCHEMA_VERSION;
  tool: { name: 'repox'; version: string };
  project: { name: string; source: SourceInfo };
  redaction: RedactionMode;
  /** All listed files, for the tree view. Modules carry the analysis. */
  files: string[];
  dna: ProjectDna;
  modules: ModuleRecord[];
  graph: { edges: ModuleEdge[]; cycles: string[][] };
  dependencies: { direct: DependencyRecord[]; lockedPackages: number; hubs: PackageHub[] };
  findings: Finding[];
  reproduction: ReproductionPlan;
  fingerprint: Fingerprint;
  coverage: Coverage;
}

export interface ImpactedModule {
  path: string;
  /** Import hops from the closest target. */
  distance: number;
  /** 0..1, decays with distance and halves over type-only edges. */
  strength: number;
  /** Path from the target to this module. */
  via: string[];
  evidence: EvidenceList;
}

export interface ImpactResult {
  targets: { path: string; symbol: string | null }[];
  risk: RiskScore;
  affected: ImpactedModule[];
  affectedTests: string[];
}

export interface DriftComponent {
  id: 'modules' | 'imports' | 'dependencies' | 'cycles' | 'folders';
  value: number;
  weight: number;
  points: number;
}

export interface FingerprintDiff {
  base: { label: string; structure: string; metrics: FingerprintMetrics };
  head: { label: string; structure: string; metrics: FingerprintMetrics };
  /** 0 is structurally identical, 100 shares nothing. */
  drift: number;
  components: DriftComponent[];
  modules: { added: string[]; removed: string[]; moved: { from: string; to: string }[]; changed: string[] };
  edges: { added: { from: string; to: string; line: number }[]; removed: { from: string; to: string; line: number }[] };
  dependencies: { added: string[]; removed: string[]; changed: { name: string; from: string; to: string }[] };
}

/** Input to a language adapter. */
export interface ParsedImport {
  specifier: string;
  line: number;
  kind: EdgeKind;
  names: string[];
  reexports?: [string, string][];
  /** Python only: number of leading dots. */
  level?: number;
}

export interface ParsedModule {
  imports: ParsedImport[];
  exports: ExportedSymbol[];
  env: { name: string; line: number }[];
  /** Line of a shebang or `__main__` guard. */
  entryLine: number | null;
}

export interface LanguageAdapter {
  language(path: string): Language | null;
  parse(path: string, text: string): ParsedModule;
}
