import { flushStorage, read, write } from './idb';

/**
 * Web implementation of the part of expo-file-system that the app uses, on IndexedDB.
 *
 * The native API is synchronous, so an index with the name, size and date of every file lives in
 * memory (loaded by `hydrateFileSystem` before the app starts) and only the contents are read
 * asynchronously. Writes update the index at once and reach the disk in order, file and index in
 * the same transaction. `flushFiles` waits for them and reports failures such as a full disk.
 */
const ROOT = 'file:///avido';

type Entry = { dir: true; mtime: number } | { dir?: false; size: number; mtime: number; type?: string };

/** Decoded paths, such as `/books/Author - Title.epub`. */
let index = new Map<string, Entry>();
/** Contents written but not yet on disk, so a read right after a write works. */
const pending = new Map<string, Uint8Array<ArrayBuffer>>();
const changeListeners = new Set<(path: string) => void>();

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp',
  epub: 'application/epub+zip', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', markdown: 'text/markdown', json: 'application/json',
};

function toPath(uri: string): string {
  if (!uri.startsWith(ROOT)) throw new Error('This location is not available on the web');
  return normalize(uri.slice(ROOT.length).split('/').map(decodeURIComponent).join('/'));
}

function toUri(path: string): string {
  return ROOT + path.split('/').map(encodeURIComponent).join('/');
}

function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return `/${out.join('/')}`;
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/')) || '/';
}

function join(parts: (string | File | Directory)[]): string {
  const [first, ...rest] = parts;
  const base = typeof first === 'string' ? toPath(first) : first.path;
  return normalize([base, ...rest.map((p) => (typeof p === 'string' ? p : p.path))].join('/'));
}

function childrenOf(path: string): string[] {
  const prefix = path === '/' ? '/' : `${path}/`;
  return [...index.keys()].filter((p) => p !== path && p.startsWith(prefix));
}

function changed(path: string) {
  changeListeners.forEach((listener) => listener(path));
}

function makeDirectories(path: string) {
  const missing: string[] = [];
  for (let p = path; p !== '/' && !index.has(p); p = parentOf(p)) missing.push(p);
  if (!missing.length) return;
  const entry: Entry = { dir: true, mtime: Date.now() };
  for (const p of missing) index.set(p, entry);
  write(['index'], (tx) => missing.forEach((p) => tx.objectStore('index').put(entry, p))).catch(() => {});
}

function store(path: string, data: Uint8Array, type?: string): Promise<void> {
  // A copy, because the caller may reuse its buffer and views would store the whole of it.
  const bytes = new Uint8Array(data);
  const entry: Entry = { size: bytes.byteLength, mtime: Date.now(), ...(type ? { type } : {}) };
  index.set(path, entry);
  pending.set(path, bytes);
  changed(path);
  const done = write(['files', 'index'], (tx) => {
    // ArrayBuffer and not Blob: WebKit has lost blobs kept in IndexedDB.
    tx.objectStore('files').put(bytes.buffer, path);
    tx.objectStore('index').put(entry, path);
  });
  const settle = () => {
    if (pending.get(path) === bytes) pending.delete(path);
  };
  return done.then(settle, (error) => {
    settle();
    // The index must not promise a file that never reached the disk.
    if (index.get(path) === entry) index.delete(path);
    throw error;
  });
}

function remove(paths: string[]) {
  for (const path of paths) {
    index.delete(path);
    pending.delete(path);
    changed(path);
  }
  write(['files', 'index'], (tx) => {
    for (const path of paths) {
      tx.objectStore('files').delete(path);
      tx.objectStore('index').delete(path);
    }
  }).catch(() => {});
}

async function contents(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const waiting = pending.get(path);
  if (waiting) return new Uint8Array(waiting);
  const entry = index.get(path);
  if (!entry || entry.dir) throw new Error(`File not found: ${path}`);
  if (entry.size === 0) return new Uint8Array();
  const buffer = await read<ArrayBuffer | undefined>('files', (s) => s.get(path));
  if (!buffer) throw new Error(`File not found: ${path}`);
  return new Uint8Array(buffer);
}

class Node {
  readonly path: string;
  constructor(...parts: (string | File | Directory)[]) {
    this.path = join(parts);
  }
  get uri(): string {
    return toUri(this.path);
  }
  get name(): string {
    return this.path.slice(this.path.lastIndexOf('/') + 1);
  }
  get parentDirectory(): Directory {
    return new Directory(toUri(parentOf(this.path)));
  }
  toString(): string {
    return this.uri;
  }
}

type CreateOptions = { intermediates?: boolean; overwrite?: boolean; idempotent?: boolean };

