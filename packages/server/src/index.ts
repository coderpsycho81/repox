import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { cloneRepository, GitError, parseGitHubUrl, PathEscapeError, resolveInside, type RedactionMode } from '@repox/core';
import { watchProject, type BoundaryRule } from '@repox/doctor';
import { analyseImpact, ImpactTargetError, parseTarget } from '@repox/graph';
import { isLocale, msg, type Locale, type MessageRef } from '@repox/i18n';
import { EXPORT_FORMATS, exportReport, type ExportFormat } from '@repox/report';
import { WebSocketServer } from 'ws';
import { Project } from './project.js';

export interface ServeOptions {
  roots: string[];
  /** 0 picks a free port. */
  port?: number;
  /** Built web assets. */
  webRoot: string;
  rules?: BoundaryRule[];
  watch?: boolean;
  /** Replaced in tests, which must not use the network. */
  clone?: typeof cloneRepository;
  onError?: (error: Error) => void;
}

export interface ProjectInfo {
  id: string;
  name: string;
  /** A temporary copy made by the server, as opposed to a folder of the user. */
  downloaded: boolean;
}

export interface RunningServer {
  origin: string;
  /** Downloads a public GitHub repository and serves it until the server closes. */
  add(address: string): Promise<ProjectInfo>;
  close(): Promise<void>;
}

const HOST = '127.0.0.1';
const CONTENT_TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store',
};

export class HttpError extends Error {
  readonly status: number;
  readonly ref: MessageRef;
  constructor(status: number, ref: MessageRef) {
    super(ref.key);
    this.status = status;
    this.ref = ref;
  }
}

function removeFolder(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // It is in the system's temporary folder, which is cleaned up eventually.
  }
}

