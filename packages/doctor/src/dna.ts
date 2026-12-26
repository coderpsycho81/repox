import { basename, compare, joinPath, lineOf, type DnaItem, type Evidence, type FileSource, type Layer, type LayerSummary, type ModuleEdge, type ModuleRecord, type ParsedModule, type ProjectDna } from '@repox/core';
import { msg, type MessageRef } from '@repox/i18n';
import { layerOf } from './layers.js';
import { isObject, objectAt, stringAt, type Manifest } from './manifests.js';

const CONFIG_FILES: [RegExp, MessageRef][] = [
  [/^package\.json$/, msg('config.npm')],
  [/^(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum)$/, msg('config.lockfile')],
  [/^pnpm-workspace\.yaml$/, msg('config.workspace')],
  [/^(ts|js)config(\..+)?\.json$/, msg('config.compiler')],
  [/^(vite|webpack|rollup|rspack|next|nuxt|astro|svelte)\.config\.[cm]?[jt]s$/, msg('config.bundler')],
  [/^(vitest|jest|playwright|cypress)\.config\.[cm]?[jt]s$|^(pytest|tox)\.ini$/, msg('config.tests')],
  [/^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\..+)?|biome\.jsonc?|ruff\.toml|\.prettierrc(\..+)?)$/, msg('config.lint')],
  [/^(pyproject\.toml|requirements([-_.]\w+)*\.txt|setup\.(py|cfg))$/, msg('config.python')],
  [/^Cargo\.toml$/, msg('config.rust')],
  [/^go\.mod$/, msg('config.go')],
  [/^(Dockerfile(\..+)?|(docker-)?compose(\..+)?\.ya?ml)$/, msg('config.container')],
  [/^\.env\.(example|sample|template)$/, msg('config.env')],
  [/^(\.gitlab-ci\.yml|Jenkinsfile)$/, msg('config.ci')],
];

function configLabel(path: string): MessageRef | null {
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)) return msg('config.ci');
  return CONFIG_FILES.find(([pattern]) => pattern.test(basename(path)))?.[1] ?? null;
}

const item = (kind: string, label: MessageRef, value: string, evidence: Evidence): DnaItem => ({ id: `${kind}:${evidence.file}:${label.key}:${value}`, label, value, evidence: [evidence] });

const declaredIn = (file: string, text: string, field: string, shown = field): Evidence => {
  const line = lineOf(text, new RegExp(`(^|[\\s"'])${field.replace(/[.]/g, '\\.')}["']?\\s*[:=]`));
  return { file, ...(line !== undefined && { line }), reason: msg('evidence.field', { field: shown }) };
};

/** Collects string targets from an `exports` map without interpreting conditions. */
function exportTargets(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value];
  return isObject(value) && depth < 6 ? Object.values(value).flatMap((inner) => exportTargets(inner, depth + 1)) : [];
}

function entryPoints(manifests: Manifest[], files: string[], parsed: Map<string, ParsedModule>): DnaItem[] {
  const items: DnaItem[] = [];
  for (const { path, dir, data, text, ecosystem } of manifests) {
    if (ecosystem === 'npm') {
      const bin = data['bin'];
      const add = (label: MessageRef, field: string, targets: string[]) => {
        for (const target of new Set(targets)) items.push(item('entry', label, joinPath(dir, target) ?? target, declaredIn(path, text, field)));
      };
      add(msg('entry.binary'), 'bin', typeof bin === 'string' ? [bin] : exportTargets(bin));
      const exported = exportTargets(data['exports']).filter((target) => !/\.d\.[cm]?ts$|package\.json$|\*/.test(target));
      add(msg('entry.library'), exported.length > 0 ? 'exports' : 'main', exported.length > 0 ? exported : [stringAt(data, 'main') ?? []].flat());
    } else if (ecosystem === 'pypi') {
      for (const [name, target] of Object.entries(objectAt(data, 'project', 'scripts'))) {
        items.push(item('entry', msg('entry.binary'), String(target), declaredIn(path, text, name, 'project.scripts')));
      }
    }
  }
  for (const [path, { entryLine }] of parsed) {
    if (entryLine !== null && layerOf(path) !== 'test') items.push(item('entry', msg('entry.script'), path, { file: path, line: entryLine, reason: msg('evidence.executable') }));
  }
  for (const path of files) {
    if (/(^|\/)(src\/main\.(rs|[jt]sx?)|main\.go|manage\.py|index\.html)$/.test(path) && layerOf(path) !== 'test') {
      items.push(item('entry', msg('entry.conventional'), path, { file: path, reason: msg('evidence.convention') }));
    }
  }
  const seen = new Set<string>();
  return items.filter(({ value }) => !seen.has(value) && seen.add(value));
}

