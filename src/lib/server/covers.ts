import { File } from 'expo-file-system';

import { bookDir } from '@/lib/paths';
import type { Book } from '@/lib/types';
import { useLibrary } from '@/store/library';

import { serverBookId } from './books';
import { serverFetch } from './client';
import { errorCode } from './error';
import { bookKey } from './merge';
import { writeFile } from './transfer';
import type { ServerBook } from './types';

const AT_ONCE = 4;
const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

/** Books that failed since the app started, so that each sync does not ask again. */
const failed = new Set<string>();

const lacksCover = (book: Book, files: Map<string, ServerBook>) =>
  book.format === 'epub' && book.metaLoaded && !book.coverUri && !book.noCover && !failed.has(book.id) && files.has(bookKey(book));

async function fetchCover(book: Book): Promise<Partial<Book>> {
  const res = await serverFetch(`/v1/books/${await serverBookId(book)}/cover`);
  if (res.status === 204) return { noCover: true };
  const extension = EXTENSIONS[res.headers.get('Content-Type') ?? ''];
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!extension || !bytes.byteLength) return { noCover: true };
  // The book may have been deleted meanwhile, and with it its folder.
  if (!useLibrary.getState().books[book.id]) return {};
  const file = new File(bookDir(book.id), `cover.${extension}`);
  if (file.exists) file.delete();
  file.create();
  await writeFile(file, bytes);
  return { coverUri: file.uri };
}

/** Keeps on this device the covers of the books that are only on the server. */
export async function syncCovers(files: Map<string, ServerBook>, alive: () => boolean): Promise<void> {
  const queue = Object.values(useLibrary.getState().books).filter((book) => lacksCover(book, files));
  while (queue.length && alive()) {
    const found = new Map<string, Partial<Book>>();
    let offline = false;
    await Promise.all(queue.splice(0, AT_ONCE).map(async (book) => {
      try {
        found.set(book.id, await fetchCover(book));
      } catch (error) {
        // An older server has no covers and answers 404. Without a connection, the next sync goes on.
        if (errorCode(error) === 'offline' || errorCode(error) === 'unauthorized') offline = true;
        else failed.add(book.id);
      }
    }));
    if (!alive()) return;
    // One change for the whole group, because each one stores the library.
    const books = { ...useLibrary.getState().books };
    for (const [id, patch] of found) if (books[id] && !books[id].coverUri) books[id] = { ...books[id], ...patch };
    if (found.size) useLibrary.setState({ books });
    if (offline) return;
  }
}
