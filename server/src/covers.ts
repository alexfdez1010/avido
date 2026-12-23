import type { Env } from './env';
import { ApiError, notModified, respond } from './http';
import { readZip, type Zip } from './zip';

const PREFIX = 'covers/';
const BOOKS = 'books/';
const MAX_COVER_BYTES = 8 * 1024 * 1024;
const MAX_XML_BYTES = 4 * 1024 * 1024;

export const coverKey = (id: string) => PREFIX + id;

/**
 * The cover of an EPUB, taken from the stored file the first time and kept from then on.
 * Answers 204 when the book has none, which is remembered as an empty object.
 */
export async function getCover(request: Request, env: Env, id: string): Promise<Response> {
  const stored = await env.BUCKET.get(coverKey(id));
  if (stored) {
    const type = stored.httpMetadata?.contentType;
    if (!stored.size || !type) return respond(null, 204);
    const headers = { 'Content-Type': type, ETag: stored.httpEtag };
    if (notModified(request, stored.httpEtag)) {
      await stored.body.cancel();
      return respond(null, 304, headers);
    }
    return respond(stored.body, 200, { ...headers, 'Content-Length': String(stored.size) });
  }

  const book = await env.BUCKET.head(BOOKS + id);
  if (!book) throw new ApiError('not_found');
  const cover = book.httpMetadata?.contentType === 'application/epub+zip' ? await extract(env.BUCKET, book) : undefined;
  const object = await env.BUCKET.put(coverKey(id), cover?.bytes ?? new Uint8Array(), cover && { httpMetadata: { contentType: cover.type } });
  if (!cover) return respond(null, 204);
  return respond(cover.bytes, 200, { 'Content-Type': cover.type, 'Content-Length': String(cover.bytes.length), ETag: object.httpEtag });
}

type Cover = { bytes: Uint8Array; type: string };

/** Undefined for damaged files too. A storage failure throws, so that it is tried again. */
async function extract(bucket: R2Bucket, book: R2Object): Promise<Cover | undefined> {
  const zip = await readZip(book.size, async (offset, length) => {
    const object = await bucket.get(book.key, { range: { offset, length } });
    if (!object) throw new ApiError('not_found');
    return new Uint8Array(await object.arrayBuffer());
  });
  const path = zip && (await findCover(zip));
  const bytes = path ? await zip.read(path, MAX_COVER_BYTES) : undefined;
  const type = bytes && imageType(bytes);
  return bytes && type ? { bytes, type } : undefined;
}

/** Same rules as `openPackage` in src/lib/epub.ts, so every device shows the same picture. */
async function findCover(zip: Zip): Promise<string | undefined> {
  const text = async (path: string) => {
    const bytes = await zip.read(path, MAX_XML_BYTES);
    return bytes && new TextDecoder().decode(bytes).replace(/<!--[^]*?-->/g, '');
  };
  const container = await text('META-INF/container.xml');
  const opfPath = container && tags(container, 'rootfile')[0]?.['full-path'];
  const opf = opfPath && (await text(opfPath));
  if (!opf) return undefined;

  const base = opfPath.slice(0, opfPath.lastIndexOf('/') + 1);
  const items = tags(opf, 'item').filter((item) => item.id && item.href);
  const isImage = (item: Attributes) => !!item['media-type']?.startsWith('image');
  const named = tags(opf, 'meta').find((meta) => meta.name === 'cover')?.content;
  const found =
    items.findLast((item) => item.properties?.includes('cover-image')) ??
    items.find((item) => item.id === named && isImage(item)) ??
    items.find((item) => isImage(item) && /cover/i.test(`${item.id}${item.href}`));
  return found?.href && resolvePath(base, found.href);
}

type Attributes = Record<string, string | undefined>;

/** Attributes of every element with that name, with or without a namespace prefix. */
function tags(xml: string, name: string): Attributes[] {
  return [...xml.matchAll(new RegExp(`<(?:[\\w.-]+:)?${name}(\\s[^>]*)>`, 'gi'))].map(([, inside = '']) =>
    Object.fromEntries([...inside.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, a, b]) => [key, unescape(a ?? b ?? '')])),
  );
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescape = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name] ?? '');

function resolvePath(base: string, href: string): string {
  let clean = href.split(/[#?]/)[0] ?? '';
  try {
    clean = decodeURIComponent(clean);
  } catch { /* a plain name with a percent sign */ }
  const out: string[] = [];
  for (const part of (clean.startsWith('/') ? clean : base + clean).split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

/** Read from the bytes, because the book may declare anything. SVG is left out: it can carry scripts. */
function imageType(bytes: Uint8Array): string | undefined {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (start.startsWith('\x89PNG')) return 'image/png';
  if (start.startsWith('GIF8')) return 'image/gif';
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp';
  return undefined;
}
