import { sha256Hex } from './auth';
import { coverKey } from './covers';
import type { Env } from './env';
import { ApiError, contentLength, json, notModified, respond } from './http';
import { notify } from './live';

const PREFIX = 'books/';
export const MAX_BOOK_BYTES = 95 * 1024 * 1024;
/** R2 keeps custom metadata in a few kilobytes. This allows any name a phone can store. */
const MAX_ENCODED_NAME = 1900;

const CONTENT_TYPES: Record<string, string> = {
  epub: 'application/epub+zip',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8',
};

export type ServerBook = { id: string; fileName: string; size: number; uploadedAt: number };

export async function getStatus(env: Env): Promise<Response> {
  let books = 0;
  let bytes = 0;
  for await (const book of allBooks(env.BUCKET)) {
    books += 1;
    bytes += book.size;
  }
  return json({ protocol: 1, books, bytes });
}

export async function listBooks(env: Env): Promise<Response> {
  return json({ books: await Array.fromAsync(allBooks(env.BUCKET)) });
}

/** R2 returns at most 1000 objects at a time, and fewer when it includes metadata. */
export async function* allBooks(bucket: R2Bucket): AsyncGenerator<ServerBook> {
  let cursor: string | undefined;
  do {
    const page: R2Objects = await bucket.list({ prefix: PREFIX, include: ['customMetadata'], cursor });
    for (const object of page.objects) {
      const book = toServerBook(object);
      if (book) yield book;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

/** Undefined for objects somebody else put in the bucket. */
function toServerBook(object: R2Object): ServerBook | undefined {
  const { fileName, uploadedAt } = object.customMetadata ?? {};
  if (!fileName) return undefined;
  return {
    id: object.key.slice(PREFIX.length),
    fileName: decodeURIComponent(fileName),
    size: object.size,
    uploadedAt: Number(uploadedAt) || object.uploaded.getTime(),
  };
}

export async function putBook(request: Request, env: Env, ctx: ExecutionContext, id: string): Promise<Response> {
  const size = contentLength(request.headers);
  if (size === undefined) throw new ApiError('invalid');
  if (size > MAX_BOOK_BYTES) throw new ApiError('too_large');

  const fileName = parseFileName(request.headers.get('X-File-Name'));
  if (id !== (await bookId(fileName, size))) throw new ApiError('invalid');
  const book = await storeBook(env, fileName, request.body, size);

  ctx.waitUntil(notify(env, { type: 'books' }));
  return json(book, 201);
}

export const bookId = (fileName: string, size: number) => sha256Hex(`${fileName}:${size}`);
export const bookObjectKey = (id: string) => PREFIX + id;

/** Stores a file of an exact size. The caller tells the devices. */
export async function storeBook(env: Env, fileName: string, body: ReadableStream | Uint8Array | null, size: number): Promise<ServerBook> {
  const contentType = CONTENT_TYPES[/\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? ''];
  if (!contentType) throw new ApiError('invalid');
  const id = await bookId(fileName, size);
  const key = PREFIX + id;
  const uploadedAt = Date.now();
  const object = await env.BUCKET.put(key, body ?? new Uint8Array(), {
    httpMetadata: { contentType },
    // Encoded, because not every R2 client reads non-ASCII metadata well.
    customMetadata: { fileName: encodeURIComponent(fileName), uploadedAt: String(uploadedAt) },
  });
  if (object.size !== size) {
    await env.BUCKET.delete(key);
    throw new ApiError('invalid');
  }
  return { id, fileName, size, uploadedAt };
}

export function parseFileName(header: string | null): string {
  let name: string;
  try {
    name = decodeURIComponent(header ?? '');
  } catch {
    throw new ApiError('invalid');
  }
  // Clients use the name on disk, so it must be a plain one.
  if (!name || /[/\u0000-\u001f\u007f]/.test(name) || encodeURIComponent(name).length > MAX_ENCODED_NAME) {
    throw new ApiError('invalid');
  }
  return name;
}

export const removeBookFiles = (env: Env, id: string) => env.BUCKET.delete([PREFIX + id, coverKey(id)]);

export async function deleteBook(env: Env, ctx: ExecutionContext, id: string): Promise<Response> {
  await removeBookFiles(env, id);
  ctx.waitUntil(notify(env, { type: 'books' }));
  return respond(null, 204);
}

export async function getBook(request: Request, env: Env, id: string): Promise<Response> {
  const key = PREFIX + id;
  const found = await env.BUCKET.head(key);
  if (!found) throw new ApiError('not_found');

  const headers: Record<string, string> = {
    'Accept-Ranges': 'bytes',
    // Compressing on the way would drop Content-Length and break ranges.
    'Cache-Control': 'private, no-store, no-transform',
    'Content-Type': found.httpMetadata?.contentType ?? 'application/octet-stream',
    ETag: found.httpEtag,
  };
  if (notModified(request, found.httpEtag)) return respond(null, 304, headers);
  if (request.method === 'HEAD') {
    return respond(null, 200, { ...headers, 'Content-Length': String(found.size) });
  }

  const range = parseRange(request.headers.get('Range'), found.size);
  if (range === 'unsatisfiable') {
    return respond(null, 416, { ...headers, 'Content-Range': `bytes */${found.size}` });
  }

  // The condition covers a book replaced or deleted since `head`.
  const object = await env.BUCKET.get(key, { range, onlyIf: { etagMatches: found.etag } });
  if (!object || !('body' in object) || !object.body) throw new ApiError('not_found');
  if (!range) return respond(object.body, 200, { ...headers, 'Content-Length': String(found.size) });
  return respond(object.body, 206, {
    ...headers,
    'Content-Length': String(range.length),
    'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${found.size}`,
  });
}

/** One byte range. Malformed or multiple ranges are ignored, as HTTP allows. */
function parseRange(
  header: string | null,
  size: number,
): { offset: number; length: number } | 'unsatisfiable' | undefined {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '') ?? [];
  if (!first && !last) return undefined;

  if (!first) {
    const length = Math.min(Number(last), size);
    return length ? { offset: size - length, length } : 'unsatisfiable';
  }
  const offset = Number(first);
  if (last && Number(last) < offset) return undefined;
  if (offset >= size) return 'unsatisfiable';
  const end = last ? Math.min(Number(last), size - 1) : size - 1;
  return { offset, length: end - offset + 1 };
}
