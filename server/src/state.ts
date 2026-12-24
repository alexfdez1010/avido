import type { Env } from './env';
import { ApiError, contentLength, json, notModified, respond } from './http';
import { notify } from './live';

const STATE_KEY = 'state.json';
const HISTORY_PREFIX = 'history/';
export const MAX_STATE_BYTES = 10 * 1024 * 1024;
const MAX_SNAPSHOTS = 30;
const JSON_TYPE = 'application/json; charset=utf-8';

export async function getState(request: Request, env: Env): Promise<Response> {
  return sendDocument(request, await env.BUCKET.get(STATE_KEY));
}

export async function getSnapshot(request: Request, env: Env, day: string): Promise<Response> {
  return sendDocument(request, await env.BUCKET.get(snapshotKey(day)));
}

async function sendDocument(request: Request, object: R2ObjectBody | null): Promise<Response> {
  if (!object) throw new ApiError('not_found');
  if (notModified(request, object.httpEtag)) {
    await object.body.cancel();
    return respond(null, 304, { ETag: object.httpEtag });
  }
  return respond(object.body, 200, { 'Content-Type': JSON_TYPE, ETag: object.httpEtag });
}

export async function putState(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const condition = writeCondition(request.headers);

  if ((contentLength(request.headers) ?? 0) > MAX_STATE_BYTES) throw new ApiError('too_large');
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_STATE_BYTES) throw new ApiError('too_large');
  if (!isJsonObject(body)) throw new ApiError('invalid');

  const stored = await writeState(env, body, condition);
  if (!stored) throw new ApiError('conflict');

  ctx.waitUntil(notify(env, { type: 'state', etag: stored.httpEtag }));
  return respond(null, 204, { ETag: stored.httpEtag });
}

/** Null when another device got there first. The caller tells the devices. */
export async function writeState(env: Env, body: ArrayBuffer | string, condition: Headers): Promise<R2Object | null> {
  // Nothing to protect when creating the first document.
  if (condition.has('If-Match')) await snapshotToday(env.BUCKET, condition);

  // R2 checks the condition and writes atomically.
  return env.BUCKET.put(STATE_KEY, body, { onlyIf: condition, httpMetadata: { contentType: JSON_TYPE } });
}

export const readState = (env: Env) => env.BUCKET.get(STATE_KEY);

/** Accepts exactly one of `If-Match: "<etag>"` and `If-None-Match: *`. */
function writeCondition(headers: Headers): Headers {
  const ifMatch = headers.get('If-Match')?.trim();
  const ifNoneMatch = headers.get('If-None-Match')?.trim();

  if (!ifMatch && ifNoneMatch === '*') return new Headers({ 'If-None-Match': '*' });
  // Cloudflare marks the ETag as weak when it compresses the answer. The document is the same.
  const etag = /^(?:W\/)?("[^"]+")$/.exec(ifMatch ?? '')?.[1];
  if (!etag || ifNoneMatch) throw new ApiError('invalid');
  return new Headers({ 'If-Match': etag });
}

function isJsonObject(body: ArrayBuffer): boolean {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

const snapshotKey = (day: string) => `${HISTORY_PREFIX}${day}.json`;

/** Copies the document about to be replaced, once per UTC day. Throws if the copy fails. */
async function snapshotToday(bucket: R2Bucket, condition: Headers): Promise<void> {
  const key = snapshotKey(new Date().toISOString().slice(0, 10));
  if (await bucket.head(key)) return;

  const current = await bucket.get(STATE_KEY, { onlyIf: condition });
  if (!current || !('body' in current) || !current.body) throw new ApiError('conflict');
  // A simultaneous write may have made the same copy already, so never replace it.
  await bucket.put(key, current.body, {
    onlyIf: new Headers({ 'If-None-Match': '*' }),
    httpMetadata: { contentType: JSON_TYPE },
  });

  try {
    const old = (await listSnapshots(bucket)).slice(MAX_SNAPSHOTS);
    if (old.length) await bucket.delete(old.map(({ day }) => snapshotKey(day)));
  } catch (error) {
    console.error('Could not remove old snapshots', error);
  }
}

export async function getHistory(env: Env): Promise<Response> {
  return json({ snapshots: await listSnapshots(env.BUCKET) });
}

/** Newest first. Pruning keeps this far below the 1000 objects of one R2 page. */
async function listSnapshots(bucket: R2Bucket): Promise<{ day: string; size: number }[]> {
  const { objects } = await bucket.list({ prefix: HISTORY_PREFIX });
  return objects
    .map(({ key, size }) => ({ day: key.slice(HISTORY_PREFIX.length, -'.json'.length), size }))
    .reverse();
}
