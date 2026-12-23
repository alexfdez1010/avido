import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { convertV4MiniflareOptions, Miniflare, Response as WorkerResponse } from 'miniflare';

export const TOKEN = `avido_${'a'.repeat(43)}`;
export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const DAY_MS = 86_400_000;
export const utcDay = (offset = 0) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10);

type Upstream = (url: URL, headers: Headers) => WorkerResponse;

type Options = {
  tokenHash?: string | null;
  /** Answers every request the Worker makes to the internet. */
  upstream?: Upstream;
  /** Replaces the Durable Object by one that always fails. */
  brokenLive?: boolean;
};

/** Runs the real bundle in workerd. `npm test` builds it first. */
export async function startServer({ tokenHash = sha256(TOKEN), upstream, brokenLive }: Options = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    workers: [
      {
        name: 'server',
        modules: [{ type: 'ESModule', path: 'index.js', contents: readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8') }],
        compatibilityDate: '2026-12-01',
        bindings: tokenHash === null ? {} : { TOKEN_HASH: tokenHash },
        r2Buckets: { BUCKET: 'avido-library' },
        durableObjects: {
          LIVE: brokenLive
            ? { className: 'Live', scriptName: 'broken', useSQLite: true }
            : { className: 'Live', useSQLite: true },
        },
        outboundService: async (request) => {
          if (!upstream) throw new Error(`Unexpected request to ${request.url}`);
          return upstream(new URL(request.url), new Headers([...request.headers]));
        },
      },
      {
        name: 'broken',
        modules: true,
        durableObjects: { LIVE: { className: 'Live', useSQLite: true } },
        compatibilityDate: '2026-12-01',
        script: `import { DurableObject } from 'cloudflare:workers';
          export class Live extends DurableObject { broadcast() { throw new Error('broken'); } }
          export default { fetch: () => new Response(null) };`,
      },
    ],
  }));
  const base = await mf.ready;

  const request = (path: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array } = {}) =>
    mf.dispatchFetch(new URL(path, base).href, {
      ...init,
      headers: { Authorization: `Bearer ${TOKEN}`, ...init.headers },
    });

  return { mf, base, request, bucket: await mf.getR2Bucket('BUCKET', 'server'), stop: () => mf.dispose() };
}

export type Server = Awaited<ReturnType<typeof startServer>>;

export async function errorOf(response: WorkerResponse): Promise<[number, string]> {
  return [response.status, ((await response.json()) as { error: string }).error];
}

export function uploadBook(server: Server, fileName: string, content: string | Uint8Array, id?: string) {
  const size = Buffer.byteLength(content);
  return server.request(`/v1/books/${id ?? sha256(`${fileName}:${size}`)}`, {
    method: 'PUT',
    body: content,
    headers: { 'X-File-Name': encodeURIComponent(fileName) },
  });
}

/** Creates the sync document and returns its ETag. */
export async function createState(server: Server, document: object = { n: 0 }): Promise<string> {
  const response = await server.request('/v1/state', {
    method: 'PUT',
    body: JSON.stringify(document),
    headers: { 'If-None-Match': '*' },
  });
  if (response.status !== 204) throw new Error(`Could not create the state: ${response.status}`);
  return response.headers.get('ETag') ?? '';
}
