import { File } from 'expo-file-system';

import { parseEpub } from './epub';
import { contentFile } from './paths';
import { parsePlainText, readTextFile } from './plaintext';
import { relocator } from './relocate';
import type { Book, BookContent } from './types';
import { CONTENT_VERSION } from './types';
import { tx } from '@/i18n';

const memory = new Map<string, BookContent>();

type Places = Pick<Book, 'location' | 'bookmarks'>;

/** `onMoved` gets the places of the book when a new version of the app reads its paragraphs differently. */
export async function loadContent(book: Book, onProgress?: (p: number) => void, onMoved?: (places: Places) => void): Promise<BookContent> {
  const hit = memory.get(book.id);
  if (hit) return hit;
  let previous: BookContent | undefined;
  const cache = contentFile(book.id);
  if (cache.exists) {
    try {
      const parsed = JSON.parse(await cache.text()) as BookContent;
      if (parsed.v === CONTENT_VERSION && parsed.chapters.length) {
        memory.set(book.id, parsed);
        return parsed;
      }
      previous = parsed;
    } catch {}
  }
  let content: BookContent;
  if (book.format === 'epub') content = await parseEpub(book.uri, book.id, onProgress);
  else content = parsePlainText(await readTextFile(book.uri), book.format === 'md', book.title);
  if (!content.chapters.length) throw new Error(tx('El libro está vacío o no se pudo leer.', 'The book is empty or could not be read.'));
  if (previous?.chapters?.length && (book.location || book.bookmarks?.length)) {
    const move = relocator(previous, content);
    onMoved?.({
      ...(book.location ? { location: move(book.location) } : {}),
      ...(book.bookmarks ? { bookmarks: book.bookmarks.map((b) => ({ ...b, ...move(b) })) } : {}),
    });
  }
  try {
    const out = new File(contentFile(book.id).uri);
    if (out.exists) out.delete();
    out.create();
    out.write(JSON.stringify(content));
  } catch {}
  memory.clear();
  memory.set(book.id, content);
  return content;
}
