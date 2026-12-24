import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { type Server, TOKEN } from './helpers.ts';

export const PASSWORD = 'correct horse battery';
export const REDIRECT = 'http://localhost:4321/callback';
export const NO_AUTH = { Authorization: '' };
const FORM = { ...NO_AUTH, 'Content-Type': 'application/x-www-form-urlencoded' };

/** Without following redirects, which lead to the client. */
export function send(server: Server, path: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {}) {
  return server.mf.dispatchFetch(new URL(path, server.base).href, { redirect: 'manual', cf: { timezone: 'UTC' } as never, ...init });
}

export const post = (server: Server, path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  send(server, path, { method: 'POST', headers: { ...FORM, ...headers }, body: new URLSearchParams(fields).toString() });

export async function register(server: Server, redirects = ['http://localhost/callback'], name = 'Test client') {
  const response = await send(server, '/oauth/register', { method: 'POST', body: JSON.stringify({ client_name: name, redirect_uris: redirects }) });
  return { status: response.status, body: (await response.json()) as { client_id: string; error?: string } };
}

export function newRequest(server: Server, clientId: string, extra: Record<string, string> = {}) {
  const verifier = randomBytes(32).toString('base64url');
  const fields: Record<string, string> = {
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, state: 'st&te', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), resource: new URL('/mcp', server.base).href, ...extra,
  };
  return { verifier, fields };
}

export const setPassword = (server: Server, password = PASSWORD) => server.request('/v1/mcp/password', { method: 'PUT', body: JSON.stringify({ password }) });

export type Session = { access_token: string; refresh_token: string; clientId: string };

export async function signIn(server: Server, clientId?: string): Promise<Session & { code: string; verifier: string }> {
  clientId ??= (await register(server)).body.client_id;
  const { fields, verifier } = newRequest(server, clientId);
  const answer = await post(server, '/oauth/authorize', { ...fields, password: PASSWORD, action: 'sign-in' });
  assert.equal(answer.status, 303);
  const back = new URL(answer.headers.get('Location') ?? '');
  assert.equal(back.origin + back.pathname, REDIRECT);
  assert.equal(back.searchParams.get('state'), 'st&te');
  assert.equal(back.searchParams.get('iss'), server.base.origin);
  const code = back.searchParams.get('code') ?? '';
  const tokens = await exchange(server, { code, code_verifier: verifier, client_id: clientId });
  assert.equal(tokens.status, 200);
  return { ...((await tokens.json()) as Session), clientId, code, verifier };
}

export const exchange = (server: Server, fields: Record<string, string>) =>
  post(server, '/oauth/token', { grant_type: 'authorization_code', redirect_uri: REDIRECT, resource: new URL('/mcp', server.base).href, ...fields });

export const refresh = (server: Server, session: Session) =>
  post(server, '/oauth/token', { grant_type: 'refresh_token', refresh_token: session.refresh_token, client_id: session.clientId });

export const rpc = (server: Server, token: string, message: unknown, headers: Record<string, string> = {}) =>
  send(server, '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(message) });

/** Calls a tool and returns its structured result, or its error text. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call(server: Server, token: string, name: string, args: object = {}): Promise<any> {
  const response = await rpc(server, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { 'MCP-Protocol-Version': '2025-11-25' });
  assert.equal(response.status, 200);
  const { result } = (await response.json()) as { result: { isError: boolean; content: [{ text: string }]; structuredContent: object } };
  return result.isError ? { error: result.content[0].text } : result.structuredContent;
}

export { TOKEN };
