import { execFileSync } from 'node:child_process';

/**
 * Repository configuration can name programs that Git runs on our behalf
 * (fsmonitor, hooks, signature checks, clean filters). The analysed repository is
 * untrusted, so those are switched off here and commands that would apply filters
 * to the working tree, such as `git status` and `git diff <rev>`, are not used.
 */
export const HARDENING = [
  '--no-pager',
  '--no-optional-locks',
  '-c', 'core.fsmonitor=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.quotePath=false',
  '-c', 'log.showSignature=false',
  '-c', 'protocol.allow=never',
];

const MAX_OUTPUT = 512 * 1024 * 1024;

export class GitError extends Error {}

export function git(cwd: string, args: string[], input?: string): Buffer {
  try {
    return execFileSync('git', [...HARDENING, ...args], {
      cwd,
      input: input ?? '',
      maxBuffer: MAX_OUTPUT,
      timeout: 60_000,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
    });
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr?.toString().trim();
    throw new GitError(stderr || (error as Error).message);
  }
}

export function isGitRepository(root: string): boolean {
  try {
    return git(root, ['rev-parse', '--is-inside-work-tree']).toString().trim() === 'true';
  } catch {
    return false;
  }
}

export function resolveCommit(root: string, revision: string): string {
  if (!revision || revision.startsWith('-') || /[\0\r\n]/.test(revision)) {
    throw new GitError(`Invalid revision: ${JSON.stringify(revision)}`);
  }
  return git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${revision}^{commit}`]).toString().trim();
}

export function headCommit(root: string): string | null {
  try {
    return resolveCommit(root, 'HEAD');
  } catch {
    return null;
  }
}

/** Commits per path over the most recent `limit` commits reachable from `commit`. */
export function churnByPath(root: string, commit: string, limit = 1000): Map<string, number> {
  const out = git(root, [
    'log', `--max-count=${limit}`, '--no-merges', '--name-only', '--relative', '--no-renames',
    '--no-ext-diff', '--no-textconv', '--format=', commit, '--', '.',
  ]).toString();
  const counts = new Map<string, number>();
  for (const line of out.split('\n')) if (line) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

/** Tree-to-tree comparison, so no working-tree filter runs. */
export function changedPaths(root: string, base: string, head = 'HEAD'): string[] {
  return git(root, [
    'diff', '--name-only', '-z', '--relative', '--no-ext-diff', '--no-textconv',
    resolveCommit(root, base), resolveCommit(root, head), '--', '.',
  ]).toString().split('\0').filter(Boolean);
}

export interface RevisionRef {
  name: string;
  kind: 'branch' | 'tag' | 'commit';
  commit: string;
  subject: string;
}

export function listRevisions(root: string, commits = 40): RevisionRef[] {
  const refs = git(root, [
    'for-each-ref', '--sort=-creatordate', '--count=100',
    '--format=%(refname)%00%(objectname)%00%(*objectname)%00%(subject)', 'refs/heads', 'refs/tags',
  ]).toString().split('\n').filter(Boolean).map((line): RevisionRef => {
    const [ref = '', object = '', peeled = '', subject = ''] = line.split('\0');
    const tag = ref.startsWith('refs/tags/');
    return { name: ref.replace(/^refs\/(heads|tags)\//, ''), kind: tag ? 'tag' : 'branch', commit: peeled || object, subject };
  });
  if (!headCommit(root)) return refs;
  const log = git(root, ['log', `--max-count=${commits}`, '--format=%H%x00%s', 'HEAD']).toString();
  for (const line of log.split('\n').filter(Boolean)) {
    const [commit = '', subject = ''] = line.split('\0');
    refs.push({ name: commit.slice(0, 10), kind: 'commit', commit, subject });
  }
  return refs;
}