function runtimes(source: FileSource, manifests: Manifest[]): DnaItem[] {
  const items: DnaItem[] = [];
  for (const { path, data, text, ecosystem } of manifests) {
    const add = (label: MessageRef, value: string | null, field: string) => {
      if (value) items.push(item('runtime', label, value, declaredIn(path, text, field)));
    };
    if (ecosystem === 'npm') {
      add(msg('runtime.node'), stringAt(objectAt(data, 'engines'), 'node'), 'node');
      add(msg('runtime.packageManager'), stringAt(data, 'packageManager'), 'packageManager');
    } else if (ecosystem === 'pypi') {
      add(msg('runtime.python'), stringAt(objectAt(data, 'project'), 'requires-python'), 'requires-python');
      add(msg('runtime.python'), stringAt(objectAt(data, 'tool', 'poetry', 'dependencies'), 'python'), 'python');
    } else if (ecosystem === 'cargo') {
      add(msg('runtime.rust'), stringAt(objectAt(data, 'package'), 'rust-version'), 'rust-version');
    } else {
      const line = lineOf(text, /^go\s+\d/);
      if (line) items.push(item('runtime', msg('runtime.go'), text.split('\n')[line - 1]!.replace(/^go\s+/, '').trim(), { file: path, line, reason: msg('evidence.field', { field: 'go' }) }));
    }
  }
  for (const [name, label] of [['.nvmrc', msg('runtime.node')], ['.node-version', msg('runtime.node')], ['.python-version', msg('runtime.python')]] as const) {
    const value = source.read(name)?.trim();
    if (value) items.push(item('runtime', label, value.split('\n')[0]!.trim(), { file: name, line: 1, reason: msg('evidence.versionFile') }));
  }
  // Workspaces often repeat the same requirement; one line per distinct value is enough.
  const seen = new Set<string>();
  return items.filter(({ label, value }) => !seen.has(label.key + value) && seen.add(label.key + value));
}

export function buildDna(source: FileSource, manifests: Manifest[], modules: ModuleRecord[], edges: ModuleEdge[], parsed: Map<string, ParsedModule>): ProjectDna {
  const summarise = <K extends string>(key: (module: ModuleRecord) => K) => {
    const totals = new Map<K, { modules: number; loc: number }>();
    for (const module of modules) {
      const entry = totals.get(key(module)) ?? { modules: 0, loc: 0 };
      entry.modules++;
      entry.loc += module.loc;
      totals.set(key(module), entry);
    }
    return [...totals].sort((a, b) => b[1].loc - a[1].loc || compare(a[0], b[0]));
  };
  const layers = new Map(modules.map((module) => [module.path, module.layer]));
  const pairs = new Map<string, number>();
  for (const { from, to } of edges) {
    const key = `${layers.get(from)!} ${layers.get(to)!}`;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  return {
    languages: summarise((module) => module.language).map(([language, totals]) => ({ language, ...totals })),
    entryPoints: entryPoints(manifests, source.files, parsed),
    runtimes: runtimes(source, manifests),
    configs: source.files.flatMap((path) => {
      const label = layerOf(path) === 'test' ? null : configLabel(path);
      return label ? [item('config', label, path, { file: path, reason: msg('evidence.recognisedName') })] : [];
    }),
    layers: summarise((module) => module.layer).map(([layer, totals]): LayerSummary => ({ layer, ...totals })),
    layerEdges: [...pairs].sort((a, b) => compare(a[0], b[0])).map(([key, count]) => {
      const [from, to] = key.split(' ') as [Layer, Layer];
      return { from, to, count };
    }),
  };
}
