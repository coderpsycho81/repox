import { existsSync } from 'node:fs';
import { request } from 'node:http';
import { dirname } from 'node:path';
import { parseGitHubUrl } from '@repox/core';
import { serve, type RunningServer } from '@repox/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, write } from './helpers.js';

let root: string;
let server: RunningServer;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'repox-server-'));
  write(root, { 'repo/a.ts': "import { b } from './b';\n", 'repo/b.ts': 'export const b = 1;\n', 'repo/.env': 'PASSWORD=topsecret99\n', 'web/index.html': '<title>ok</title>', 'private.txt': 'private' });
  git(join(root, 'repo'), 'init', '-q', '-b', 'main');
  git(join(root, 'repo'), 'add', 'a.ts', 'b.ts');
  git(join(root, 'repo'), 'commit', '-qm', 'First');
  server = await serve({ roots: [join(root, 'repo')], webRoot: join(root, 'web') });
});
afterAll(async () => {
  await server.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** Raw request: fetch would normalise the path and refuse to set Host. */
const call = (path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<{ status: number; body: string }> =>
  new Promise((resolve, reject) => {
    const { hostname, port } = new URL(server.origin);
    request({ hostname, port, path, method, headers }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk)).on('end', () => resolve({ status: response.statusCode!, body }));
    }).on('error', reject).end();
  });
const api = (path: string, headers = {}, method = 'GET') => call(`/api/v1/${path}`, headers, method);

