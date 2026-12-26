import { builtinModules } from 'node:module';
import ts from 'typescript';
import type { ParsedImport } from './schema.js';
import { basename, dirname, joinPath } from './text.js';

export type Resolution =
  | { kind: 'module'; path: string }
  | { kind: 'package'; name: string }
  | { kind: 'builtin' }
  | { kind: 'missing' }
  /** Bundler or runtime conventions we do not model; reported as nothing rather than guessed. */
  | { kind: 'unknown' };

/** Generated folders are normally ignored by Git, so a missing target there says nothing. */
const BUILD_OUTPUT = /(^|\/)(dist|build|out|generated|__generated__)\//;
const BUILTINS = new Set(builtinModules);
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
/** TypeScript sources are imported by their emitted name. */
const EMITTED: Record<string, string[]> = { '.js': ['.ts', '.tsx', '.d.ts'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };

export const packageName = (specifier: string): string =>
  specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

interface PathAliases {
  base: string;
  /** Null when only `baseUrl` is set. */
  paths: [string, string[]][];
  hasBaseUrl: boolean;
}

export interface Workspace {
  name: string;
  dir: string;
  manifest: Record<string, unknown>;
}

export class EcmascriptResolver {
  readonly #files: Set<string>;
  readonly #read: (path: string) => string | null;
  readonly #workspaces: Map<string, Workspace>;
  readonly #aliases = new Map<string, PathAliases | null>();

  constructor(files: Set<string>, read: (path: string) => string | null, workspaces: Workspace[]) {
    this.#files = files;
    this.#read = read;
    this.#workspaces = new Map(workspaces.map((workspace) => [workspace.name, workspace]));
  }

  resolve(from: string, { specifier }: ParsedImport): Resolution {
    const clean = specifier.replace(/[?#].*$/, '') || specifier;
    if (/^\.\.?(\/|$)/.test(clean)) {
      const target = joinPath(dirname(from), clean);
      const path = target === null ? null : this.#probe(target);
      if (path) return { kind: 'module', path };
      return target !== null && BUILD_OUTPUT.test(target) ? { kind: 'unknown' } : { kind: 'missing' };
    }
    if (clean.startsWith('node:') || BUILTINS.has(clean) || BUILTINS.has(packageName(clean))) return { kind: 'builtin' };
    const alias = this.#resolveAlias(from, clean);
    if (alias) return { kind: 'module', path: alias };
    if (/^[#/~]|^@\/|^[a-z][a-z0-9+.-]*:/i.test(clean)) return { kind: 'unknown' };

    const name = packageName(clean);
    const workspace = this.#workspaces.get(name);
    if (workspace) {
      const path = this.#workspaceEntry(workspace, clean.slice(name.length + 1));
      return path ? { kind: 'module', path } : { kind: 'package', name };
    }
    return { kind: 'package', name };
  }

  #probe(target: string): string | null {
    if (target && this.#files.has(target)) return target;
    const extension = /\.[cm]?jsx?$/.exec(target)?.[0];
    for (const swap of (extension && EMITTED[extension]) || []) {
      const candidate = target.slice(0, -extension!.length) + swap;
      if (this.#files.has(candidate)) return candidate;
    }
    for (const suffix of EXTENSIONS) if (this.#files.has(target + suffix)) return target + suffix;
    const index = target ? `${target}/index` : 'index';
    for (const suffix of EXTENSIONS) if (this.#files.has(index + suffix)) return index + suffix;
    return null;
  }

  #resolveAlias(from: string, specifier: string): string | null {
    const aliases = this.#aliasesFor(dirname(from));
    if (!aliases) return null;
    for (const [pattern, targets] of aliases.paths) {
      const star = pattern.indexOf('*');
      let captured = '';
      if (star < 0) {
        if (pattern !== specifier) continue;
      } else {
        const prefix = pattern.slice(0, star);
        const suffix = pattern.slice(star + 1);
        if (!specifier.startsWith(prefix) || !specifier.endsWith(suffix) || specifier.length < prefix.length + suffix.length) continue;
        captured = specifier.slice(prefix.length, specifier.length - suffix.length);
      }
      for (const target of targets) {
        const joined = joinPath(aliases.base, target.replace('*', () => captured));
        const path = joined === null ? null : this.#probe(joined);
        if (path) return path;
      }
    }
    if (!aliases.hasBaseUrl) return null;
    const joined = joinPath(aliases.base, specifier);
    return joined === null ? null : this.#probe(joined);
  }

  #aliasesFor(dir: string): PathAliases | null {
    const cached = this.#aliases.get(dir);
    if (cached !== undefined) return cached;
    let found: PathAliases | null = null;
    for (const name of ['tsconfig.json', 'jsconfig.json']) {
      const path = dir ? `${dir}/${name}` : name;
      if (this.#files.has(path)) found ??= this.#readAliases(path, new Set());
    }
    found ??= dir ? this.#aliasesFor(dirname(dir)) : null;
    this.#aliases.set(dir, found);
    return found;
  }

  #readAliases(path: string, seen: Set<string>): PathAliases | null {
    if (seen.has(path) || seen.size > 10) return null;
    seen.add(path);
    const text = this.#read(path);
    if (text === null) return null;
    const config = ts.parseConfigFileTextToJson(path, text).config as
      | { extends?: unknown; compilerOptions?: { baseUrl?: unknown; paths?: Record<string, unknown> } }
      | undefined;
    const options = config?.compilerOptions;
    const baseUrl = typeof options?.baseUrl === 'string' ? joinPath(dirname(path), options.baseUrl) : null;
    if (options?.paths || baseUrl !== null) {
      const paths = Object.entries(options?.paths ?? {})
        .map(([key, value]): [string, string[]] => [key, Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []])
        // Longest prefix first, as the compiler does.
        .sort((a, b) => b[0].split('*')[0]!.length - a[0].split('*')[0]!.length);
      return { base: baseUrl ?? dirname(path), paths, hasBaseUrl: baseUrl !== null };
    }
    const parents = [config?.extends].flat().filter((value): value is string => typeof value === 'string' && value.startsWith('.'));
    for (const parent of parents.reverse()) {
      const target = joinPath(dirname(path), parent);
      if (target === null) continue;
      const file = this.#files.has(target) ? target : `${target}.json`;
      const inherited = this.#files.has(file) ? this.#readAliases(file, seen) : null;
      if (inherited) return inherited;
    }
    return null;
  }

  /** Published entry points usually live in an ignored build folder, so fall back to the sources. */
  #workspaceEntry({ dir, manifest }: Workspace, subpath: string): string | null {
    const candidates: string[] = [];
    if (subpath) candidates.push(subpath, `src/${subpath}`);
    else {
      for (const field of ['source', 'module', 'main', 'types']) {
        const value = manifest[field];
        if (typeof value === 'string') candidates.push(value);
      }
      candidates.push('src/index', 'src/main', 'index');
    }
    for (const candidate of candidates) {
      const joined = joinPath(dir, candidate);
      const path = joined === null ? null : this.#probe(joined);
      if (path) return path;
    }
    return null;
  }
}

export class PythonResolver {
  readonly #files: Set<string>;
  readonly #roots: string[];

  constructor(files: Set<string>) {
    this.#files = files;
    const roots = new Set(['', 'src']);
    // A top-level package's parent folder is an import root.
    for (const file of files) {
      if (basename(file) !== '__init__.py') continue;
      const parent = dirname(dirname(file));
      const parentInit = parent ? `${parent}/__init__.py` : '__init__.py';
      if (!files.has(parentInit)) roots.add(parent);
    }
    this.#roots = [...roots].sort();
  }

  /** `from pkg import name` may refer to the package or to a submodule, so one import can yield several targets. */
  resolve(from: string, { specifier, level = 0, names }: ParsedImport): { resolution: Resolution; names: string[] }[] {
    const parts = specifier ? specifier.split('.') : [];
    if (level > 0) {
      let base: string | null = dirname(from);
      for (let i = 1; i < level && base !== null; i++) base = joinPath(base, '..');
      if (base === null) return [{ resolution: { kind: 'missing' }, names }];
      const found = this.#lookup([base], parts, names);
      return found.length > 0 ? found : [{ resolution: { kind: 'missing' }, names }];
    }
    const found = this.#lookup([dirname(from), ...this.#roots], parts, names);
    return found.length > 0 ? found : [{ resolution: { kind: 'package', name: parts[0] ?? '' }, names }];
  }

  #lookup(roots: string[], parts: string[], names: string[]): { resolution: Resolution; names: string[] }[] {
    for (const root of roots) {
      const base = joinPath(root, parts.join('/'))!;
      const own = [`${base}.py`, base ? `${base}/__init__.py` : '__init__.py'].find((path) => this.#files.has(path));
      const out: { resolution: Resolution; names: string[] }[] = [];
      const rest: string[] = [];
      for (const name of names) {
        const child = base ? `${base}/${name}` : name;
        const path = name === '*' ? undefined : [`${child}.py`, `${child}/__init__.py`].find((candidate) => this.#files.has(candidate));
        if (path) out.push({ resolution: { kind: 'module', path }, names: ['*'] });
        else rest.push(name);
      }
      if (own && rest.length > 0) out.unshift({ resolution: { kind: 'module', path: own }, names: rest });
      if (out.length > 0) return out;
    }
    return [];
  }
}
