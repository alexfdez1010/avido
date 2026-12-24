import { textOf } from './epub';
import { proxyGutenberg } from './gutenberg';
import { ApiError, readText } from './http';

const SITE = 'https://www.gutenberg.org';
const MAX_FEED_BYTES = 4 * 1024 * 1024;

export type FreeBook = { id: number; title: string; author?: string };

const readFeed = async (url: string) => readText(await proxyGutenberg(url), MAX_FEED_BYTES);

/** Same clean-up as src/lib/gutenberg.ts, so that a book gets the same name wherever it is added. */
const cleanTitle = (raw: string) => (raw.replace(/\s*\([^)]*\)\s*$/, '').split(/;\s|:\s/)[0] ?? raw).trim();

/** The most popular matches first, 25 at a time. */
export async function searchCatalog(search: string, language: string | undefined, page: number): Promise<{ books: FreeBook[]; more: boolean }> {
  const query = [search.trim(), language && `l.${language}`].filter(Boolean).join(' ');
  const start = page > 1 ? `&start_index=${(page - 1) * 25 + 1}` : '';
  const feed = await readFeed(`${SITE}/ebooks/search.opds/?sort_order=downloads${query ? `&query=${encodeURIComponent(query)}` : ''}${start}`);
  const books = [...feed.matchAll(/<entry>([^]*?)<\/entry>/g)].flatMap(([, entry = '']): FreeBook[] => {
    const id = /\/ebooks\/(\d+)\.opds$/.exec(textOf(entry, 'id') ?? '')?.[1];
    const title = cleanTitle(textOf(entry, 'title') ?? '');
    const author = textOf(entry, 'content');
    return id && title ? [{ id: Number(id), title, author: author && !/^\d+ downloads?$/.test(author) ? author : undefined }] : [];
  });
  return { books, more: /<link\b[^>]*\brel="next"/.test(feed) };
}

/** Title and author of one book. The feed of a book is called "Title by Author". */
export async function findFreeBook(id: number): Promise<FreeBook> {
  const name = textOf(await readFeed(`${SITE}/ebooks/${id}.opds`), 'title');
  if (!name) throw new ApiError('not_found');
  const at = name.lastIndexOf(' by ');
  return { id, title: cleanTitle(at > 0 ? name.slice(0, at) : name), author: at > 0 ? name.slice(at + 4).trim() : undefined };
}

export const downloadFreeBook = (id: number) => proxyGutenberg(`${SITE}/ebooks/${id}.epub3.images`);