describe('access control', () => {
  it('listens on loopback only', () => expect(new URL(server.origin).hostname).toBe('127.0.0.1'));

  it('answers without a key', async () => expect((await api('report')).status).toBe(200));

  it('rejects foreign hosts and origins', async () => {
    expect((await api('report', { host: 'evil.example' })).status).toBe(403);
    expect((await api('report', { origin: 'https://evil.example' })).status).toBe(403);
    // A script or image tag on another site sends no Origin.
    expect((await api('report', { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await call('/', { 'sec-fetch-site': 'cross-site' })).status).toBe(200);
    expect((await api('analyze', { origin: 'null' }, 'POST')).status).toBe(403);
  });

  it('serves only the web folder', async () => {
    expect((await call('/')).body).toContain('ok');
    for (const path of ['/../private.txt', '/..%2fprivate.txt', '/%2e%2e/private.txt', '/..%5cprivate.txt', '/%00', '/%']) {
      const response = await call(path);
      expect(response.body).not.toContain('private');
    }
  });

  it('has no route on inherited object keys', async () => expect((await api('toString')).status).toBe(404));
});

describe('endpoints', () => {
  it('shows listed files and never credential files', async () => {
    expect(JSON.parse((await api('source?path=a.ts&line=1')).body).lines[0]).toContain("from './b'");
    for (const path of ['.env', '../private.txt', '.git/config', 'missing.ts']) {
      const response = await api(`source?path=${encodeURIComponent(path)}`);
      expect(response.status).toBe(404);
      expect(response.body).not.toContain('topsecret99');
    }
    expect((await api('source?path=a.ts&redact=paths')).status).toBe(403);
  });

  it('answers impact, diff and export', async () => {
    expect(JSON.parse((await api('impact?target=b.ts%23b')).body).affected[0].path).toBe('a.ts');
    expect(JSON.parse((await api('impact?target=nope.ts')).body).error.key).toBe('error.unknownFile');
    expect(JSON.parse((await api('diff?base=HEAD&head=worktree')).body).drift).toBe(0);
    expect((await api('diff?base=--help&head=worktree')).status).toBe(400);
    expect((await api('export?format=html&lang=tr')).body).toContain('lang="tr"');
    expect((await api('export?format=exe')).status).toBe(400);
  });

  it('redacts names on every data endpoint', async () => {
    for (const path of ['report?redact=paths', 'revisions?redact=paths', 'diff?base=HEAD&head=worktree&redact=paths', 'export?format=json&redact=paths']) {
      expect((await api(path)).body).not.toMatch(/"a\.ts"|"b\.ts"|First/);
    }
  });
});

describe('events', () => {
  const connect = (headers = {}) => new WebSocket(`${server.origin.replace('http', 'ws')}/api/v1/events`, { headers });
  const outcome = (socket: WebSocket) => new Promise<string>((resolve) => socket.on('open', () => resolve('open')).on('error', () => resolve('refused')));

  it('refuses other origins', async () => {
    expect(await outcome(connect({ origin: 'https://evil.example' }))).toBe('refused');
  });

  it('announces a new analysis after a change, without paths', async () => {
    const socket = connect();
    expect(await outcome(socket)).toBe('open');
    const message = new Promise<string>((resolve) => socket.on('message', (data) => resolve(String(data))));
    write(root, { 'repo/c.ts': "import './b';\n" });
    expect(JSON.parse(await message)).toEqual({ type: 'report', project: '0' });
    expect(JSON.parse((await api('report')).body).files).toContain('c.ts');
    socket.close();
  });
});

describe('GitHub projects', () => {
  it('accepts GitHub addresses only', () => {
    for (const address of ['https://github.com/a/b', 'github.com/a/b.git', ' https://github.com/a/b/tree/main/src?x=1 ']) expect(parseGitHubUrl(address)?.url).toBe('https://github.com/a/b.git');
    for (const address of ['', 'https://github.com/a', 'https://github.com.evil.example/a/b', 'https://x@evil.example/github.com/a/b', 'http://github.com/a/b', 'file:///etc', 'ext::sh -c x', '--upload-pack=x', 'https://github.com/-a/b', 'https://github.com/a/..', 'C:/repo']) expect(parseGitHubUrl(address), address).toBeNull();
  });

  it('serves a download without checking it out and deletes it on close', async () => {
    let folder = '';
    let calls = 0;
    const local = await serve({
      roots: [], webRoot: join(root, 'web'),
      clone: async (_repository, target) => {
        calls++;
        folder = target;
        git(root, 'clone', '-q', '--no-checkout', join(root, 'repo'), target);
      },
    });
    const post = (address: string, headers = {}) => fetch(`${local.origin}/api/v1/projects?address=${encodeURIComponent(address)}`, { method: 'POST', headers });
    try {
      expect((await post('https://evil.example/a/b')).status).toBe(400);
      expect((await post('https://github.com/a/b', { origin: 'https://evil.example' })).status).toBe(403);
      expect(calls).toBe(0);
      expect(await (await post('https://github.com/Owner/Demo')).json()).toEqual({ id: '0', name: 'Demo', downloaded: true });
      expect((await post('github.com/owner/demo.git')).status).toBe(200);
      expect(calls).toBe(1);
      expect(existsSync(join(folder, 'a.ts'))).toBe(false);
      const report = await (await fetch(`${local.origin}/api/v1/report?project=0`)).json();
      expect(report.files).toEqual(['a.ts', 'b.ts']);
      expect(report.project.name).toBe('Demo');
    } finally {
      await local.close();
    }
    expect(existsSync(dirname(folder))).toBe(false);
  });

  it('reports a failed download and leaves nothing behind', async () => {
    let folder = '';
    const local = await serve({ roots: [], webRoot: join(root, 'web'), clone: async (_repository, target) => { folder = target; git(root, 'init', '-q', target); } });
    // An empty repository has no commit to read.
    const response = await fetch(`${local.origin}/api/v1/projects?address=github.com/a/b`, { method: 'POST' });
    expect([response.status, (await response.json()).error.key]).toEqual([502, 'error.download']);
    expect(existsSync(dirname(folder))).toBe(false);
    await local.close();
  });
});

describe('removing projects', () => {
  it('forgets a folder without touching it', async () => {
    const local = await serve({ roots: [join(root, 'repo')], webRoot: join(root, 'web') });
    const remove = (query: string, headers = {}) => fetch(`${local.origin}/api/v1/projects${query}`, { method: 'DELETE', headers });
    expect((await remove('')).status).toBe(400);
    expect((await remove('?project=7')).status).toBe(404);
    expect((await remove('?project=0', { origin: 'https://evil.example' })).status).toBe(403);
    expect(await (await remove('?project=0')).json()).toEqual([]);
    expect((await fetch(`${local.origin}/api/v1/report?project=0`)).status).toBe(404);
    expect(existsSync(join(root, 'repo/a.ts'))).toBe(true);
    await local.close();
  });

  it('deletes a download and can fetch it again under a new id', async () => {
    const targets: string[] = [];
    const local = await serve({ roots: [], webRoot: join(root, 'web'), clone: async (_repository, target) => { targets.push(target); git(root, 'clone', '-q', '--no-checkout', join(root, 'repo'), target); } });
    const first = await local.add('github.com/a/b');
    await fetch(`${local.origin}/api/v1/projects?project=${first.id}`, { method: 'DELETE' });
    expect(existsSync(dirname(targets[0]!))).toBe(false);
    expect((await local.add('github.com/a/b')).id).not.toBe(first.id);
    expect(targets).toHaveLength(2);
    await local.close();
  });
});
