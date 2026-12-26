import type { FingerprintDiff, ImpactResult, Report, RevisionRef } from '@repox/core';
import { isMessageRef, msg, type Locale, type MessageRef } from '@repox/i18n';
import { IS_DEMO, recorded } from './demo';

export class ApiError extends Error {
  readonly ref: MessageRef;
  constructor(ref: MessageRef) {
    super(ref.key);
    this.ref = ref;
  }
}

type Query = Record<string, string | number>;

async function request(path: string, query: Query, init?: RequestInit): Promise<Response> {
  const search = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]));
  let response: Response;
  try {
    response = IS_DEMO ? await recorded(path, search) : await fetch(`/api/v1/${path}?${search}`, init);
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ApiError(msg('error.offline'));
  }
  if (response.ok) return response;
  const body: unknown = await response.json().catch(() => null);
  const ref = (body as { error?: unknown } | null)?.error;
  throw new ApiError(isMessageRef(ref) ? ref : msg('error.internal'));
}

const get = async <T,>(path: string, query: Query, signal?: AbortSignal): Promise<T> => (await request(path, query, signal ? { signal } : {})).json() as Promise<T>;

export interface ProjectInfo {
  id: string;
  name: string;
  downloaded: boolean;
}

export interface Scope {
  /** Empty while no project is open. */
  project: string;
  redact: 'secrets' | 'paths';
}

export interface SourceExcerpt {
  path: string;
  start: number;
  lines: string[];
}

const params = (scope: Scope): Query => ({ project: scope.project, redact: scope.redact });

export const api = {
  projects: (signal?: AbortSignal) => get<ProjectInfo[]>('projects', {}, signal),
  add: async (address: string): Promise<ProjectInfo> => (await request('projects', { address }, { method: 'POST' })).json() as Promise<ProjectInfo>,
  remove: async (project: string): Promise<void> => void (await request('projects', { project }, { method: 'DELETE' })),
  report: (scope: Scope, signal?: AbortSignal) => get<Report>('report', params(scope), signal),
  impact: (scope: Scope, target: string, signal?: AbortSignal) => get<ImpactResult>('impact', { ...params(scope), target }, signal),
  source: (scope: Scope, path: string, line: number, signal?: AbortSignal) => get<SourceExcerpt>('source', { ...params(scope), path, line }, signal),
  revisions: (scope: Scope, signal?: AbortSignal) => get<RevisionRef[]>('revisions', params(scope), signal),
  diff: (scope: Scope, base: string, head: string, signal?: AbortSignal) => get<FingerprintDiff>('diff', { ...params(scope), base, head }, signal),
  async download(scope: Scope, format: 'json' | 'markdown' | 'html', lang: Locale): Promise<void> {
    const response = await request('export', { ...params(scope), format, lang });
    const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'repox-report';
    const url = URL.createObjectURL(await response.blob());
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    URL.revokeObjectURL(url);
  },
};

/** Calls back when the server has a new report. Reconnects until the returned function is called. */
export function subscribe(onReport: (project: string) => void, onState: (live: boolean) => void): () => void {
  if (IS_DEMO) return () => undefined;
  let closed = false;
  let retry: number | undefined;
  let socket: WebSocket;
  const connect = () => {
    socket = new WebSocket(`ws://${location.host}/api/v1/events`);
    socket.onopen = () => onState(true);
    socket.onmessage = (event) => {
      const data = JSON.parse(String(event.data)) as { type: string; project: string };
      if (data.type === 'report') onReport(data.project);
    };
    socket.onclose = () => {
      if (closed) return;
      onState(false);
      retry = window.setTimeout(connect, 3000);
    };
  };
  connect();
  return () => {
    closed = true;
    window.clearTimeout(retry);
    socket.close();
  };
}
