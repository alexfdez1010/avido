// A server, several devices and a network that fail on demand, driven one step at a time.
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '../..');
const compiled = new Map();
function load(file, imports, globals = {}) {
  const names = ['exports', 'require', ...Object.keys(globals)];
  if (!compiled.has(file)) {
    compiled.set(file, new Function(...names, ts.transpileModule(readFileSync(path.join(root, file), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText));
  }
  const exports = {};
  compiled.get(file)(exports, (id) => {
    if (!(id in imports)) throw new Error(`Unexpected import in ${file}: ${id}`);
    return typeof imports[id] === 'function' && imports[id].lazy ? imports[id]() : imports[id];
  }, ...Object.values(globals));
  return exports;
}
const lazy = (get) => Object.assign(get, { lazy: true });
const sha = (value) => createHash('sha256').update(value).digest('hex');
const plain = (value) => JSON.parse(JSON.stringify(value));

const i18n = { isEs: false, lang: 'en', LOCALE: 'en-US', tx: (_es, en) => en, plural: () => '' };
const digest = { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digestStringAsync: async (_a, value) => sha(value) };
const goals = load('src/lib/daily-goals.ts', {});
const backup = load('src/lib/progress-backup.ts', { 'expo-crypto': digest, './daily-goals': goals });
const dates = load('src/lib/dates.ts', { '@/i18n': i18n });
const hash = load('src/lib/hash.ts', {});
const merge = load('src/lib/server/merge.ts', { '@/lib/dates': dates, '@/lib/progress-backup': backup });
const errors = load('src/lib/server/error.ts', {});
const documents = load('src/lib/server/document.ts', { '@/lib/progress-backup': backup, './error': errors });
const types = load('src/lib/server/types.ts', {});
const achievements = load('src/game/achievements.ts', { '@/i18n': i18n });

function random(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)], chance: (p) => next() < p };
}

const emptyGame = () => ({ xp: 0, days: {}, unlocked: {}, finished: [], freezes: 1, bestStreak: 0, goalsMet: 0, questsDone: 0, totalSec: 0, totalPages: 0, longestSession: 0, flags: {} });
const emptySettings = (name = '') => ({ name, dailyGoalMin: 20, yearlyGoal: 24, weeklyGoalsEnabled: false, weeklyGoalMin: null, mode: 'dark' });
const settle = () => new Promise((resolve) => setImmediate(resolve));

class World {
  constructor(seed = 1) {
    this.rand = random(seed);
    this.server = { doc: undefined, etag: undefined, files: new Map(), version: 0, puts: 0, conflicts: 0, history: [] };
    this.events = [];
    this.devices = [];
    this.clock = Date.UTC(2026, 9, 1, 12);
    this.ids = 0;
    /** Decides what happens to a request: 'ok', 'offline' before the server, or 'lost' after it. */
    this.network = () => 'ok';
  }
  now() { return ++this.clock; }
  uuid() { return `op-${++this.ids}`; }

  handle(method, url, headers, body) {
    const s = this.server;
    const { pathname } = new URL(url);
    const answer = (status, data, extra) => new Response(status === 204 || status === 304 ? null : typeof data === 'string' ? data : JSON.stringify(data), { status, headers: extra });
    if (pathname === '/') return answer(200, { name: 'avido-server', protocol: 1 });
    if (headers.get('Authorization') !== 'Bearer avido_secret') return answer(401, { error: 'unauthorized' });
    if (pathname === '/v1/status') return answer(200, { protocol: 1, books: 0, bytes: 0 });
    if (pathname === '/v1/books') return answer(200, { books: [...s.files.values()] });
    if (pathname.startsWith('/v1/books/') && method === 'DELETE') { s.files.delete(pathname.slice(10)); return answer(204); }
    if (pathname !== '/v1/state') return answer(404, { error: 'not_found' });
    if (method === 'GET') {
      if (!s.doc) return answer(404, { error: 'not_found' });
      if (headers.get('If-None-Match') === s.etag) return answer(304, null, { ETag: s.etag });
      return answer(200, s.doc, { ETag: s.etag });
    }
    if (headers.get('If-None-Match') === '*' ? s.doc : headers.get('If-Match') !== s.etag || !s.doc) { s.conflicts++; return answer(412, { error: 'conflict' }); }
    s.doc = body;
    s.etag = `"v${++s.version}"`;
    s.puts++;
    s.history.push(body);
    return answer(204, null, { ETag: s.etag });
  }

  device(options = {}) {
    const device = new Device(this, `device${this.devices.length}`, options);
    this.devices.push(device);
    device.boot();
    return device;
  }

  /** Runs one waiting step. Steps of the same queue keep their order. */
  async step(choose = () => 0) {
    const ready = this.events.filter((event, i) => !event.queue || this.events.findIndex((other) => other.queue === event.queue) === i);
    if (!ready.length) return false;
    const event = ready[choose(ready.length)];
    this.events.splice(this.events.indexOf(event), 1);
    event.run();
    await settle();
    return true;
  }
  async drain(choose) {
    await settle();
    for (let i = 0; i < 20000; i++) if (!(await this.step(choose))) return;
    throw new Error('The world never settles');
  }
}

