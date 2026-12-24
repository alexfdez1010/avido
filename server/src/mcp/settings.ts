import type { Env } from '../env';
import { ApiError, json, readText, respond } from '../http';
import { isPassword, MCP_PATH } from '../oauth/routes';
import { authStore } from '../oauth/store';

/** For the app: the address to give to an assistant, whether there is a password and who is connected. */
export async function getMcpSettings(request: Request, env: Env): Promise<Response> {
  const store = authStore(env);
  const [password, connections] = await Promise.all([store.hasPassword(), store.connections()]);
  return json({ url: new URL(request.url).origin + MCP_PATH, password, connections });
}

/** Only the first time. `conflict` when there already is one. */
export async function putMcpPassword(request: Request, env: Env): Promise<Response> {
  let password: unknown;
  try {
    password = (JSON.parse(await readText(request, 4096)) as { password?: unknown } | null)?.password;
  } catch {
    throw new ApiError('invalid');
  }
  if (!isPassword(password)) throw new ApiError('invalid');
  if (!(await authStore(env).createPassword(password))) throw new ApiError('conflict');
  return respond(null, 204);
}

export async function deleteMcpConnection(env: Env, id: string): Promise<Response> {
  await authStore(env).disconnect(id);
  return respond(null, 204);
}
