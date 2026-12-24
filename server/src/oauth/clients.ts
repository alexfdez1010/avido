import type { Env } from '../env';
import { ApiError, readText } from '../http';
import { isPublicHost } from '../net';
import { authStore, type Client } from './store';

const MAX_REDIRECTS = 10;
const MAX_REDIRECT_LENGTH = 512;
const MAX_METADATA_BYTES = 16 * 1024;
const METADATA_TIMEOUT_MS = 5_000;
const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])$/;
/** Schemes that a browser handles itself. Any other one belongs to an installed app. */
const BROWSER_SCHEMES = /^(?:https?|wss?|ftp|file|data|blob|about|javascript|vbscript|view-source|mailto|tel|sms|intent):$/;

export function isRedirectUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_REDIRECT_LENGTH || !/^[\x21-\x7e]+$/.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.hash || value.includes('#') || url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') return LOOPBACK.test(url.hostname);
  return !BROWSER_SCHEMES.test(url.protocol);
}

/** Programs on a computer listen on any free port, so there the port does not count. */
export function matchesRedirect(registered: string[], requested: string): boolean {
  if (!isRedirectUri(requested)) return false;
  if (registered.includes(requested)) return true;
  const url = new URL(requested);
  if (url.protocol !== 'http:') return false;
  return registered.some((candidate) => {
    const other = new URL(candidate);
    return other.protocol === 'http:' && other.hostname === url.hostname && other.pathname === url.pathname && other.search === url.search;
  });
}

function parseClient(metadata: unknown): Client | undefined {
  const { client_name: name, redirect_uris: redirects, token_endpoint_auth_method: method } = (metadata ?? {}) as Record<string, unknown>;
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > MAX_REDIRECTS || !redirects.every(isRedirectUri)) return undefined;
  if (method !== undefined && typeof method !== 'string') return undefined;
  return { name: typeof name === 'string' ? cleanName(name) : '', redirects };
}

/** Shown to the reader, so without characters that could disguise it. */
const cleanName = (name: string) => name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, 80);

/** RFC 7591. Every client is public: it proves itself with PKCE. */
export async function registerClient(request: Request, env: Env): Promise<{ client_id: string } & Record<string, unknown> | undefined> {
  let metadata: unknown;
  try {
    metadata = JSON.parse(await readText(request, MAX_METADATA_BYTES));
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return undefined;
  }
  const client = parseClient(metadata);
  if (!client) return undefined;
  return {
    client_id: await authStore(env).registerClient(client),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(client.name ? { client_name: client.name } : {}),
    redirect_uris: client.redirects,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  };
}

export async function findClient(id: string, env: Env): Promise<Client | undefined> {
  const client = id.startsWith('https://') ? await fetchClient(id) : await authStore(env).registeredClient(id);
  if (!client) return undefined;
  // A document proves who owns the address, not that the name in it is true.
  const host = id.startsWith('https://') ? new URL(id).hostname : undefined;
  return host ? { ...client, name: client.name ? `${client.name} (${host})` : host } : client;
}

/** Client ID Metadata Document: the id is the address of a file that describes the client. */
async function fetchClient(id: string): Promise<Client | undefined> {
  if (id.length > MAX_REDIRECT_LENGTH || !URL.canParse(id)) return undefined;
  const url = new URL(id);
  if (url.href !== id || url.pathname === '/' || url.hash || url.username || url.password || url.port || !isPublicHost(url.hostname)) return undefined;
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(METADATA_TIMEOUT_MS), headers: { Accept: 'application/json', 'User-Agent': 'Avido/1.0' } });
    if (response.status !== 200) {
      await response.body?.cancel();
      return undefined;
    }
    const metadata = JSON.parse(await readText(response, MAX_METADATA_BYTES)) as { client_id?: unknown };
    return metadata?.client_id === id ? parseClient(metadata) : undefined;
  } catch {
    return undefined;
  }
}
