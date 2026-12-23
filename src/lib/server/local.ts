import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { hueFor } from '@/lib/hash';
import { formatOf, titleFromFileName } from '@/lib/library';
import { clearBookCache } from '@/lib/paths';
import { backupFromState, type BackupBook, type ProgressBackup } from '@/lib/progress-backup';
import type { Book } from '@/lib/types';
import { useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';
import { useSettings } from '@/store/settings';

import { bookKey, same, samePlace, type IdMap, type Place } from './merge';
import { saveSyncState, syncState, type SyncState } from './state';
import type { ServerBook } from './types';

/** Optional fields are listed too, so that applying a document can clear them. */
const PORTABLE = [
  'fileName', 'size', 'format', 'title', 'author', 'addedAt', 'firstOpenedAt', 'lastOpenedAt', 'finishedAt', 'progress', 'maxProgress',
  'location', 'bookmarks', 'pdfPage', 'pdfPages', 'totalChars', 'readSeconds', 'readPages',
] as const satisfies readonly (keyof BackupBook)[];

const placeOf = ({ progress, location, pdfPage }: Place): Place => ({ progress, location, pdfPage });

let openBook: string | undefined;
let applying = false;

/** True while the stores change because of a sync and not because of the reader. */
export const isApplying = () => applying;

/** Local copies made outside the reader's folder, so they are never shown as originals. */
export function privateBooksDir(): Directory {
  return new Directory(Paths.document, 'downloads');
}

export const isPrivateCopy = (uri: string) => !!uri && uri.startsWith(privateBooksDir().uri.replace(/\/*$/, '/'));

/** Progress of this device, with its own ids. */
export function localProgress(): ProgressBackup {
  const { held } = syncState();
  const books = Object.values(useLibrary.getState().books).map((book) => {
    // Still on the page shown before another device moved on: that device's place stands.
    const hold = held[book.id];
    return hold && samePlace(book, hold.shown) ? { ...book, ...hold.elsewhere } : book;
  });
  return backupFromState(Object.fromEntries(books.map((book) => [book.id, book])), useGame.getState(), useSettings.getState());
}

const portable = (progress: ProgressBackup): [string, string][] => [
  ['avido.game', JSON.stringify({ state: progress.game, version: 1 })],
  ['avido.settings', JSON.stringify({ state: { ...useSettings.getState(), ...progress.profile }, version: 1 })],
];

type Built = { books: Record<string, Book>; ids: IdMap; held: SyncState['held']; removed: Book[] };

function buildLibrary(result: ProgressBackup, ids: IdMap): Built {
  const current = useLibrary.getState().books;
  const localIds = new Map(Object.entries(ids).map(([local, doc]) => [doc, local]));
  const known = new Map(Object.entries(current));
  const books: Record<string, Book> = {};
  const nextIds: IdMap = {};
  const held: SyncState['held'] = {};
  for (const doc of result.books) {
    let id = localIds.get(doc.id);
    let entry = id === undefined ? undefined : known.get(id);
    if (!entry && (id === undefined || books[id])) {
      id = doc.id;
      while (known.has(id) || books[id]) id += '~';
    }
    const here = !!entry?.uri && !entry.missing;
    entry ??= { ...doc, id: id!, uri: '', hue: hueFor(doc.title), metaLoaded: true };
    const next: Book = { ...entry };
    for (const field of PORTABLE) (next as Record<string, unknown>)[field] = doc[field];
    if (id === openBook && !samePlace(entry, doc)) {
      // Never move the page under the reader. The screen offers to go there instead.
      Object.assign(next, placeOf(entry));
      held[id!] = { shown: placeOf(entry), elsewhere: placeOf(doc) };
    }
    if (!here) {
      // `refreshAvailability` corrects this with the list of files.
      const remote = entry.remote || !entry.missing;
      Object.assign(next, { uri: '', remote, missing: !remote });
    }
    books[id!] = same(entry, next) && current[id!] ? current[id!] : next;
    nextIds[id!] = doc.id;
  }
  const removed: Book[] = [];
  for (const [id, entry] of known) {
    if (books[id]) continue;
    // Deleted on another device. An original in the reader's folder is theirs to delete.
    if (Platform.OS !== 'web' && entry.uri && !entry.missing && !isPrivateCopy(entry.uri)) books[id] = entry;
    else removed.push(entry);
    if (ids[id]) nextIds[id] = ids[id];
  }
  for (const entry of result.game.finished) {
    const id = localIds.get(entry.id) ?? entry.id;
    nextIds[id] ??= entry.id;
  }
  return { books, ids: nextIds, held, removed };
}

function deleteCopies(books: Book[]) {
  for (const book of books) {
    try {
      const file = book.uri ? new File(book.uri) : undefined;
      if (file?.exists) file.delete();
      clearBookCache(book.id);
    } catch (error) {
      console.warn('Could not remove a local copy', error);
    }
  }
}

/**
 * Shows a merged document in the app and stores it together with the new sync state.
 *
 * `result` already includes everything read up to this call. It must be computed and applied
 * without awaiting in between. The memory changes at once, so reading can go on meanwhile.
 */
export function applyProgress(result: ProgressBackup, ids: IdMap, patch: Partial<SyncState>): Promise<void> {
  const built = buildLibrary(result, ids);
  const localIds = new Map(Object.entries(built.ids).map(([local, doc]) => [doc, local]));
  const game = { ...result.game, lastReconciled: result.game.lastReconciled, finished: result.game.finished.map((entry) => ({ ...entry, id: localIds.get(entry.id) ?? entry.id })) };
  const current = localProgress();
  const library = useLibrary.getState();
  const libraryChanged = !same(library.books, built.books);
  const gameChanged = !same(current.game, game);
  const profileChanged = !same(current.profile, result.profile);

  const extra: [string, string][] = libraryChanged || gameChanged || profileChanged
    ? [['avido.library', JSON.stringify({ state: { ...library, books: built.books }, version: 1 })], ...portable({ ...result, game })]
    : [];
  const stored = saveSyncState({ ...patch, ids: built.ids, held: built.held }, extra);
  applying = true;
  try {
    // Queued after the transaction above, so these writes can only repeat its content.
    if (libraryChanged) useLibrary.setState({ books: built.books });
    if (gameChanged) useGame.setState(game);
    if (profileChanged) useSettings.setState(result.profile);
    useServer.getState().set({ elsewhere: openBook ? built.held[openBook]?.elsewhere : undefined });
  } finally {
    applying = false;
  }
  return stored.then(() => deleteCopies(built.removed));
}

/**
 * Tells books that can be downloaded from those found nowhere, and lists files that the
 * document does not mention. Returns whether there are such files, which are a change to sync.
 */
export function refreshAvailability(files: Map<string, ServerBook>): boolean {
  const current = useLibrary.getState().books;
  const next = { ...current };
  const listed = new Set<string>();
  let changed = false;
  for (const [id, book] of Object.entries(current)) {
    listed.add(bookKey(book));
    if (book.uri && !book.missing) continue;
    const remote = files.has(bookKey(book));
    if (!!book.remote === remote && !!book.missing === !remote && !book.uri) continue;
    next[id] = { ...book, uri: '', remote, missing: !remote };
    changed = true;
  }
  const { tombstones, deleted } = syncState();
  let added = false;
  for (const [key, file] of files) {
    const format = formatOf(file.fileName);
    // A deleted book can still have its file for a moment.
    if (listed.has(key) || !format || tombstones[key] !== undefined || deleted[key] !== undefined || next[file.id]) continue;
    const { title, author } = titleFromFileName(file.fileName);
    next[file.id] = {
      id: file.id, uri: '', remote: true, fileName: file.fileName, size: file.size, format, title, author, hue: hueFor(title),
      addedAt: file.uploadedAt, progress: 0, maxProgress: 0, readSeconds: 0, metaLoaded: true,
    };
    added = true;
  }
  if (!changed && !added) return false;
  applying = true;
  try {
    useLibrary.setState({ books: next });
  } finally {
    applying = false;
  }
  return added;
}

/** Marks the book on screen. Closing it adopts the place reached on another device, if any. */
export function setOpenBook(id: string | undefined): void {
  const { held } = syncState();
  openBook = id;
  useServer.getState().set({ elsewhere: undefined });
  if (!Object.keys(held).length) return;
  const { books } = useLibrary.getState();
  const next = { ...books };
  for (const [book, hold] of Object.entries(held)) {
    if (next[book] && samePlace(next[book], hold.shown)) next[book] = { ...next[book], ...hold.elsewhere };
  }
  saveSyncState({ held: {} }, [['avido.library', JSON.stringify({ state: { ...useLibrary.getState(), books: next }, version: 1 })]]).catch(console.warn);
  applying = true;
  try {
    useLibrary.setState({ books: next });
  } finally {
    applying = false;
  }
}
