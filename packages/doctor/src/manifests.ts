import { basename, compare, dirname, lineOf, escapeRegExp, type DependencyScope, type Ecosystem, type FileSource, type Workspace } from '@repox/core';
import { parse as parseToml } from 'smol-toml';
import { parse as parseYaml } from 'yaml';
import { layerOf } from './layers.js';

type Json = Record<string, unknown>;

export const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
export const objectAt = (value: unknown, ...keys: string[]): Json => {
  let current = value;
  for (const key of keys) current = isObject(current) && Object.hasOwn(current, key) ? current[key] : undefined;
  return isObject(current) ? current : {};
};
export const stringAt = (value: unknown, key: string): string | null => {
  const found = isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  return typeof found === 'string' ? found : null;
};

export interface DeclaredDependency {
  name: string;
  range: string;
  scope: DependencyScope;
  line: number;
}

export interface Manifest {
  path: string;
  dir: string;
  ecosystem: Ecosystem;
  name: string | null;
  text: string;
  data: Json;
  dependencies: DeclaredDependency[];
}

export interface ManifestSet {
  manifests: Manifest[];
  unparsable: { path: string; line?: number }[];
}

export const NPM_SECTIONS: [string, DependencyScope][] = [
  ['dependencies', 'runtime'],
  ['devDependencies', 'dev'],
  ['peerDependencies', 'peer'],
  ['optionalDependencies', 'optional'],
];

/** PEP 503. */
export const normalisePython = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

function npmDependencies(data: Json, text: string): DeclaredDependency[] {
  return NPM_SECTIONS.flatMap(([section, scope]) => {
    const sectionLine = lineOf(text, new RegExp(`"${section}"\\s*:`)) ?? 1;
    return Object.entries(objectAt(data, section))
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .map(([name, range]) => ({ name, range, scope, line: lineOf(text, new RegExp(`"${escapeRegExp(name)}"\\s*:`), sectionLine) ?? sectionLine }));
  });
}

