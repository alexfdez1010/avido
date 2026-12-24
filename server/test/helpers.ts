import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { crc32, deflateRawSync } from 'node:zlib';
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
          AUTH: { className: 'Auth', useSQLite: true },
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

/**
 * Sends a raw request, to declare sizes that `fetch` would not allow. The server refuses large ones
 * without reading them, and `fetch` fails when that closes the connection while it is still sending.
 */
export function rawPut(server: Server, path: string, headers: string[], body = ''): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(Number(server.base.port), server.base.hostname);
    let answer = '';
    socket.on('data', (data) => { answer += data; });
    socket.on('close', () => resolve(answer));
    socket.on('error', reject);
    socket.write([`PUT ${path} HTTP/1.1`, 'Host: x', `Authorization: Bearer ${TOKEN}`, 'Connection: close', ...headers, '', body].join('\r\n'));
    setTimeout(() => socket.end(), 300);
  });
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

export function zip(files: Record<string, string | Buffer>, stored = false): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(content);
    const packed = stored ? data : deflateRawSync(data);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), common, tail, name]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
