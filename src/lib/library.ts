import { Directory, File, Paths } from 'expo-file-system';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';

import { showAlert } from '@/platform/alert';
import { useLibrary, useScan } from '@/store/library';
import { useServer } from '@/store/server';

import { readEpubMeta } from './epub';
import { clearBookCache } from './paths';
import { hashString, hueFor } from './hash';
import { noteDeleted } from './server/state';
import type { Book, BookFormat } from './types';
import { tx } from '@/i18n';

const EXT: Record<string, BookFormat> = { epub: 'epub', pdf: 'pdf', txt: 'txt', md: 'md', markdown: 'md' };

export function formatOf(name: string): BookFormat | undefined {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return EXT[ext];
}

export function titleFromFileName(name: string): { title: string; author?: string } {
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch { /* a plain name with a percent sign */ }
  const base = decoded.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = base.split(/\s+-\s+/);
  if (parts.length === 2) {
    const [a, b] = parts;
    return a.split(' ').length <= 4 ? { author: a, title: b } : { title: a, author: b };
  }
  return { title: base };
}

const MAX_SCAN_DEPTH = 8;

function collect(dir: Directory, depth: number, out: File[]) {
  let entries: (Directory | File)[] = [];
  try {
    entries = dir.list();
  } catch {
    if (depth === 0) throw new Error('Books folder is no longer accessible');
    return;
  }
  for (const e of entries) {
    if (e instanceof Directory) {
      if (depth < MAX_SCAN_DEPTH && !e.name.startsWith('.')) collect(e, depth + 1, out);
    } else if (formatOf(e.name ?? '')) {
      out.push(e);
    }
  }
}

export type PickResult = 'ok' | 'cancelled' | 'failed';

export function folderNameOf(uri: string): string {
  const decoded = decodeURIComponent(uri);
  return decoded.split(/[:/]/).filter(Boolean).pop() ?? tx('Libros', 'Books');
}

export function setBooksFolder(uri: string, name?: string) {
  useLibrary.getState().setFolder(uri, name ?? folderNameOf(uri));
  scanLibrary().catch(() => {});
}

export async function pickFolder(): Promise<PickResult> {
  let dir: Directory | null;
  try {
    dir = await Directory.pickDirectoryAsync(useLibrary.getState().folderUri);
  } catch (e) {
    const cancelled = e instanceof Error && /cancel/i.test(e.message);
    if (!cancelled) {
      console.warn('Folder picker failed', e);
      showAlert(
        tx('No se pudo abrir la carpeta', 'Could not open the folder'),
        tx('Vuelve a intentarlo y elige una carpeta con el selector del sistema. Solo se necesita acceso a esa carpeta.', 'Try again and choose a folder with the system picker. Only that folder needs access.')
      );
    }
    return cancelled ? 'cancelled' : 'failed';
  }
  if (!dir) return 'cancelled';
  setBooksFolder(dir.uri, folderNameOf(dir.uri) || dir.name);
  return 'ok';
}

/** Downloaded into the app because there was no folder to use. The scan does not visit it. */
function isPrivateCopy(book: Book): boolean {
  if (!book.uri || !book.uri.startsWith(`${Paths.document.uri.replace(/\/*$/, '')}/downloads/`)) return false;
  return new File(book.uri).exists;
}

let scanPromise: Promise<void> | null = null;

export function waitForLibraryScan(): Promise<void> {
  return scanPromise ?? Promise.resolve();
}

export function scanLibrary(): Promise<void> {
  if (!scanPromise) scanPromise = (async () => {
    let folder: string | undefined;
    do {
      folder = useLibrary.getState().folderUri;
      await doScan();
    } while (folder !== useLibrary.getState().folderUri);
  })().finally(() => (scanPromise = null));
  return scanPromise;
}

