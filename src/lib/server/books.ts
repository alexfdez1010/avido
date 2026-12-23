import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';

import { formatOf, scanLibrary } from '@/lib/library';
import type { Book } from '@/lib/types';
import { booksDirectoryUri } from '@/platform/ready';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';

import { connection, serverFetch } from './client';
import { parseBooks } from './document';
import { errorCode, ServerError } from './error';
import { privateBooksDir } from './local';
import { bookKey } from './merge';
import { isDeleted, syncState } from './state';
import { receiveFile, sendFile, writeFile } from './transfer';
import { MAX_BOOK_BYTES, type ServerBook } from './types';

export const serverBookId = (book: Pick<Book, 'fileName' | 'size'>) => digestStringAsync(CryptoDigestAlgorithm.SHA256, bookKey(book));

/** Too big for the server, so it stays only on this device. */
export const isTooLarge = (book: Pick<Book, 'size'>) => book.size > MAX_BOOK_BYTES;

export async function listServerBooks(): Promise<Map<string, ServerBook>> {
  const res = await serverFetch('/v1/books');
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ServerError('offline');
  }
  return new Map(parseBooks(body).map((book) => [bookKey(book), book]));
}

const isHere = (book: Book) => !!book.uri && !book.missing && !book.remote;

export async function uploadBook(book: Book): Promise<ServerBook> {
  if (isTooLarge(book)) throw new ServerError('too_large');
  const id = await serverBookId(book);
  const { url, token } = await connection();
  await sendFile(book.uri, book.fileName, { url: `${url}/v1/books/${id}`, token });
  return { id, fileName: book.fileName, size: book.size, uploadedAt: Date.now() };
}

/** Books on this device that the server should have, each file once. */
export function booksToUpload(files: Map<string, ServerBook>): Book[] {
  const queue = new Map<string, Book>();
  for (const book of Object.values(useLibrary.getState().books)) {
    const key = bookKey(book);
    if (isHere(book) && book.size > 0 && !isTooLarge(book) && !files.has(key) && !isDeleted(key, book.addedAt)) queue.set(key, book);
  }
  return [...queue.values()];
}

/**
 * Sends the missing books one at a time and removes the deleted ones. `files` is updated
 * along the way, so an interrupted run goes on with the next book.
 */
export async function syncFiles(files: Map<string, ServerBook>, alive: () => boolean): Promise<void> {
  const { base, tombstones } = syncState();
  const kept = new Set(base?.books.map(bookKey));
  for (const [key, file] of [...files]) {
    if (tombstones[key] === undefined || kept.has(key)) continue;
    await serverFetch(`/v1/books/${file.id}`, { method: 'DELETE' });
    if (!alive()) return;
    files.delete(key);
  }

  const queue = booksToUpload(files);
  const { set } = useServer.getState();
  try {
    for (const [done, book] of queue.entries()) {
      set({ uploading: { done, total: queue.length } });
      // It may have been deleted while the others were on their way.
      const current = useLibrary.getState().books[book.id];
      if (!current || !isHere(current) || isDeleted(bookKey(book), current.addedAt)) continue;
      try {
        const file = await uploadBook(current);
        if (!alive()) return;
        files.set(bookKey(book), file);
      } catch (error) {
        // The server refuses this file, for instance because it changed since the scan.
        if (errorCode(error) !== 'invalid' && errorCode(error) !== 'too_large') throw error;
        console.warn('The server did not accept a book', errorCode(error));
      }
      if (!alive()) return;
    }
  } finally {
    set({ uploading: undefined });
  }
}

const MIME: Record<Book['format'], string> = {
  epub: 'application/epub+zip',
  pdf: 'application/pdf',
  txt: 'text/plain',
  // Android would add another extension for types it does not know.
  md: 'application/octet-stream',
};

/** Puts the file with the reader's other books, under its exact name so that scans recognise it. */
async function placeInFolder(folderUri: string, book: Book, bytes: Uint8Array): Promise<string | undefined> {
  let created: File | undefined;
  try {
    const folder = new Directory(folderUri);
    const find = () => folder.list().find((entry): entry is File => entry instanceof File && entry.name === book.fileName);
    const existing = find();
    if (existing?.size === book.size) {
      // Another entry of the library may own that file, and the next scan would give it back.
      const taken = Object.values(useLibrary.getState().books).some((other) => other.id !== book.id && other.uri === existing.uri && !other.missing);
      return taken ? undefined : existing.uri;
    }
    if (existing) return undefined;
    created = folder.createFile(book.fileName, MIME[book.format]);
    await writeFile(created, bytes);
    const placed = find();
    if (placed?.size === book.size) return placed.uri;
  } catch (error) {
    console.warn('Could not save the book in the folder', error);
  }
  // Renamed or incomplete. As it is, a scan would take it for another book.
  try {
    if (created?.exists) created.delete();
  } catch { /* the private copy below is used either way */ }
  return undefined;
}

async function placePrivately(id: string, book: Book, bytes: Uint8Array): Promise<string> {
  const dir = privateBooksDir();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, `${id}.${book.fileName.split('.').pop()!.toLowerCase()}`);
  if (file.exists) file.delete();
  file.create();
  await writeFile(file, bytes);
  return file.uri;
}

async function download(book: Book): Promise<Book> {
  const { set } = useServer.getState();
  const report = (progress: number) => set({ downloading: { ...useServer.getState().downloading, [book.id]: Math.min(1, progress) } });
  report(0);
  const id = await serverBookId(book);
  const dir = new Directory(Paths.cache, 'downloads');
  const temporary = new File(dir, id);
  try {
    const { url, token } = await connection();
    dir.create({ intermediates: true, idempotent: true });
    if (temporary.exists) temporary.delete();
    let last = 0;
    await receiveFile(temporary, {
      url: `${url}/v1/books/${id}`,
      token,
      onProgress: (progress) => {
        if (progress - last < 0.02 && progress < 1) return;
        last = progress;
        report(progress);
      },
    });
    const bytes = await temporary.bytes();
    if (bytes.byteLength !== book.size || !formatOf(book.fileName)) throw new ServerError('offline', 'Incomplete download');
    const folderUri = booksDirectoryUri() ?? useLibrary.getState().folderUri;
    const uri = (folderUri && (await placeInFolder(folderUri, book, bytes))) || (await placePrivately(id, book, bytes));
    useLibrary.getState().updateBook(book.id, { uri, remote: false, missing: false, error: undefined, metaLoaded: book.format !== 'epub' });
    // Reads the cover without making the reader wait.
    scanLibrary().catch(console.warn);
    return useLibrary.getState().books[book.id] ?? { ...book, uri, remote: false, missing: false };
  } finally {
    try {
      if (temporary.exists) temporary.delete();
    } catch { /* the system empties the cache */ }
    const { [book.id]: _done, ...rest } = useServer.getState().downloading;
    set({ downloading: rest });
  }
}

const downloads = new Map<string, Promise<Book>>();

/** Returns the book with a local file, downloading it first if it is only on the server. */
export function ensureLocalBook(book: Book, onProgress?: (progress: number) => void): Promise<Book> {
  if (!book.remote) return Promise.resolve(book);
  let running = downloads.get(book.id);
  if (!running) {
    running = download(book).finally(() => downloads.delete(book.id));
    downloads.set(book.id, running);
  }
  if (!onProgress) return running;
  const stop = useServer.subscribe((state) => {
    if (state.downloading[book.id] !== undefined) onProgress(state.downloading[book.id]);
  });
  return running.finally(stop);
}