class Device {
  constructor(world, name, { platform = 'web', game, books, settings } = {}) {
    Object.assign(this, { world, name, platform, disk: new Map(), online: true, ledger: [], boots: 0, tokens: { value: undefined } });
    this.initial = { game: game ?? emptyGame(), books: books ?? {}, settings: settings ?? emptySettings() };
  }

  boot() {
    const { world } = this;
    const process = { dead: false };
    this.process = process;
    this.boots++;
    const never = new Promise(() => {});
    const write = (pairs) => {
      const copy = pairs.map(([key, value]) => [key, value]);
      const seen = [...this.ledger];
      return new Promise((resolve, reject) => {
        world.events.push({ queue: this.name, device: this, kind: 'disk', run: () => {
          if (this.diskFull) return reject(new Error('disk full'));
          for (const [key, value] of copy) this.disk.set(key, value);
          for (const entry of seen) {
            if (copy.some(([key]) => key === 'avido.game')) entry.game = true;
            if (copy.some(([key]) => key === 'avido.library')) entry.library = true;
          }
          this.onDisk?.(copy);
          resolve();
        } });
      });
    };
    const storage = {
      multiSet: write,
      setItem: (key, value) => write([[key, value]]),
      multiGet: async (keys) => keys.map((key) => [key, this.disk.get(key) ?? null]),
    };
    const store = (key, initial, partialize = (s) => s) => {
      let state = { ...plain(initial), ...JSON.parse(this.disk.get(key) ?? '{"state":{}}').state };
      const listeners = new Set();
      return {
        getState: () => state,
        setState: (patch) => {
          const before = state;
          state = { ...state, ...patch };
          write([[key, JSON.stringify({ state: partialize(state), version: 1 })]]).catch(() => {});
          for (const listener of listeners) listener(state, before);
        },
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      };
    };
    const library = store('avido.library', { books: this.initial.books });
    const game = store('avido.game', this.initial.game);
    const settings = store('avido.settings', this.initial.settings);
    const server = store('avido.server', { deviceId: world.uuid(), status: 'off', downloading: {} }, ({ url, deviceId, lastSyncAt }) => ({ url, deviceId, lastSyncAt }));
    server.getState().set = (patch) => server.setState(patch);
    library.getState().updateBook = (id, patch) => {
      const { books } = library.getState();
      if (books[id]) library.setState({ books: { ...books, [id]: { ...books[id], ...patch } } });
    };

    const request = (url, init = {}) => {
      if (process.dead) return never;
      const method = init.method ?? 'GET';
      const headers = new Headers(init.headers);
      const fate = this.online ? world.network(this, method, url) : 'offline';
      return new Promise((resolve, reject) => {
        const answer = (run) => world.events.push({ device: this, kind: 'answer', run: () => { if (!process.dead) run(); } });
        // What was sent reaches the server even if the app dies.
        world.events.push({ kind: 'request', run: () => {
          if (fate === 'offline') return answer(() => reject(new TypeError('Network request failed')));
          const response = world.handle(method, url, headers, init.body);
          answer(() => (fate === 'lost' ? reject(new TypeError('Network request failed')) : resolve(response)));
        } });
      });
    };
    const fakeDate = Object.assign(function (...args) { return new Date(...args); }, { now: () => world.now(), UTC: Date.UTC, parse: Date.parse });
    const globals = { console: { ...console, warn: () => {} }, Date: fakeDate, setTimeout: () => 0, clearTimeout: () => {}, fetch: request };
    const token = {
      getToken: async () => this.tokens.value,
      setToken: async (value) => { this.tokens.value = value; },
      clearToken: async () => { this.tokens.value = undefined; },
    };
    class File { constructor(uri) { this.uri = uri; } get exists() { return false; } delete() {} }
    class Directory { constructor(...parts) { this.uri = parts.map((p) => p.uri ?? p).join('/'); } }
    const files = { File, Directory, Paths: { document: { uri: 'file:///app' }, cache: { uri: 'file:///cache' } } };
    const crypto = { ...digest, randomUUID: () => world.uuid() };
    const serverStore = { useServer: server };
    const m = {};
    m.client = load('src/lib/server/client.ts', { '@/store/server': serverStore, './token': token, './error': errors }, globals);
    m.state = load('src/lib/server/state.ts', { '@/platform/storage': { default: storage, __esModule: true }, 'expo-crypto': crypto, './merge': merge }, globals);
    const stores = { '@/store/game': { useGame: game }, '@/store/library': { useLibrary: library }, '@/store/settings': { useSettings: settings }, '@/store/server': serverStore };
    const appLibrary = { formatOf: (name) => name.split('.').pop(), titleFromFileName: (name) => ({ title: name }), scanLibrary: async () => {}, waitForLibraryScan: async () => {} };
    m.local = load('src/lib/server/local.ts', { ...stores, 'expo-file-system': files, 'react-native': { Platform: { OS: this.platform } }, '@/lib/hash': hash, '@/lib/library': appLibrary, '@/lib/paths': { clearBookCache() {} }, '@/lib/progress-backup': backup, './merge': merge, './state': m.state }, globals);
    m.books = load('src/lib/server/books.ts', { ...stores, 'expo-crypto': crypto, 'expo-file-system': files, '@/lib/library': appLibrary, '@/platform/ready': { booksDirectoryUri() {} }, './client': m.client, './document': documents, './error': errors, './local': m.local, './merge': merge, './state': m.state, './types': types,
      './transfer': { writeFile: async () => {}, receiveFile: async () => {}, sendFile: (_uri, fileName, { url }) => new Promise((resolve, reject) => {
        const fate = this.online ? world.network(this, 'PUT', url) : 'offline';
        world.events.push({ kind: 'request', run: () => {
          const id = url.split('/').pop();
          const book = Object.values(library.getState().books).find((b) => sha(`${b.fileName}:${b.size}`) === id);
          if (fate !== 'offline' && book) world.server.files.set(id, { id, fileName, size: book.size, uploadedAt: world.now() });
          if (!process.dead) (fate === 'ok' && book ? resolve() : reject(new errors.ServerError('offline')));
        } });
      }) } }, globals);
    m.engine = load('src/lib/server/engine.ts', { 'expo-crypto': crypto, 'react-native': { Platform: { OS: this.platform } }, '@/game/achievements': achievements, ...stores, './books': m.books, './client': m.client, './covers': { syncCovers: async () => {} }, './document': documents, './error': errors, './local': m.local, './merge': merge, './state': m.state, './token': token }, globals);
    m.import = load('src/lib/progress-import.ts', { '@/platform/storage': { default: storage, __esModule: true }, ...stores, './library': appLibrary, './progress-backup': backup, './server/state': m.state }, globals);
    Object.assign(this, { library, game, settings, serverStore: server, ...m });
    // As startAutoSync does.
    this.ready = m.state.loadSyncState().then(() => m.local.setOpenBook(undefined));
  }