const REQUIREMENT = /^\s*([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*([^;#]*)/;

function pythonRequirement(text: string, scope: DependencyScope, line: number): DeclaredDependency[] {
  const match = REQUIREMENT.exec(text);
  return match ? [{ name: match[1]!, range: match[2]!.trim(), scope, line }] : [];
}

const tableRange = (value: unknown): string => (typeof value === 'string' ? value : (stringAt(value, 'version') ?? stringAt(value, 'git') ?? stringAt(value, 'path') ?? ''));

function pyprojectDependencies(data: Json, text: string): DeclaredDependency[] {
  const at = (name: string) => lineOf(text, new RegExp(`(^|["'\\s])${escapeRegExp(name)}\\b`)) ?? 1;
  const list = (value: unknown, scope: DependencyScope) =>
    (Array.isArray(value) ? value : []).filter((item) => typeof item === 'string').flatMap((item) => {
      const [parsed] = pythonRequirement(item, scope, 1);
      return parsed ? [{ ...parsed, line: at(parsed.name) }] : [];
    });
  const table = (value: Json, scope: DependencyScope) =>
    Object.entries(value).filter(([name]) => name !== 'python').map(([name, range]) => ({ name, range: tableRange(range), scope, line: at(name) }));
  const poetry = objectAt(data, 'tool', 'poetry');
  return [
    ...list(objectAt(data, 'project')['dependencies'], 'runtime'),
    ...Object.values(objectAt(data, 'project', 'optional-dependencies')).flatMap((value) => list(value, 'optional')),
    ...Object.values(objectAt(data, 'dependency-groups')).flatMap((value) => list(value, 'dev')),
    ...table(objectAt(poetry, 'dependencies'), 'runtime'),
    ...Object.keys(objectAt(poetry, 'group')).flatMap((group) => table(objectAt(poetry, 'group', group, 'dependencies'), 'dev')),
  ];
}

function cargoDependencies(data: Json, text: string): DeclaredDependency[] {
  return ([['dependencies', 'runtime'], ['dev-dependencies', 'dev'], ['build-dependencies', 'dev']] as const).flatMap(([section, scope]) =>
    Object.entries(objectAt(data, section)).map(([name, range]) => ({
      name, range: tableRange(range), scope, line: lineOf(text, new RegExp(`^\\s*(\\[[\\w.-]*dependencies\\.)?"?${escapeRegExp(name)}\\b`)) ?? 1,
    })),
  );
}

function goDependencies(text: string): DeclaredDependency[] {
  let inBlock = false;
  return text.split('\n').flatMap((line, index) => {
    if (/^\s*require\s*\(/.test(line)) inBlock = true;
    else if (inBlock && /^\s*\)/.test(line)) inBlock = false;
    const match = (inBlock ? /^\s*(\S+)\s+(v\S+)/ : /^\s*require\s+(\S+)\s+(v\S+)/).exec(line);
    return match && !line.includes('// indirect') ? [{ name: match[1]!, range: match[2]!, scope: 'runtime' as const, line: index + 1 }] : [];
  });
}

const errorLine = (error: unknown): number | undefined => {
  const line = (error as { line?: unknown }).line;
  return typeof line === 'number' ? line : undefined;
};

export function readManifests(source: FileSource): ManifestSet {
  const set: ManifestSet = { manifests: [], unparsable: [] };
  for (const path of source.files) {
    const file = basename(path);
    // Manifests inside fixtures describe test data, not this project.
    if (layerOf(path) === 'test') continue;
    const isRequirements = /^requirements([-_.]\w+)*\.txt$/.test(file);
    if (!isRequirements && !['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'].includes(file)) continue;
    const text = source.read(path)?.replace(/\r\n/g, '\n');
    if (text === undefined) continue;
    const base = { path, dir: dirname(path), text };
    try {
      if (file === 'package.json') {
        const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
        if (!isObject(data)) throw new SyntaxError('Expected an object');
        set.manifests.push({ ...base, ecosystem: 'npm', name: stringAt(data, 'name'), data, dependencies: npmDependencies(data, text) });
      } else if (isRequirements) {
        const scope = /dev|test/.test(file) ? 'dev' : 'runtime';
        const dependencies = text.split('\n').flatMap((line, i) => (/^\s*(#|-|$)|:\/\//.test(line) ? [] : pythonRequirement(line, scope, i + 1)));
        set.manifests.push({ ...base, ecosystem: 'pypi', name: null, data: {}, dependencies });
      } else if (file === 'go.mod') {
        const name = /^module\s+(\S+)/m.exec(text)?.[1] ?? null;
        set.manifests.push({ ...base, ecosystem: 'go', name, data: {}, dependencies: goDependencies(text) });
      } else {
        const data = parseToml(text) as Json;
        const cargo = file === 'Cargo.toml';
        const name = cargo ? stringAt(objectAt(data, 'package'), 'name') : (stringAt(objectAt(data, 'project'), 'name') ?? stringAt(objectAt(data, 'tool', 'poetry'), 'name'));
        set.manifests.push({ ...base, ecosystem: cargo ? 'cargo' : 'pypi', name, data, dependencies: cargo ? cargoDependencies(data, text) : pyprojectDependencies(data, text) });
      }
    } catch (error) {
      const line = errorLine(error);
      set.unparsable.push({ path, ...(line !== undefined && { line }) });
    }
  }
  set.manifests.sort((a, b) => a.dir.split('/').length - b.dir.split('/').length || compare(a.path, b.path));
  return set;
}

export const npmWorkspaces = (manifests: Manifest[]): Workspace[] =>
  manifests.filter((m) => m.ecosystem === 'npm' && m.name !== null).map((m) => ({ name: m.name!, dir: m.dir, manifest: m.data }));

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface LockImporter {
  /** Range recorded by the lockfile for each declared package. */
  ranges: Map<string, string>;
}

export interface Lockfile {
  path: string;
  dir: string;
  manager: PackageManager | 'poetry' | 'uv' | 'cargo';
  /** Installed package count. */
  size: number;
  /** Null when the format does not record what each manifest asked for. */
  importer(dir: string): LockImporter | null;
  /** Yarn keys entries by request, so a missing request is detectable without importers. */
  hasRequest: ((name: string, range: string) => boolean) | null;
  version(dir: string, name: string, range: string): string | null;
  versions: Map<string, Set<string>>;
  hubs: { name: string; version: string; dependents: number; line: number }[];
  installScripts: { name: string; line: number }[];
  lineFor(name: string): number;
}

const under = (dir: string, root: string): string | null => (root === '' ? dir : dir === root ? '' : dir.startsWith(`${root}/`) ? dir.slice(root.length + 1) : null);

function addVersion(versions: Map<string, Set<string>>, name: string, version: string): void {
  if (!versions.has(name)) versions.set(name, new Set());
  versions.get(name)!.add(version);
}

const topHubs = (counts: Map<string, number>, describe: (key: string) => { name: string; version: string; line: number }) =>
  [...counts].filter(([, count]) => count > 1).sort((a, b) => b[1] - a[1] || compare(a[0], b[0])).slice(0, 20).map(([key, dependents]) => ({ ...describe(key), dependents }));

function readNpmLock(path: string, text: string): Lockfile | null {
  const packages = objectAt(JSON.parse(text), 'packages');
  if (Object.keys(packages).length === 0) return null;
  const lines = new Map<string, number>();
  text.split('\n').forEach((line, i) => {
    const match = /^\s+"([^"]*)": \{$/.exec(line);
    if (match && !lines.has(match[1]!)) lines.set(match[1]!, i + 1);
  });
  const nameOf = (key: string) => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
  /** Node's lookup: the nearest enclosing node_modules wins. */
  const locate = (from: string, name: string): string | null => {
    for (let dir = from; ; ) {
      const key = `${dir ? `${dir}/` : ''}node_modules/${name}`;
      if (Object.hasOwn(packages, key)) return key;
      if (!dir) return null;
      dir = dir.includes('/') ? dirname(dir) : '';
    }
  };
  const versions = new Map<string, Set<string>>();
  const counts = new Map<string, number>();
  const installScripts: Lockfile['installScripts'] = [];
  let size = 0;
  for (const [key, value] of Object.entries(packages)) {
    const entry = objectAt(value);
    if (key.includes('node_modules/') && entry['link'] !== true) {
      size++;
      const version = stringAt(entry, 'version');
      if (version) addVersion(versions, nameOf(key), version);
      if (entry['hasInstallScript'] === true) installScripts.push({ name: nameOf(key), line: lines.get(key) ?? 1 });
    }
    for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const name of Object.keys(objectAt(entry, section))) {
        const target = locate(key, name);
        if (target) counts.set(target, (counts.get(target) ?? 0) + 1);
      }
    }
  }
  const root = dirname(path);
  return {
    path, dir: root, manager: 'npm', size, versions, installScripts, hasRequest: null,
    importer(dir) {
      const relative = under(dir, root);
      if (relative === null || !Object.hasOwn(packages, relative)) return null;
      const ranges = NPM_SECTIONS.flatMap(([section]) => Object.entries(objectAt(packages[relative], section)));
      return { ranges: new Map(ranges.map(([name, range]) => [name, String(range)])) };
    },
    version(dir, name) {
      const key = locate(under(dir, root) ?? '', name);
      return key ? stringAt(packages[key], 'version') : null;
    },
    hubs: topHubs(counts, (key) => ({ name: nameOf(key), version: stringAt(packages[key], 'version') ?? '', line: lines.get(key) ?? 1 })),
    lineFor: (name) => lines.get(`node_modules/${name}`) ?? 1,
  };
}

/**
 * Recent pnpm versions put the lock of pnpm itself in a YAML document before the project's.
 * Earlier documents become blank lines, so line numbers still match the file.
 */
function lastDocument(text: string): string {
  const start = [...text.matchAll(/^---[ \t]*\r?$/gm)].at(-1)?.index ?? 0;
  return text.slice(0, start).replace(/[^\n]+/g, '') + text.slice(start);
}

function readPnpmLock(path: string, content: string): Lockfile {
  const text = lastDocument(content);
  const data: unknown = parseYaml(text);
  const root = dirname(path);
  // Lockfiles without workspaces kept the importer at the top level before version 9.
  const importers = isObject(data) && isObject(data['importers']) ? data['importers'] : { '.': data };
  const split = (key: string): [string, string] => {
    const clean = key.replace(/^\//, '').replace(/\(.*$/, '');
    const at = clean.lastIndexOf('@');
    return at > 0 ? [clean.slice(0, at), clean.slice(at + 1)] : [clean, ''];
  };
  const versions = new Map<string, Set<string>>();
  const packages = objectAt(data, 'packages');
  for (const key of Object.keys(packages)) addVersion(versions, ...split(key));
  const snapshots = Object.keys(objectAt(data, 'snapshots')).length > 0 ? objectAt(data, 'snapshots') : packages;
  const counts = new Map<string, number>();
  for (const value of Object.values(snapshots)) {
    for (const [name, version] of Object.entries(objectAt(value, 'dependencies'))) {
      const key = `${name}@${String(version).replace(/\(.*$/, '')}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const lineFor = (name: string) => lineOf(text, new RegExp(`^\\s+'?/?${escapeRegExp(name)}['@:]`)) ?? 1;
  const entries = (dir: string) => {
    const relative = under(dir, root);
    const importer = relative === null ? undefined : importers[relative || '.'];
    return isObject(importer) ? ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((section) => Object.entries(objectAt(importer, section))) : null;
  };
  return {
    path, dir: root, manager: 'pnpm', size: Object.keys(packages).length, versions, hasRequest: null, lineFor,
    installScripts: Object.entries(packages).filter(([, value]) => objectAt(value)['requiresBuild'] === true).map(([key]) => ({ name: split(key)[0], line: lineFor(split(key)[0]) })),
    importer(dir) {
      const list = entries(dir);
      return list && { ranges: new Map(list.map(([name, value]) => [name, stringAt(value, 'specifier') ?? ''])) };
    },
    version(dir, name) {
      const value = entries(dir)?.find(([key]) => key === name)?.[1];
      const version = (typeof value === 'string' ? value : stringAt(value, 'version'))?.replace(/\(.*$/, '');
      return version && !version.startsWith('link:') ? version : null;
    },
    hubs: topHubs(counts, (key) => ({ name: split(key)[0], version: split(key)[1], line: lineFor(split(key)[0]) })),
  };
}

function readYarnLock(path: string, text: string): Lockfile {
  const requests = new Map<string, { version: string; line: number }>();
  const versions = new Map<string, Set<string>>();
  const lines = text.split('\n');
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!/^["\w@].*:$/.test(lines[i]!) || lines[i] === '__metadata:') continue;
    const version = /^\s+version:?\s+"?([^"\s]+)/.exec(lines[i + 1] ?? '')?.[1];
    if (!version) continue;
    size++;
    for (const request of lines[i]!.slice(0, -1).replace(/"/g, '').split(/,\s*/)) {
      const at = request.indexOf('@', 1);
      const name = request.slice(0, at);
      requests.set(`${name}@${request.slice(at + 1).replace(/^npm:/, '')}`, { version, line: i + 1 });
      addVersion(versions, name, version);
    }
  }
  const strip = (range: string) => range.replace(/^npm:/, '');
  return {
    path, dir: dirname(path), manager: 'yarn', size, versions, hubs: [], installScripts: [],
    importer: () => null,
    hasRequest: (name, range) => requests.has(`${name}@${strip(range)}`),
    version: (_dir, name, range) => requests.get(`${name}@${strip(range)}`)?.version ?? null,
    lineFor: (name) => [...requests].find(([key]) => key.startsWith(`${name}@`))?.[1].line ?? 1,
  };
}

function readTomlLock(path: string, text: string, manager: 'poetry' | 'uv' | 'cargo'): Lockfile {
  const list = parseToml(text)['package'];
  const versions = new Map<string, Set<string>>();
  const normalise = manager === 'cargo' ? (name: string) => name : normalisePython;
  for (const item of Array.isArray(list) ? list : []) {
    const name = stringAt(item, 'name');
    if (name) addVersion(versions, normalise(name), stringAt(item, 'version') ?? '');
  }
  return {
    path, dir: dirname(path), manager, size: Array.isArray(list) ? list.length : 0, versions, hubs: [], installScripts: [],
    importer: () => null,
    hasRequest: (name) => versions.has(normalise(name)),
    version: (_dir, name) => [...(versions.get(normalise(name)) ?? [])][0] ?? null,
    lineFor: (name) => lineOf(text, new RegExp(`^name = "${escapeRegExp(name)}"`, 'i')) ?? 1,
  };
}

const LOCK_READERS: Record<string, (path: string, text: string) => Lockfile | null> = {
  'package-lock.json': readNpmLock,
  'pnpm-lock.yaml': readPnpmLock,
  'yarn.lock': readYarnLock,
  'poetry.lock': (path, text) => readTomlLock(path, text, 'poetry'),
  'uv.lock': (path, text) => readTomlLock(path, text, 'uv'),
  'Cargo.lock': (path, text) => readTomlLock(path, text, 'cargo'),
};

export const NPM_LOCK_NAMES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];

export function readLockfiles(source: FileSource): { lockfiles: Lockfile[]; unparsable: { path: string }[] } {
  const lockfiles: Lockfile[] = [];
  const unparsable: { path: string }[] = [];
  for (const path of source.files) {
    const reader = LOCK_READERS[basename(path)];
    const text = reader && source.read(path)?.replace(/\r\n/g, '\n');
    if (!reader || text === undefined || text === null || layerOf(path) === 'test') continue;
    try {
      const lockfile = reader(path, text);
      if (lockfile) lockfiles.push(lockfile);
    } catch {
      unparsable.push({ path });
    }
  }
  return { lockfiles, unparsable };
}

const ECOSYSTEM_OF: Record<Lockfile['manager'], Ecosystem> = { npm: 'npm', pnpm: 'npm', yarn: 'npm', bun: 'npm', poetry: 'pypi', uv: 'pypi', cargo: 'cargo' };

/** Closest lockfile in the manifest's folder or above it. */
export function lockfileFor(manifest: Manifest, lockfiles: Lockfile[]): Lockfile | null {
  return lockfiles
    .filter((lock) => ECOSYSTEM_OF[lock.manager] === manifest.ecosystem && under(manifest.dir, lock.dir) !== null)
    .sort((a, b) => b.dir.length - a.dir.length || compare(a.path, b.path))[0] ?? null;
}