async function doScan() {
  const { folderUri, books: prev, replaceBooks } = useLibrary.getState();
  const scan = useScan.getState();
  // Without a folder there can still be books downloaded from the server.
  if (!folderUri) return readCovers();
  scan.set({ scanning: true, progress: 0, message: tx('Buscando libros…', 'Looking for books…') });
  try {
    const files: File[] = [];
    collect(new Directory(folderUri), 0, files);
    const next: Record<string, Book> = {};
    for (const b of Object.values(prev)) {
      if (b.remote || isPrivateCopy(b)) next[b.id] = b;
      else if (b.firstOpenedAt || b.finishedAt || b.progress || b.readSeconds || b.missing) next[b.id] = { ...b, missing: true };
    }
    const prevByUri = new Map(Object.values(prev).map((b) => [b.uri, b]));
    const restoredByFile = new Map<string, Book[]>();
    for (const b of Object.values(prev)) {
      if (!b.uri) {
        const key = `${b.fileName}:${b.size}`;
        restoredByFile.set(key, [...(restoredByFile.get(key) ?? []), b]);
      }
    }
    const foundUris = new Set(files.map((f) => f.uri));
    const claimed = new Set<string>();
    for (const f of files) {
      const name = f.name ?? f.uri;
      const format = formatOf(name)!;
      const size = f.size ?? 0;
      const fileId = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `${name}:${size}`);
      // Keep legacy IDs so reader caches and finished-book references remain valid.
      const moved = prev[fileId] ?? prev[hashString(`${name}:${size}`)];
      const restored = restoredByFile.get(`${name}:${size}`) ?? [];
      const old =
        prevByUri.get(f.uri) ??
        (moved && moved.fileName === name && moved.size === size && !foundUris.has(moved.uri) && !claimed.has(moved.id) ? moved : undefined) ??
        (restored.length === 1 && !claimed.has(restored[0].id) ? restored[0] : undefined);
      if (old) claimed.add(old.id);
      const taken = (k: string) => next[k] && next[k].uri !== (old?.uri ?? f.uri);
      let id = old?.id ?? fileId;
      if (taken(id)) {
        id = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `${f.uri}:${size}`);
        while (taken(id)) id += '~';
      }
      const guess = titleFromFileName(name);
      next[id] = old
        ? { ...old, uri: f.uri, fileName: name, missing: false, ...(old.remote ? { remote: false, metaLoaded: format !== 'epub' } : {}) }
        : {
            id,
            uri: f.uri,
            fileName: name,
            format,
            size,
            title: guess.title,
            author: guess.author,
            hue: hueFor(guess.title),
            addedAt: Date.now(),
            progress: 0,
            maxProgress: 0,
            readSeconds: 0,
            metaLoaded: format !== 'epub',
          };
    }
    if (useLibrary.getState().folderUri !== folderUri) return;
    // Hashing yields to the reader; retain progress saved while the scan ran.
    const latest = useLibrary.getState().books;
    for (const [id, book] of Object.entries(next)) {
      if (prev[id] && !latest[id]) { delete next[id]; continue; }
      if (!latest[id]) continue;
      // Downloaded while the scan ran, so the scan did not see the file.
      if (latest[id].uri && latest[id].uri !== prev[id]?.uri && !foundUris.has(book.uri)) next[id] = latest[id];
      else next[id] = { ...latest[id], uri: book.uri, fileName: book.fileName, missing: book.missing, remote: book.remote, ...(prev[id]?.remote && !book.remote ? { metaLoaded: book.metaLoaded } : {}) };
    }
    // Added by a sync while the scan ran.
    for (const [id, book] of Object.entries(latest)) if (!prev[id] && !next[id]) next[id] = book;
    replaceBooks(next);
    await readCovers();
  } finally {
    scan.set({ scanning: false, progress: 1, message: undefined });
  }
}

async function readCovers() {
  const pending = Object.values(useLibrary.getState().books).filter((b) => !b.metaLoaded && !b.missing && !b.remote);
  const scan = useScan.getState();
  try {
    for (let i = 0; i < pending.length; i++) {
      const b = pending[i];
      scan.set({ scanning: true, progress: (i + 1) / pending.length, message: `${tx('Leyendo portadas', 'Reading covers')} · ${i + 1}/${pending.length}` });
      try {
        const meta = await readEpubMeta(b.uri, b.id);
        useLibrary.getState().updateBook(b.id, {
          title: meta.title?.trim() || b.title,
          author: meta.author?.trim() || b.author,
          coverUri: meta.coverUri,
          hue: hueFor(meta.title || b.title),
          metaLoaded: true,
        });
      } catch (e) {
        useLibrary.getState().updateBook(b.id, { metaLoaded: true, error: String(e) });
      }
      await new Promise((r) => setTimeout(r, 0));
    }
  } finally {
    if (pending.length) scan.set({ scanning: false, progress: 1, message: undefined });
  }
}

/** Deletes the file and the entry. With a server, the other devices and the server follow. */
export function deleteBook(book: Book): boolean {
  try {
    const file = book.uri ? new File(book.uri) : undefined;
    if (file?.exists) file.delete();
  } catch (e) {
    if (!book.missing) {
      console.warn('Delete failed', e);
      return false;
    }
  }
  clearBookCache(book.id);
  useLibrary.getState().removeBook(book.id);
  if (useServer.getState().url) noteDeleted(book).catch(console.warn);
  return true;
}
