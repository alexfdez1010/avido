import { bookId, bookObjectKey, MAX_BOOK_BYTES, type ServerBook, storeBook } from './books';
import type { Env } from './env';
import { openZip, readPackage, textOf } from './epub';
import type { Book } from './game';
import { ApiError, contentLength } from './http';
import { bookKey, changeLibrary } from './library';
import { notify } from './live';

/** A download without a declared size has to be held in memory to know it. */
const MAX_UNSIZED_BYTES = 40 * 1024 * 1024;
const MAX_TITLE = 500;

type Source = ReadableStream<Uint8Array> | Uint8Array | null;
type Names = { title?: string; author?: string };
export type Added = { id: string; fileName: string; size: number; title: string; author?: string; alreadyThere: boolean };

const FORMATS: Record<string, Book['format']> = { epub: 'epub', pdf: 'pdf', txt: 'txt', md: 'md', markdown: 'md' };
export const formatOf = (fileName: string): Book['format'] | undefined => FORMATS[/\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? ''];

/** Same limits as the app, whose file names must match in every device. */
export const safeName = (text: string) => text.replace(/[\\/:*?"<>|\p{C}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90).trim();

/** Adds a book to the server and to the library of every device. Throws `invalid` when the file is not a book. */
export async function addBook(env: Env, ctx: ExecutionContext, fileName: string, body: Source, size: number, names: Names = {}): Promise<Added> {
  const format = formatOf(fileName);
  if (!format || /[/\\\p{Cc}]/u.test(fileName) || encodeURIComponent(fileName).length > 1900 || size <= 0) throw new ApiError('invalid');
  if (size > MAX_BOOK_BYTES) throw new ApiError('too_large');

  const id = await bookId(fileName, size);
  const present = await env.BUCKET.head(bookObjectKey(id));
  let found: Names | undefined;
  if (present) {
    // The same name and size is the same book, and writing over it could damage it.
    if (body instanceof ReadableStream) await body.cancel().catch(() => {});
    found = await inspect(env.BUCKET, { key: present.key, size: present.size }, format);
  } else {
    const stored: ServerBook = await storeBook(env, fileName, body, size);
    found = await inspect(env.BUCKET, { key: bookObjectKey(stored.id), size }, format);
    if (!found) {
      await env.BUCKET.delete(bookObjectKey(id));
      throw new ApiError('invalid');
    }
  }

  const title = (names.title?.trim() || found?.title || fileName.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim() || fileName).slice(0, MAX_TITLE);
  const author = (names.author?.trim() || found?.author)?.slice(0, MAX_TITLE);
  const file = { fileName, size };
  let entry: Book | undefined;
  let isNew = false;
  const doc = await changeLibrary(env, ctx, (doc) => {
    const { books } = doc.progress;
    entry = books.find((book) => bookKey(book) === bookKey(file));
    isNew = !entry;
    if (entry) return false;
    let free = id;
    while (books.some((book) => book.id === free)) free += '~';
    // A book deleted before lives again only when it was added after that.
    const addedAt = Math.max(Date.now(), (doc.deleted[bookKey(file)] ?? 0) + 1);
    entry = { id: free, ...file, format, title, ...(author ? { author } : {}), addedAt, progress: 0, maxProgress: 0, readSeconds: 0 };
    books.push(entry);
    return true;
  });
  // After the document, so that a device never sees the file of a book it still takes for deleted.
  ctx.waitUntil(notify(env, { type: 'books' }));
  const shown = entry ?? { id, title, author };
  return { id: shown.id, ...file, title: shown.title, author: shown.author, alreadyThere: !!present && !(doc && isNew) };
}

/** Adds the body of a download. */
export async function addDownload(env: Env, ctx: ExecutionContext, fileName: string, response: Response, names: Names = {}): Promise<Added> {
  // The declared size describes the compressed bytes when there is an encoding.
  const size = response.headers.has('Content-Encoding') ? undefined : contentLength(response.headers);
  if (size !== undefined) {
    if (size > MAX_BOOK_BYTES) {
      await response.body?.cancel();
      throw new ApiError('too_large');
    }
    return addBook(env, ctx, fileName, response.body && response.body.pipeThrough(new FixedLengthStream(size)), size, names);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of response.body ?? []) {
    total += chunk.byteLength;
    if (total > MAX_UNSIZED_BYTES) throw new ApiError('too_large');
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
  return addBook(env, ctx, fileName, bytes, bytes.byteLength, names);
}

/** Undefined when the content is not what the name says, such as an error page saved as a book. */
async function inspect(bucket: R2Bucket, file: { key: string; size: number }, format: Book['format']): Promise<Names | undefined> {
  if (format === 'epub') {
    const zip = await openZip(bucket, file);
    if (!zip) return undefined;
    const opf = (await readPackage(zip))?.opf;
    return { title: opf && textOf(opf, 'title'), author: opf && textOf(opf, 'creator') };
  }
  const object = await bucket.get(file.key, { range: { offset: 0, length: Math.min(1024, file.size) } });
  if (!object) throw new ApiError('upstream');
  const bytes = new Uint8Array(await object.arrayBuffer());
  const start = new TextDecoder('latin1').decode(bytes);
  if (format === 'pdf') return start.includes('%PDF-') ? {} : undefined;
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  return (utf16 || !bytes.includes(0)) && !/^\s*(?:<!doctype html|<html|%PDF-|PK\x03\x04)/i.test(start) ? {} : undefined;
}
