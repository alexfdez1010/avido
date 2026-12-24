import { authorize, bearerToken, socketToken } from './auth';
import { deleteBook, getBook, getStatus, listBooks, putBook } from './books';
import { getCover } from './covers';
import type { Env } from './env';
import { proxyGutenberg } from './gutenberg';
import { ApiError, failure, json, preflight } from './http';
import { openSocket } from './live';
import { handleMcp } from './mcp/protocol';
import { deleteMcpConnection, getMcpSettings, putMcpPassword } from './mcp/settings';
import { handleOAuth, isOAuthPath, MCP_PATH } from './oauth/routes';
import { getHistory, getSnapshot, getState, putState } from './state';
import { handleUpload, UPLOAD_PATH } from './uploads';

export { Live } from './live';
export { Auth } from './oauth/store';

/** The contract is docs/server-protocol.md in the Ávido repository. */
export default {
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (error) {
      if (error instanceof ApiError) return failure(error.code);
      // Storage failed. The client keeps its data and tries again.
      console.error('Unexpected error', error);
      return failure('upstream');
    }
  },
} satisfies ExportedHandler<Env>;

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname, searchParams } = new URL(request.url);
  const { method } = request;

  if (method === 'OPTIONS') return preflight();
  if (pathname === '/') {
    allow(method, 'GET');
    return json({ name: 'avido-server', protocol: 1 });
  }
  // These have their own keys. The access token of the devices does not open them.
  if (pathname === MCP_PATH) return handleMcp(request, env, ctx);
  if (isOAuthPath(pathname)) return handleOAuth(request, env);
  if (pathname.startsWith(UPLOAD_PATH)) return handleUpload(request, env, ctx);
  if (!pathname.startsWith('/v1/')) throw new ApiError('not_found');

  if (pathname === '/v1/events') {
    await authorize(socketToken(request), env);
    allow(method, 'GET');
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') throw new ApiError('invalid');
    return openSocket(env);
  }
  await authorize(bearerToken(request), env);

  switch (pathname) {
    case '/v1/status':
      allow(method, 'GET');
      return getStatus(env);
    case '/v1/state':
      allow(method, 'GET', 'PUT');
      return method === 'PUT' ? putState(request, env, ctx) : getState(request, env);
    case '/v1/state/history':
      allow(method, 'GET');
      return getHistory(env);
    case '/v1/books':
      allow(method, 'GET');
      return listBooks(env);
    case '/v1/gutenberg':
      allow(method, 'GET');
      return proxyGutenberg(searchParams.get('url'));
    case '/v1/mcp':
      allow(method, 'GET');
      return getMcpSettings(request, env);
    case '/v1/mcp/password':
      allow(method, 'PUT');
      return putMcpPassword(request, env);
  }

  const connection = /^\/v1\/mcp\/connections\/([0-9a-f-]{36})$/.exec(pathname)?.[1];
  if (connection) {
    allow(method, 'DELETE');
    return deleteMcpConnection(env, connection);
  }

  const day = /^\/v1\/state\/history\/(\d{4}-\d{2}-\d{2})$/.exec(pathname)?.[1];
  if (day) {
    allow(method, 'GET');
    return getSnapshot(request, env, day);
  }

  const [, id, cover] = /^\/v1\/books\/([^/]+)(\/cover)?$/.exec(pathname) ?? [];
  if (!id) throw new ApiError('not_found');
  if (cover) allow(method, 'GET');
  else allow(method, 'GET', 'HEAD', 'PUT', 'DELETE');
  if (!/^[0-9a-f]{64}$/.test(id)) throw new ApiError('invalid');
  if (cover) return getCover(request, env, id);
  if (method === 'PUT') return putBook(request, env, ctx, id);
  if (method === 'DELETE') return deleteBook(env, ctx, id);
  return getBook(request, env, id);
}

function allow(method: string, ...allowed: string[]): void {
  if (!allowed.includes(method)) throw new ApiError('method_not_allowed');
}