export class File extends Node {
  get exists(): boolean {
    const entry = index.get(this.path);
    return !!entry && !entry.dir;
  }
  get size(): number {
    const entry = index.get(this.path);
    return entry && !entry.dir ? entry.size : 0;
  }
  get extension(): string {
    const dot = this.name.lastIndexOf('.');
    return dot > 0 ? this.name.slice(dot) : '';
  }
  get type(): string {
    const entry = index.get(this.path);
    return (entry && !entry.dir && entry.type) || TYPES[this.extension.slice(1).toLowerCase()] || '';
  }
  get modificationTime(): number | null {
    return index.get(this.path)?.mtime ?? null;
  }
  get lastModified(): number | null {
    return this.modificationTime;
  }
  create(options: CreateOptions = {}): void {
    if (index.has(this.path) && !options.overwrite) throw new Error(`File already exists: ${this.name}`);
    const parent = parentOf(this.path);
    if (options.intermediates) makeDirectories(parent);
    else if (parent !== '/' && !index.has(parent)) throw new Error(`Directory not found: ${parent}`);
    store(this.path, new Uint8Array()).catch(() => {});
  }
  write(content: string | Uint8Array, options: { append?: boolean } = {}): void {
    this.save(content, options).catch(() => {});
  }
  /** Web only: like `write`, but resolves once the contents are on disk and rejects if they do not fit. */
  save(content: string | Uint8Array, options: { append?: boolean } = {}): Promise<void> {
    if (options.append) throw new Error('Appending is not supported on the web');
    makeDirectories(parentOf(this.path));
    return store(this.path, typeof content === 'string' ? new TextEncoder().encode(content) : content);
  }
  async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    return contents(this.path);
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    return (await contents(this.path)).buffer;
  }
  async text(): Promise<string> {
    return new TextDecoder().decode(await contents(this.path));
  }
  /** Web only: contents as a Blob, for uploads and object URLs. */
  async blob(): Promise<Blob> {
    return new Blob([await contents(this.path)], { type: this.type });
  }
  delete(): void {
    if (!this.exists) throw new Error(`File not found: ${this.name}`);
    remove([this.path]);
  }
  async copy(destination: File | Directory): Promise<void> {
    await target(this, destination).save(await this.bytes());
  }
  async move(destination: File | Directory): Promise<void> {
    await this.copy(destination);
    if (target(this, destination).path !== this.path) this.delete();
  }
  static async downloadFileAsync(url: string, destination: File | Directory, options: { headers?: Record<string, string> } = {}): Promise<File> {
    const response = await fetch(url, { headers: options.headers });
    if (!response.ok) throw new Error(`Download failed with ${response.status}`);
    const out = destination instanceof Directory ? new File(destination, decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download')) : destination;
    await out.save(new Uint8Array(await response.arrayBuffer()));
    return out;
  }
}

function target(source: File, destination: File | Directory): File {
  return destination instanceof Directory ? new File(destination, source.name) : destination;
}

export class Directory extends Node {
  get exists(): boolean {
    return this.path === '/' || !!index.get(this.path)?.dir;
  }
  get size(): number | null {
    return childrenOf(this.path).reduce((sum, p) => {
      const entry = index.get(p);
      return sum + (entry && !entry.dir ? entry.size : 0);
    }, 0);
  }
  create(options: CreateOptions = {}): void {
    if (this.exists && !options.idempotent && !options.overwrite) throw new Error(`Directory already exists: ${this.name}`);
    const parent = parentOf(this.path);
    if (!options.intermediates && parent !== '/' && !index.has(parent)) throw new Error(`Directory not found: ${parent}`);
    makeDirectories(this.path);
  }
  createFile(name: string, _mimeType?: string | null): File {
    const file = new File(this, name);
    file.create({ intermediates: true });
    return file;
  }
  createDirectory(name: string): Directory {
    const directory = new Directory(this, name);
    directory.create({ intermediates: true, idempotent: true });
    return directory;
  }
  list(): (File | Directory)[] {
    if (!this.exists) throw new Error(`Directory not found: ${this.name}`);
    return childrenOf(this.path)
      .filter((p) => parentOf(p) === this.path)
      .map((p) => (index.get(p)?.dir ? new Directory(toUri(p)) : new File(toUri(p))));
  }
  delete(): void {
    if (!this.exists) throw new Error(`Directory not found: ${this.name}`);
    remove([...childrenOf(this.path), this.path]);
  }
  static async pickDirectoryAsync(): Promise<Directory> {
    throw new Error('Folder selection was cancelled: browsers cannot keep access to a folder');
  }
}

export class Paths {
  static get document(): Directory {
    return new Directory(`${ROOT}/document`);
  }
  static get cache(): Directory {
    return new Directory(`${ROOT}/cache`);
  }
  static get bundle(): Directory {
    return new Directory(`${ROOT}/bundle`);
  }
}

/** Fixed folder where the web app keeps the original books. It exists from the first launch. */
export function booksDirectory(): Directory {
  return new Directory(`${ROOT}/books`);
}

let hydrating: Promise<void> | null = null;

/** Loads the index once. The synchronous methods only make sense after it. */
export function hydrateFileSystem(): Promise<void> {
  hydrating ??= loadIndex().catch((error) => {
    hydrating = null;
    throw error;
  });
  return hydrating;
}

async function loadIndex(): Promise<void> {
  const [keys, entries] = await Promise.all([
    read('index', (s) => s.getAllKeys()),
    read<Entry[]>('index', (s) => s.getAll()),
  ]);
  index = new Map(keys.map((key, i) => [String(key), entries[i]]));
  for (const dir of [Paths.document, Paths.cache, booksDirectory()]) makeDirectories(dir.path);
}

/** Resolves when all files written so far are on disk. */
export function flushFiles(): Promise<void> {
  return flushStorage();
}

/** Calls the listener with the URI of every file that is written or deleted. */
export function onFileChange(listener: (uri: string) => void): () => void {
  const wrapped = (path: string) => listener(toUri(path));
  changeListeners.add(wrapped);
  return () => changeListeners.delete(wrapped);
}
