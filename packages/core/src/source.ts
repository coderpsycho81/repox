import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { churnByPath, git, headCommit, isGitRepository, resolveCommit } from './git.js';
import type { SkipReason, SourceInfo } from './schema.js';
import { basename, compare } from './text.js';

export interface Limits {
  maxFiles: number;
  maxFileBytes: number;
}

export const DEFAULT_LIMITS: Limits = { maxFiles: 50_000, maxFileBytes: 1024 * 1024 };

/** Lockfiles are data, not code to parse, and routinely exceed the source limit. */
const LOCKFILE_BYTES = 32 * 1024 * 1024;
const LOCKFILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'poetry.lock', 'uv.lock', 'Cargo.lock']);
const byteLimit = (path: string, limits: Limits): number => (LOCKFILES.has(basename(path)) ? LOCKFILE_BYTES : limits.maxFileBytes);

/** Read-only view of a project: a working tree or a commit, never a checkout. */
export interface FileSource {
  info: SourceInfo;
  files: string[];
  skipped: { path: string; reason: SkipReason }[];
  /** Null when the file is missing, too large, binary or outside the root. */
  read(path: string): string | null;
  churn(): Map<string, number> | null;
}

const IGNORED_FOLDERS = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', 'dist', 'build', 'out', 'target', 'coverage',
  '.next', '.nuxt', '.turbo', '.cache', '.venv', 'venv', '__pycache__', '.tox', '.mypy_cache', 'vendor',
]);

export class PathEscapeError extends Error {
  constructor(path: string) {
    super(`Path is outside the project: ${JSON.stringify(path)}`);
  }
}

/** Resolves a repository path and proves, after following links, that it stays inside the root. */
export function resolveInside(root: string, path: string): string {
  if (!path || path.includes('\0') || path.includes('\\') || isAbsolute(path) || /^[a-z]:/i.test(path)) {
    throw new PathEscapeError(path);
  }
  const base = realpathSync.native(root);
  const real = realpathSync.native(resolve(base, path));
  const rel = relative(base, real);
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new PathEscapeError(path);
  return real;
}

const looksBinary = (buffer: Buffer): boolean => buffer.subarray(0, 8000).includes(0);

function walk(root: string, limit: number): string[] {
  const files: string[] = [];
  const queue = [''];
  while (queue.length > 0 && files.length <= limit) {
    const dir = queue.shift()!;
    let entries;
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries.sort((a, b) => compare(a.name, b.name))) {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!IGNORED_FOLDERS.has(entry.name)) queue.push(path);
      } else if (entry.isFile() || entry.isSymbolicLink()) files.push(path);
    }
  }
  return files;
}

export function openWorktree(root: string, limits: Limits = DEFAULT_LIMITS): FileSource {
  const isRepo = isGitRepository(root);
  const commit = isRepo ? headCommit(root) : null;
  const listed = isRepo
    ? [...new Set(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).toString().split('\0').filter(Boolean))]
    : walk(root, limits.maxFiles);
  listed.sort(compare);

  const skipped: FileSource['skipped'] = [];
  const files: string[] = [];
  for (const path of listed) {
    if (files.length >= limits.maxFiles) {
      skipped.push({ path, reason: 'limit' });
      break;
    }
    try {
      const stat = lstatSync(join(root, path));
      if (stat.isSymbolicLink()) skipped.push({ path, reason: 'symlink' });
      else if (stat.isFile()) files.push(path);
    } catch {
      // Deleted from disk but still in the index: not part of the working tree.
    }
  }

  const known = new Set(files);
  const cache = new Map<string, string | null>();
  const load = (path: string): string | null => {
    let fd: number | undefined;
    try {
      fd = openSync(resolveInside(root, path), constants.O_RDONLY);
      if (fstatSync(fd).size > byteLimit(path, limits)) {
        skipped.push({ path, reason: 'too-large' });
        return null;
      }
      const buffer = readFileSync(fd);
      if (looksBinary(buffer)) {
        skipped.push({ path, reason: 'binary' });
        return null;
      }
      return buffer.toString('utf8');
    } catch {
      skipped.push({ path, reason: 'unreadable' });
      return null;
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  };
  return {
    info: { kind: 'worktree', revision: null, commit, hasHistory: commit !== null },
    files,
    skipped,
    read(path) {
      if (!known.has(path)) return null;
      if (!cache.has(path)) cache.set(path, load(path));
      return cache.get(path)!;
    },
    churn: () => (commit ? churnByPath(root, commit) : null),
  };
}

/** Reads a commit straight from the object database; the working tree is left alone. */
export function openRevision(root: string, revision: string, limits: Limits = DEFAULT_LIMITS): FileSource {
  const commit = resolveCommit(root, revision);
  const skipped: FileSource['skipped'] = [];
  const objects = new Map<string, { id: string; size: number }>();
  for (const row of git(root, ['ls-tree', '-r', '-z', '-l', commit]).toString().split('\0')) {
    const match = /^(\d+) (\w+) ([0-9a-f]+) +(\d+|-)\t([\s\S]+)$/.exec(row);
    if (!match || match[2] !== 'blob') continue;
    const path = match[5]!;
    if (match[1] === '120000') skipped.push({ path, reason: 'symlink' });
    else if (objects.size >= limits.maxFiles) {
      skipped.push({ path, reason: 'limit' });
      break;
    } else objects.set(path, { id: match[3]!, size: Number(match[4]) });
  }

  const cache = new Map<string, string | null>();
  /** One `cat-file` process for a batch of blobs instead of one per file. */
  const preload = (paths: string[]): void => {
    const wanted = paths.filter((path) => {
      if (cache.has(path)) return false;
      if (objects.get(path)!.size <= byteLimit(path, limits)) return true;
      skipped.push({ path, reason: 'too-large' });
      cache.set(path, null);
      return false;
    });
    for (let start = 0; start < wanted.length; ) {
      let bytes = 0;
      let end = start;
      while (end < wanted.length && bytes < 64 * 1024 * 1024) bytes += objects.get(wanted[end++]!)!.size;
      const batch = wanted.slice(start, end);
      const out = git(root, ['cat-file', '--batch'], batch.map((path) => `${objects.get(path)!.id}\n`).join(''));
      let offset = 0;
      for (const path of batch) {
        const headerEnd = out.indexOf(10, offset);
        const size = Number(out.subarray(offset, headerEnd).toString().split(' ')[2]);
        const body = out.subarray(headerEnd + 1, headerEnd + 1 + size);
        offset = headerEnd + size + 2;
        const binary = looksBinary(body);
        if (binary) skipped.push({ path, reason: 'binary' });
        cache.set(path, binary ? null : body.toString('utf8'));
      }
      start = end;
    }
  };

  const files = [...objects.keys()].sort(compare);
  let warmed = false;
  return {
    info: { kind: 'revision', revision, commit, hasHistory: true },
    files,
    skipped,
    read(path) {
      if (!objects.has(path)) return null;
      if (!warmed) {
        warmed = true;
        preload(files.filter((file) => /\.([cm]?[jt]sx?|py|json|toml|ya?ml|txt|mod|lock)$/.test(file)));
      }
      if (!cache.has(path)) preload([path]);
      return cache.get(path) ?? null;
    },
    churn: () => churnByPath(root, commit),
  };
}
