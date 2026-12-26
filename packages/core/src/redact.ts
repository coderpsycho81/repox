import type { MessageRef } from '@repox/i18n';
import type { Evidence, EvidenceList, RedactionMode, Report } from './schema.js';
import { basename, compare } from './text.js';

const SECRET_PATTERNS: RegExp[] = [
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bglpat-[\w-]{20,}/g,
  /\bxox[abprs]-[\w-]{10,}/g,
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bnpm_[A-Za-z0-9]{36}\b/g,
  /\bAIza[\w-]{35}\b/g,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@'"]*:[^\s/@'"]+@/gi;
/** `password: "…"`, `API_KEY=…`. The value must be a literal, so `token: string` is left alone. */
const ASSIGNMENT = /((?:pass(?:word|wd)?|secret|token|api[_-]?key|private[_-]?key|credential)\w*["']?\s*[:=]\s*)(["'`])([^"'`\s]{8,})\2/gi;
const SHELL_ASSIGNMENT = /\b([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|API_?KEY|PRIVATE_KEY)[A-Z0-9_]*=)([^\s"'$][^\s"']{5,})/g;

export const MASK = '[redacted]';

export function maskSecrets(text: string): string {
  let out = text;
  // Multi-line keys keep their line breaks so evidence line numbers stay valid.
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, (match) => MASK + '\n'.repeat(match.split('\n').length - 1));
  return out
    .replace(URL_CREDENTIALS, `$1${MASK}@`)
    .replace(ASSIGNMENT, `$1$2${MASK}$2`)
    .replace(SHELL_ASSIGNMENT, `$1${MASK}`);
}

/**
 * Stricter than masking: only formats that are credentials by construction.
 * Masking may over-match at no cost, but a finding should not.
 */
export const hasCredential = (text: string): boolean => [...SECRET_PATTERNS, URL_CREDENTIALS].some((pattern) => text.search(pattern) >= 0);

function mapStrings<T>(value: T, fn: (text: string) => string): T {
  if (typeof value === 'string') return fn(value) as T;
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapStrings(item, fn)])) as T;
  }
  return value;
}

/** Names that describe the toolchain, not the project. */
const PUBLIC_NAMES = new Set([
  'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock', 'tsconfig.json', 'jsconfig.json',
  'vite.config.ts', 'vite.config.js', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'requirements.txt', 'Cargo.toml', 'Cargo.lock',
  'go.mod', 'go.sum', 'Dockerfile', '.nvmrc', '.node-version', '.python-version', '.env.example', '.env.sample', '.env.template',
  'README.md', 'LICENSE',
]);

class Aliases {
  readonly #paths = new Map<string, string>();
  readonly #names = new Map<string, string>();

  constructor(paths: Iterable<string>) {
    const folders = new Map<string, string>();
    let files = 0;
    // Numbered in sorted order rather than hashed: hashes of short names can be looked up in a dictionary.
    for (const path of [...new Set(paths)].sort(compare)) {
      const parts = path.split('/');
      const name = parts.pop()!;
      let prefix = '';
      const aliased = parts.map((part) => {
        prefix += `${part}/`;
        if (!folders.has(prefix)) folders.set(prefix, `dir-${folders.size + 1}`);
        return folders.get(prefix)!;
      });
      files++;
      const extension = /\.[a-z0-9]{1,5}$/i.exec(name)?.[0] ?? '';
      const alias = PUBLIC_NAMES.has(name) ? name : `file-${files}${extension}`;
      this.#paths.set(path, [...aliased, alias].join('/'));
      if (aliased.length > 0) this.#paths.set(parts.join('/'), aliased.join('/'));
    }
  }

  path(value: string): string {
    return this.#paths.get(value) ?? (value === '.' ? '.' : MASK);
  }

  name(value: string, prefix: string): string {
    if (value === '*' || value === 'default') return value;
    const key = `${prefix}:${value}`;
    if (!this.#names.has(key)) this.#names.set(key, `${prefix}-${this.#names.size + 1}`);
    return this.#names.get(key)!;
  }

  knows(value: string): boolean {
    return this.#paths.has(value);
  }
}

/** Version ranges can also be private URLs; those do not match. */
const PLAIN_RANGE = /^[\w\s.<>=^~|*+,-]*$/;

/** Parameters whose values are public vocabulary: versions, manifest field names, tool names. */
const SAFE_PARAMS = new Set(['count', 'version', 'range', 'locked', 'field', 'tool']);

/**
 * Replaces paths, symbols, variables and workspace names. Built field by field:
 * a new free-text field has to be handled here or the leak test fails.
 */
function pseudonymise(report: Report, internalPackages: ReadonlySet<string>): Report {
  const alias = new Aliases([...report.files, ...report.modules.map((m) => m.path), ...report.coverage.skipped.map((s) => s.path)]);
  const pkg = (name: string) => (internalPackages.has(name) ? alias.name(name, 'package') : name);
  const message = (ref: MessageRef): MessageRef => ({
    key: ref.key,
    params: Object.fromEntries(
      Object.entries(ref.params ?? {}).map(([key, value]) => {
        if (typeof value === 'number') return [key, value];
        if (alias.knows(value)) return [key, alias.path(value)];
        if (key === 'package') return [key, pkg(value)];
        if (key === 'env') return [key, alias.name(value, 'VAR')];
        return [key, SAFE_PARAMS.has(key) && PLAIN_RANGE.test(value) ? value : MASK];
      }),
    ),
  });
  const evidence = (list: EvidenceList): EvidenceList =>
    list.map((item): Evidence => ({ ...item, file: alias.path(item.file), reason: message(item.reason) })) as EvidenceList;
  const dna = (items: Report['dna']['configs']) =>
    items.map((item, index) => ({
      ...item,
      id: `item-${index + 1}`,
      label: message(item.label),
      value: alias.knows(item.value) ? alias.path(item.value) : /^[\s\d.<>=^~|*x-]+$/.test(item.value) ? item.value : MASK,
      evidence: evidence(item.evidence),
    }));

  return {
    ...report,
    project: { name: 'project', source: { ...report.project.source, revision: null, commit: null } },
    files: report.files.map((file) => alias.path(file)),
    dna: { ...report.dna, entryPoints: dna(report.dna.entryPoints), runtimes: dna(report.dna.runtimes), configs: dna(report.dna.configs) },
    modules: report.modules.map((module) => ({
      ...module,
      path: alias.path(module.path),
      contentHash: '',
      exports: module.exports.map((symbol) => ({ ...symbol, name: alias.name(symbol.name, 'symbol') })),
    })),
    graph: {
      edges: report.graph.edges.map((edge) => ({
        ...edge,
        from: alias.path(edge.from),
        to: alias.path(edge.to),
        names: edge.names.map((name) => alias.name(name, 'symbol')),
        ...(edge.reexports && {
          reexports: edge.reexports.map(([a, b]): [string, string] => [alias.name(a, 'symbol'), alias.name(b, 'symbol')]),
        }),
      })),
      cycles: report.graph.cycles.map((cycle) => cycle.map((path) => alias.path(path))),
    },
    dependencies: {
      ...report.dependencies,
      direct: report.dependencies.direct.map((dep) => ({
        ...dep,
        name: pkg(dep.name),
        range: PLAIN_RANGE.test(dep.range) ? dep.range : MASK,
        manifest: alias.path(dep.manifest),
        usedBy: dep.usedBy.map((path) => alias.path(path)),
        evidence: evidence(dep.evidence),
      })),
      hubs: report.dependencies.hubs.map((hub) => ({ ...hub, name: pkg(hub.name), evidence: evidence(hub.evidence) })),
    },
    findings: report.findings.map((finding, index) => ({
      ...finding,
      id: `finding-${index + 1}`,
      ruleId: finding.ruleId.startsWith('pack/') ? alias.name(finding.ruleId, 'rule') : finding.ruleId,
      title: message(finding.title),
      evidence: evidence(finding.evidence),
    })),
    reproduction: {
      steps: report.reproduction.steps.map((step, index) => ({
        ...step,
        id: `step-${index + 1}`,
        title: message(step.title),
        command: step.command === null ? null : /^(npm (ci|install)|pnpm install|yarn install|go (build|test) \.\/\.\.\.|cargo (build|test))( --[a-z-]+)*$/.test(step.command) ? step.command : MASK,
        cwd: alias.path(step.cwd),
        evidence: evidence(step.evidence),
      })),
      environment: report.reproduction.environment.map((env) => ({ ...env, name: alias.name(env.name, 'VAR'), evidence: evidence(env.evidence) })),
      failurePatterns: report.reproduction.failurePatterns.map((pattern) => ({
        ...pattern,
        title: message(pattern.title),
        remedy: message(pattern.remedy),
        evidence: evidence(pattern.evidence),
      })),
    },
    fingerprint: { ...report.fingerprint, structure: '', content: '' },
    coverage: { ...report.coverage, skipped: report.coverage.skipped.map((item) => ({ ...item, path: alias.path(item.path) })) },
  };
}

export function redactReport(report: Report, mode: RedactionMode, internalPackages: ReadonlySet<string> = new Set()): Report {
  if (report.redaction === 'paths') return report;
  const masked = mapStrings(report, maskSecrets);
  return mode === 'paths' ? { ...pseudonymise(masked, internalPackages), redaction: 'paths' } : { ...masked, redaction: 'secrets' };
}

/** Files whose contents are never shown, even locally in the browser. */
export const isSensitiveFile = (path: string): boolean => {
  const name = basename(path);
  if (/^\.env\.(example|sample|template)$/.test(name)) return false;
  return /^\.env(\..+)?$|^\.npmrc$|^\.pypirc$|^\.netrc$|^id_(rsa|dsa|ecdsa|ed25519)$|\.(pem|key|p12|pfx|jks|keystore)$/i.test(name);
};