  /** The system kills the app: what was not on disk yet is gone. */
  crash() {
    this.process.dead = true;
    this.world.events = this.world.events.filter((event) => event.device !== this);
    for (const entry of this.ledger) {
      if (!entry.game) entry.lostGame = true;
      if (!entry.library) entry.lostLibrary = true;
      entry.game = entry.library = true;
    }
    this.boot();
  }

  /** Same changes as the real stores make while reading. */
  read(day, sec, pages, bookId) {
    const g = this.game.getState();
    const d = g.days[day] ?? { sec: 0, pages: 0, xp: 0, sessions: 0, longest: 0, newBooks: 0, chapters: 0, quests: [] };
    const xp = sec / 10;
    this.ledger.push({ day, sec, pages, bookId });
    this.game.setState({
      days: { ...g.days, [day]: { ...d, sec: d.sec + sec, pages: d.pages + pages, xp: d.xp + xp, longest: Math.max(d.longest, sec), hours: { ...d.hours, 12: (d.hours?.[12] ?? 0) + sec } } },
      totalSec: g.totalSec + sec, totalPages: g.totalPages + pages, xp: g.xp + xp, longestSession: Math.max(g.longestSession, sec),
    });
    const book = this.library.getState().books[bookId];
    if (book) this.library.getState().updateBook(bookId, { readSeconds: book.readSeconds + sec, lastOpenedAt: this.world.now(), firstOpenedAt: book.firstOpenedAt ?? this.world.now(), progress: Math.min(1, book.progress + 0.01), maxProgress: Math.max(book.maxProgress, Math.min(1, book.progress + 0.01)), location: { chapter: 0, block: (book.location?.block ?? 0) + 1 } });
  }
  addBook(fileName, size, patch = {}) {
    const id = patch.id ?? sha(`${fileName}:${size}`);
    this.library.setState({ books: { ...this.library.getState().books, [id]: { id, uri: `content://${this.name}/${fileName}`, fileName, size, format: 'epub', title: fileName, hue: 0, addedAt: this.world.now(), progress: 0, maxProgress: 0, readSeconds: 0, metaLoaded: true, ...patch } } });
    return id;
  }
  deleteBook(id) {
    const { [id]: book, ...books } = this.library.getState().books;
    if (!book) return;
    this.library.setState({ books });
    this.state.noteDeleted(book).catch(() => {});
  }
  connect() { return this.engine.connectServer('https://books.example.org', 'avido_secret'); }
  sync() { return this.engine.syncNow(); }
  /** Progress as the document names it, without books that were deleted elsewhere. */
  view() {
    const local = this.local.localProgress();
    const { ids } = this.state.syncState();
    const view = plain(merge.renameBooks(local, ids));
    view.books = view.books.filter((b) => !this.state.isDeleted(merge.bookKey(b), b.addedAt)).sort((a, b) => (a.id < b.id ? -1 : 1));
    view.game.finished.sort((a, b) => (a.id < b.id ? -1 : 1));
    return { books: view.books, game: view.game, profile: view.profile };
  }
}

module.exports = { World, load, lazy, merge, backup, documents, errors, dates, i18n, random, plain, sha, settle, emptyGame, emptySettings };
