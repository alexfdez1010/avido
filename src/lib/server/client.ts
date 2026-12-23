import { useServer } from '@/store/server';

import { codeForStatus, ServerError } from './error';
import { getToken } from './token';
import type { ServerErrorCode } from './types';

const REQUEST_TIMEOUT_MS = 30_000;
const CODES: ServerErrorCode[] = [
  'unauthorized', 'not_configured', 'not_found', 'method_not_allowed', 'invalid', 'conflict', 'too_large', 'upstream',
];
export { ServerError };

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** Returns the server origin plus an optional path prefix, without a trailing slash. */
export function normalizeServerUrl(input: string): string {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) throw new ServerError('invalid_url');
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(raw);
  const match = /^(https?):\/\/([^/?#@]+)(\/[^?#]*)?$/i.exec(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `${local ? 'http' : 'https'}://${raw}`);
  if (!match) throw new ServerError('invalid_url');
  const scheme = match[1].toLowerCase();
  const host = match[2].toLowerCase();
  const name = host.replace(/:\d+$/, '');
  if (!LOCAL_HOST.test(name) && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new ServerError('invalid_url');
  if (scheme === 'http' && !LOCAL_HOST.test(name)) throw new ServerError('insecure_url');
  return `${scheme}://${host}${(match[3] ?? '').replace(/\/+$/, '')}`;
}

async function request(url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  init.signal?.addEventListener('abort', abort);
  const timer = timeoutMs > 0 ? setTimeout(abort, timeoutMs) : undefined;
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new ServerError('offline');
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
  }
}

/** Turns a failed response into the error the server named, or the closest one. */
export async function errorFrom(res: Response): Promise<ServerError> {
  let code: ServerErrorCode | undefined;
  try {
    const body = await res.json();
    if (CODES.includes(body?.error)) code = body.error;
  } catch { /* proxies and captive portals answer without JSON */ }
  return new ServerError(code ?? codeForStatus(res.status));
}

/** Authorised request to a given server. Throws unless the answer is 2xx or 304. */
export async function fetchFrom(base: string, token: string, path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs, ...rest } = init;
  // Other characters cannot travel in a header, so such a token is surely wrong.
  if (!/^[\x21-\x7e]+$/.test(token)) throw new ServerError('unauthorized');
  const headers = new Headers(rest.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await request(`${base}${path}`, { cache: 'no-store', ...rest, headers }, timeoutMs);
  if (!res.ok && res.status !== 304) throw await errorFrom(res);
  return res;
}

export async function connection(): Promise<{ url: string; token: string }> {
  const { url } = useServer.getState();
  const token = url ? await getToken() : undefined;
  if (!url || !token) throw new ServerError('unauthorized');
  return { url, token };
}

/** Request to the connected server. `path` starts with `/v1/`. */
export async function serverFetch(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const { url, token } = await connection();
  return fetchFrom(url, token, path, init);
}

/** Throws a ServerError unless `url` is a working Ávido server that accepts the token. */
export async function checkServer(url: string, token: string): Promise<void> {
  const base = normalizeServerUrl(url);
  let info: { name?: unknown } | undefined;
  try {
    const res = await request(`${base}/`);
    info = await res.json();
  } catch (error) {
    if (error instanceof ServerError) throw error;
    throw new ServerError('not_avido');
  }
  if (info?.name !== 'avido-server') throw new ServerError('not_avido');
  await fetchFrom(base, token, '/v1/status');
}
