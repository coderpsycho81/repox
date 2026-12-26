import { execFile } from 'node:child_process';
import { GitError, HARDENING } from './git.js';

export interface GitHubRepository {
  owner: string;
  name: string;
  url: string;
}

/** Accepts what people copy from the address bar or the Code button. Other hosts are refused. */
export function parseGitHubUrl(input: string): GitHubRepository | null {
  const match = /^(?:https:\/\/)?(?:www\.)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]{1,100})(?:[/?#].*)?$/i.exec(input.trim());
  if (!match) return null;
  const owner = match[1]!;
  const name = match[2]!.replace(/\.git$/i, '');
  return /^\.*$/.test(name) ? null : { owner, name, url: `https://github.com/${owner}/${name}.git` };
}

/**
 * Downloads history without writing the project's files: nothing is checked out, so no
 * filter, hook or submodule can run. Saved credentials are not used, so only public
 * repositories work.
 */
export function cloneRepository({ url }: GitHubRepository, target: string, signal: AbortSignal): Promise<void> {
  return new Promise((done, fail) => {
    const args = [
      ...HARDENING, '-c', 'protocol.https.allow=always', '-c', 'credential.helper=',
      'clone', '--quiet', '--no-checkout', '--single-branch', '--no-recurse-submodules', '--template=', '--', url, target,
    ];
    execFile('git', args, { signal, timeout: 10 * 60_000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '' } }, (error, _out, stderr) => {
      if (error) fail(new GitError(stderr.trim() || error.message));
      else done();
    });
  });
}
