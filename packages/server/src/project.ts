import { basename } from 'node:path';
import { isSensitiveFile, listRevisions, maskSecrets, redactReport, resolveCommit, type FingerprintDiff, type RedactionMode, type Report, type RevisionRef } from '@repox/core';
import { analyzeProject, diffFingerprints, type Analysis, type BoundaryRule, type ParseCache } from '@repox/doctor';

const CACHED_REVISIONS = 6;
export const WORKTREE = 'worktree';

export interface SourceExcerpt {
  path: string;
  start: number;
  lines: string[];
}

/** One served repository: its current analysis plus a few commits kept for comparison. */
export class Project {
  readonly id: string;
  readonly root: string;
  readonly name: string;
  /** Set for downloads, which have history but no working tree. */
  readonly #revision: string | null;
  readonly #rules: BoundaryRule[];
  readonly #cache: ParseCache = new Map();
  readonly #revisions = new Map<string, Report>();
  #analysis: Analysis | null = null;
  #redacted: Report | null = null;

  constructor(id: string, root: string, rules: BoundaryRule[], revision: string | null = null) {
    this.id = id;
    this.root = root;
    this.name = basename(root);
    this.#rules = rules;
    this.#revision = revision;
  }

  refresh(): void {
    this.#analysis = analyzeProject({ root: this.root, rules: this.#rules, cache: this.#cache, ...(this.#revision && { revision: this.#revision }) });
    this.#redacted = null;
  }

  #current(): Analysis {
    if (!this.#analysis) this.refresh();
    return this.#analysis!;
  }

  report(mode: RedactionMode): Report {
    const { report, internalPackages } = this.#current();
    if (mode === 'secrets') return report;
    this.#redacted ??= redactReport(report, 'paths', internalPackages);
    return this.#redacted;
  }

  /** Only files listed in the report can be read, and never ones that usually hold credentials. */
  excerpt(path: string, line: number, context = 5): SourceExcerpt | null {
    const { report, source } = this.#current();
    if (isSensitiveFile(path) || !report.files.includes(path)) return null;
    const text = source.read(path);
    if (text === null) return null;
    const lines = maskSecrets(text.replace(/\r\n?/g, '\n')).split('\n');
    const start = Math.max(1, Math.min(line, lines.length) - context);
    return { path, start, lines: lines.slice(start - 1, start + context * 2).map((row) => row.slice(0, 400)) };
  }

  revisions(): RevisionRef[] {
    return this.report('secrets').project.source.hasHistory ? listRevisions(this.root) : [];
  }

  #at(revision: string): Report {
    if (revision === WORKTREE) return this.report('secrets');
    const commit = resolveCommit(this.root, revision);
    let report = this.#revisions.get(commit);
    if (!report) report = analyzeProject({ root: this.root, revision: commit, rules: this.#rules }).report;
    this.#revisions.delete(commit);
    this.#revisions.set(commit, report);
    if (this.#revisions.size > CACHED_REVISIONS) this.#revisions.delete(this.#revisions.keys().next().value!);
    return report;
  }

  diff(base: string, head: string, mode: RedactionMode): FingerprintDiff {
    const diff = diffFingerprints(this.#at(base), this.#at(head), { base, head });
    if (mode === 'secrets') return diff;
    // Aliases are numbered per report, so names from two revisions cannot be matched. Only figures are returned.
    return {
      ...diff,
      base: { ...diff.base, label: 'base', structure: '' },
      head: { ...diff.head, label: 'head', structure: '' },
      modules: { added: [], removed: [], moved: [], changed: [] },
      edges: { added: [], removed: [] },
      dependencies: { added: [], removed: [], changed: [] },
    };
  }
}