export async function serve(options: ServeOptions): Promise<RunningServer> {
  const projects = options.roots.map((root, index) => new Project(String(index), resolve(root), options.rules ?? []));
  let hosts = new Set<string>();
  const downloads = new Map<string, Project>();
  /** Temporary folders this server created. Only these are ever deleted. */
  const folders = new Map<Project, string>();
  const stops = new Map<Project, () => void>();
  // Never reused, so a page still showing a removed project cannot reach another one.
  let nextId = projects.length;
  const closing = new AbortController();
  let downloading = false;

  const info = (project: Project): ProjectInfo => ({ id: project.id, name: project.name, downloaded: folders.has(project) });

  const add = async (address: string): Promise<ProjectInfo> => {
    const repository = parseGitHubUrl(address);
    if (!repository) throw new HttpError(400, msg('error.repositoryAddress'));
    const key = repository.url.toLowerCase();
    let project = downloads.get(key);
    if (!project) {
      if (downloading) throw new HttpError(409, msg('error.downloadBusy'));
      downloading = true;
      const folder = mkdtempSync(join(tmpdir(), 'repox-'));
      try {
        const root = join(folder, repository.name);
        await (options.clone ?? cloneRepository)(repository, root, closing.signal);
        project = new Project(String(nextId++), root, options.rules ?? [], 'HEAD');
        project.refresh();
        projects.push(project);
        downloads.set(key, project);
        folders.set(project, folder);
      } catch (error) {
        removeFolder(folder);
        throw error instanceof GitError ? new HttpError(502, msg('error.download')) : error;
      } finally {
        downloading = false;
      }
    }
    return info(project);
  };

  const remove = (project: Project): ProjectInfo[] => {
    projects.splice(projects.indexOf(project), 1);
    stops.get(project)?.();
    stops.delete(project);
    for (const [key, item] of downloads) if (item === project) downloads.delete(key);
    const folder = folders.get(project);
    folders.delete(project);
    if (folder) removeFolder(folder);
    return projects.map(info);
  };

  /**
   * The server has no login, so these checks are what keeps other websites out.
   * Host stops DNS rebinding. Origin and Sec-Fetch-Site stop pages open in the same browser;
   * the latter also covers plain GET requests, which carry no Origin.
   */
  const trustedHost = ({ headers }: IncomingMessage): boolean => headers.host !== undefined && hosts.has(headers.host);
  const trustedCaller = (request: IncomingMessage): boolean => {
    const { host, origin } = request.headers;
    const site = request.headers['sec-fetch-site'];
    return trustedHost(request) && (origin === undefined || origin === `http://${host}`) && (site === undefined || site === 'same-origin' || site === 'none');
  };

  const projectOf = (query: URLSearchParams): Project => {
    const project = projects.find((item) => item.id === (query.get('project') ?? '0'));
    if (!project) throw new HttpError(404, msg('error.project'));
    return project;
  };
  const redactionOf = (query: URLSearchParams): RedactionMode => (query.get('redact') === 'paths' ? 'paths' : 'secrets');
  const required = (query: URLSearchParams, name: string): string => {
    const value = query.get(name);
    if (!value || value.length > 2000) throw new HttpError(400, msg('error.parameter', { name }));
    return value;
  };

  const routes: Record<string, (query: URLSearchParams, response: ServerResponse) => unknown> = {
    'GET /api/v1/projects': () => projects.map(info),
    'POST /api/v1/projects': (query) => add(required(query, 'address')),
    'DELETE /api/v1/projects': (query) => {
      required(query, 'project');
      return remove(projectOf(query));
    },
    'GET /api/v1/report': (query) => projectOf(query).report(redactionOf(query)),
    'POST /api/v1/analyze': (query) => {
      const project = projectOf(query);
      project.refresh();
      return project.report(redactionOf(query));
    },
    'GET /api/v1/impact': (query) => {
      const report = projectOf(query).report(redactionOf(query));
      return analyseImpact(report, [parseTarget(report, required(query, 'target'))]);
    },
    'GET /api/v1/source': (query) => {
      if (redactionOf(query) === 'paths') throw new HttpError(403, msg('error.sourceRedacted'));
      const line = Number(query.get('line') ?? '1');
      const excerpt = projectOf(query).excerpt(required(query, 'path'), Number.isSafeInteger(line) && line > 0 ? line : 1);
      if (!excerpt) throw new HttpError(404, msg('error.sourceUnavailable'));
      return excerpt;
    },
    'GET /api/v1/revisions': (query) => (redactionOf(query) === 'paths' ? [] : projectOf(query).revisions()),
    'GET /api/v1/diff': (query) => projectOf(query).diff(required(query, 'base'), required(query, 'head'), redactionOf(query)),
    'GET /api/v1/export': (query, response) => {
      const format = required(query, 'format');
      const locale: Locale = isLocale(query.get('lang')) ? (query.get('lang') as Locale) : 'en';
      if (!EXPORT_FORMATS.includes(format as ExportFormat)) throw new HttpError(400, msg('error.parameter', { name: 'format' }));
      const file = exportReport(projectOf(query).report(redactionOf(query)), format as ExportFormat, locale);
      response.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': file.contentType, 'Content-Disposition': `attachment; filename="repox-report.${locale}.${file.extension}"` }).end(file.body);
      return undefined;
    },
  };

  const sendJson = (response: ServerResponse, status: number, body: unknown) =>
    response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));

  const sendAsset = (path: string, response: ServerResponse) => {
    try {
      const file = resolveInside(options.webRoot, path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)));
      const body = readFileSync(file);
      response.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      sendJson(response, 404, { error: msg('error.notFound') });
    }
  };

  const describe = (error: unknown): HttpError => {
    if (error instanceof HttpError) return error;
    if (error instanceof ImpactTargetError) return new HttpError(404, error.reason === 'file' ? msg('error.unknownFile', { file: error.target }) : msg('error.unknownSymbol', { symbol: error.target }));
    if (error instanceof PathEscapeError) return new HttpError(400, msg('error.sourceUnavailable'));
    if (error instanceof GitError) return new HttpError(400, msg('error.revision'));
    options.onError?.(error as Error);
    return new HttpError(500, msg('error.internal'));
  };

  const server = createServer(async (request, response) => {
    if (!trustedHost(request)) return void sendJson(response, 403, { error: msg('error.origin') });
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
    if (!url.pathname.startsWith('/api/')) {
      if (request.method !== 'GET') return void sendJson(response, 405, { error: msg('error.notFound') });
      return sendAsset(url.pathname, response);
    }
    if (!trustedCaller(request)) return void sendJson(response, 403, { error: msg('error.origin') });
    const key = `${request.method} ${url.pathname}`;
    const route = Object.hasOwn(routes, key) ? routes[key] : undefined;
    if (!route) return void sendJson(response, 404, { error: msg('error.notFound') });
    try {
      const body = await route(url.searchParams, response);
      if (body !== undefined) sendJson(response, 200, body);
    } catch (error) {
      const { status, ref } = describe(error);
      sendJson(response, status, { error: ref });
    }
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  server.on('upgrade', (request, socket, head) => {
    const allowed = trustedCaller(request) && request.url === '/api/v1/events';
    if (!allowed) return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    sockets.handleUpgrade(request, socket, head, (client) => client.on('error', () => client.terminate()));
  });
  const broadcast = (event: unknown) => {
    for (const client of sockets.clients) client.send(JSON.stringify(event));
  };

  for (const project of options.watch === false ? [] : projects) {
    stops.set(project, watchProject(project.root, () => {
      try {
        project.refresh();
        // Paths are left out: a client may be in redaction mode.
        broadcast({ type: 'report', project: project.id });
      } catch (error) {
        options.onError?.(error as Error);
      }
    }, (error) => options.onError?.(error)));
  }

  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? 0, HOST, done);
  }).catch((error: unknown) => {
    for (const stop of stops.values()) stop();
    throw error;
  });
  const { port } = server.address() as AddressInfo;
  hosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);
  const origin = `http://${HOST}:${port}`;
  return {
    origin,
    add,
    close: () => new Promise((done) => {
      closing.abort();
      for (const folder of folders.values()) removeFolder(folder);
      for (const stop of stops.values()) stop();
      for (const client of sockets.clients) client.terminate();
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
}
