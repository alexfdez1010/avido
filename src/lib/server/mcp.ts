import { serverFetch } from './client';
import { ServerError } from './error';

export type McpConnection = { id: string; name: string; createdAt: number; lastUsedAt: number };
export type McpSettings = { url: string; password: boolean; connections: McpConnection[] };

/** Same limits as the server. */
export const MIN_MCP_PASSWORD = 10;
export const MAX_MCP_PASSWORD = 200;

/** Undefined when the server is older than this feature. */
export async function getMcpSettings(): Promise<McpSettings | undefined> {
  let body: Partial<McpSettings> | null;
  try {
    body = await (await serverFetch('/v1/mcp')).json();
  } catch (error) {
    if (error instanceof ServerError && error.code === 'not_found') return undefined;
    throw error instanceof ServerError ? error : new ServerError('upstream');
  }
  if (typeof body?.url !== 'string' || !/^https?:\/\//.test(body.url) || typeof body.password !== 'boolean' || !Array.isArray(body.connections)) throw new ServerError('upstream');
  return { url: body.url, password: body.password, connections: body.connections };
}

/** Throws `conflict` when there already is one: it is never replaced. */
export async function createMcpPassword(password: string): Promise<void> {
  await serverFetch('/v1/mcp/password', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
}

export async function disconnectMcp(id: string): Promise<void> {
  await serverFetch(`/v1/mcp/connections/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
