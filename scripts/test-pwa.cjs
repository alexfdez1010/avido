const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const { PACKAGES, REACT_NATIVE, resolveWebModule } = require('../src/platform/web-aliases.cjs');
const { NOT_PRECACHED, dist, root } = require('./build-pwa.cjs');

const text = (file) => readFileSync(path.join(root, file), 'utf8');
/** Values made inside a vm context have other prototypes, which strict equality rejects. */
const plain = (value) => JSON.parse(JSON.stringify(value));

function load(file, imports = {}, globals = {}) {
  const exports = {};
  const source = ts.transpileModule(text(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(source, { exports, Blob, TextDecoder, TextEncoder, Uint8Array, URL, console, setTimeout, clearTimeout, ...globals, require(id) {
    assert.ok(id in imports, `Unexpected import: ${id}`);
    return imports[id];
  } });
  return exports;
}

/** src/platform/idb.ts in memory. A transaction applies all of its changes, or none if one throws. */
function memoryStorage() {
  const stores = { files: new Map(), index: new Map(), kv: new Map() };
  const state = { stores, full: false, frozen: false, failure: undefined };
  const inFlight = new Set();
  return Object.assign(state, {
    idb: {
      isFrozen: () => state.frozen,
      async read(store, run) {
        const map = stores[store];
        return structuredClone(run({ get: (k) => map.get(k), getAll: () => [...map.values()], getAllKeys: () => [...map.keys()] }));
      },
      write(names, run) {
        const task = (async () => {
          await null;
          const changes = [];
          run({ objectStore(name) {
            assert.ok(names.includes(name), `${name} is not part of the transaction`);
            return {
              put: (value, key) => changes.push(() => stores[name].set(key, structuredClone(value))),
              delete: (key) => changes.push(() => stores[name].delete(key)),
              clear: () => changes.push(() => stores[name].clear()),
            };
          } });
          if (state.full) throw new Error('QuotaExceededError');
          changes.forEach((change) => change());
        })();
        inFlight.add(task);
        task.catch((error) => { state.failure = error; }).finally(() => inFlight.delete(task));
        return task;
      },
      async flushStorage() {
        await Promise.allSettled([...inFlight]);
        const { failure } = state;
        state.failure = undefined;
        if (failure) throw failure;
      },
    },
  });
}

test('manifest makes the app installable', () => {
  const manifest = JSON.parse(text('public/manifest.webmanifest'));
  assert.equal(manifest.name, 'Ávido');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.ok(manifest.lang && manifest.theme_color && manifest.background_color);
  for (const purpose of ['any', 'maskable']) for (const size of [192, 512]) {
    const icon = manifest.icons.find((i) => i.purpose === purpose && i.sizes === `${size}x${size}`);
    assert.ok(icon, `${purpose} ${size}`);
    const png = readFileSync(path.join(root, 'public', icon.src));
    assert.equal(png.toString('latin1', 1, 4), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size], icon.src);
  }
});

test('page template has the install tags and no inline script', () => {
  for (const file of ['public/index.html', 'public/paused.html']) {
    for (const [, attributes, body] of text(file).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      assert.match(attributes, /\bsrc="\//, file);
      assert.equal(body.trim(), '', file);
    }
    assert.doesNotMatch(text(file), /\son\w+="/, `${file} has an inline handler`);
  }
  const html = text('public/index.html');
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /viewport-fit=cover/);
  const icon = /rel="apple-touch-icon"[^>]*href="([^"]+)"/.exec(html)?.[1];
  assert.ok(icon && existsSync(path.join(root, 'public', icon)));
});

test('content policy is strict but reaches any server', () => {
  const headers = text('web/_headers');
  const policy = Object.fromEntries(/Content-Security-Policy: (.+)/.exec(headers)[1].split(';').map((part) => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources];
  }));
  assert.deepEqual(policy['default-src'], ["'none'"]);
  assert.deepEqual(policy['script-src'], ["'self'"]);
  assert.deepEqual(policy['worker-src'], ["'self'"]);
  assert.deepEqual(policy['frame-ancestors'], ["'none'"]);
  assert.deepEqual(policy['base-uri'], ["'none'"]);
  for (const source of ["'self'", 'https:', 'wss:', 'http://localhost:*', 'ws://localhost:*']) assert.ok(policy['connect-src'].includes(source), source);
  assert.ok(!policy['connect-src'].some((s) => s === 'http:' || s === 'ws:' || s === '*'));
  assert.ok(policy['img-src'].includes('blob:'));
});

test('hosting keeps hashed files and revalidates the rest', () => {
  const cache = {};
  let current;
  for (const line of text('web/_headers').split('\n')) {
    if (line.startsWith('/')) current = line.trim();
    else if (/Cache-Control:/.test(line)) cache[current] = line.split(':')[1].trim();
  }
  for (const route of ['/_expo/static/*', '/assets/m/*', '/pdfjs/*']) assert.match(cache[route], /immutable/, route);
  for (const route of ['/', '/index.html', '/sw.js', '/manifest.webmanifest']) assert.equal(cache[route], 'no-cache', route);
  for (const route of ['/es', '/es/', '/en', '/en/']) assert.match(text('web/_redirects'), new RegExp(`^${route} / 302$`, 'm'));
  assert.doesNotMatch(text('web/_redirects'), /privacy/);
});

test('web aliases exist and stay out of native', () => {
  for (const file of [...Object.values(PACKAGES), ...Object.values(REACT_NATIVE)]) assert.ok(existsSync(path.join(root, file)), file);
  assert.equal(resolveWebModule('expo-file-system', 'src/lib/library.ts'), 'src/platform/file-system.web.ts');
  assert.equal(resolveWebModule('./exports/Alert', 'node_modules/react-native-web/dist/index.js'), 'src/platform/alert.web.ts');
  assert.equal(resolveWebModule('react-native-web/dist/exports/BackHandler', 'src/app/a.tsx'), 'src/platform/back-handler.web.ts');
  assert.equal(resolveWebModule('./exports/View', 'node_modules/react-native-web/dist/index.js'), undefined);
  assert.equal(resolveWebModule('toString', 'src/a.ts'), undefined);
  const size = 'react-native-web/dist/exports/useWindowDimensions';
  assert.ok(resolveWebModule(size, 'src/app/(tabs)/index.tsx'));
  assert.equal(resolveWebModule(size, 'src/platform/window-dimensions.web.ts'), undefined);
  assert.equal(resolveWebModule(size, 'node_modules/some-library/index.js'), undefined);
  assert.match(text('metro.config.js'), /if \(platform === 'web'\) \{[\s\S]*resolveWebModule/);
});

test('file system keeps files across launches', async () => {
  const storage = memoryStorage();
  const start = async () => {
    const fs = load('src/platform/file-system.web.ts', { './idb': storage.idb });
    await fs.hydrateFileSystem();
    return fs;
  };
  const first = await start();
  const books = first.booksDirectory();
  assert.ok(books.exists && first.Paths.document.exists && first.Paths.cache.exists);
  const book = new first.File(books, 'Autor - Título 100%.txt');
  assert.equal(book.exists, false);
  book.write('Érase una vez');
  assert.ok(book.exists);
  assert.equal(book.size, 14);
  assert.equal(await book.text(), 'Érase una vez', 'readable before it reaches the disk');
  await first.flushFiles();

  const second = await start();
  const [again] = second.booksDirectory().list();
  assert.equal(again.name, 'Autor - Título 100%.txt');
  assert.equal(again.uri, book.uri);
  assert.equal(await new second.File(again.uri).text(), 'Érase una vez');
  assert.equal(again.extension, '.txt');
  assert.equal((await again.blob()).type, 'text/plain');

  const folder = new second.Directory(second.Paths.document, 'images');
  folder.create({ intermediates: true });
  new second.File(folder, 'a', 'b.png').write(new Uint8Array([1, 2, 3]));
  assert.throws(() => folder.create());
  assert.deepEqual(plain([...(await new second.File(folder, 'a', 'b.png').bytes())]), [1, 2, 3]);
  folder.delete();
  assert.equal(new second.File(folder, 'a', 'b.png').exists, false);
  again.delete();
  await second.flushFiles();
  assert.equal(storage.stores.files.size, 0);
  assert.throws(() => again.delete());
});

test('file system reports a full disk and stays inside its root', async () => {
  const storage = memoryStorage();
  const fs = load('src/platform/file-system.web.ts', { './idb': storage.idb });
  await fs.hydrateFileSystem();
  await fs.flushFiles();
  storage.full = true;
  const file = new fs.File(fs.booksDirectory(), 'big.epub');
  await assert.rejects(file.save(new Uint8Array(10)), /Quota/);
  assert.equal(file.exists, false, 'a file that did not fit is not listed');
  assert.throws(() => new fs.File('content://books/a.epub'), /not available/);
  assert.equal(new fs.File(fs.booksDirectory(), '../../../a').uri, 'file:///avido/a');
  await assert.rejects(fs.Directory.pickDirectoryAsync(), /cancel/);
});

test('key-value storage writes several keys at once or not at all', async () => {
  const storage = memoryStorage();
  const { default: AsyncStorage } = load('src/platform/async-storage.web.ts', { './idb': storage.idb, './file-system.web': { hydrateFileSystem: async () => {} } });
  assert.equal(await AsyncStorage.getItem('a'), null);
  await AsyncStorage.multiSet([['a', '1'], ['b', '2']]);
  assert.deepEqual(plain(await AsyncStorage.multiGet(['a', 'b', 'c'])), [['a', '1'], ['b', '2'], ['c', null]]);
  storage.full = true;
  await assert.rejects(AsyncStorage.multiSet([['a', 'x'], ['b', 'y']]));
  storage.full = false;
  assert.deepEqual(plain(await AsyncStorage.multiGet(['a', 'b'])), [['a', '1'], ['b', '2']]);
  await AsyncStorage.multiRemove(['a', 'b']);
  assert.deepEqual(plain(await AsyncStorage.getAllKeys()), []);
});

test('what a closing page did not finish writing is recovered at the next launch', async () => {
  const storage = memoryStorage();
  const kept = new Map();
  const listeners = {};
  const globals = {
    window: { addEventListener: (type, fn) => { listeners[type] = fn; } },
    localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) },
  };
  const start = () => load('src/platform/async-storage.web.ts', { './idb': storage.idb, './file-system.web': { hydrateFileSystem: async () => {} } }, globals).default;
  const first = start();
  await first.setItem('a', '1');
  const { write } = storage.idb;
  storage.idb.write = () => new Promise(() => {});
  void first.multiSet([['a', '2']]);
  assert.equal(kept.size, 0, 'only used when the page goes away');
  listeners.pagehide();
  void first.multiSet([['b', '3']]);
  storage.idb.write = write;
  const second = start();
  assert.deepEqual(plain(await second.multiGet(['a', 'b'])), [['a', '2'], ['b', '3']]);
  assert.equal(kept.size, 0);

  storage.idb.write = () => new Promise(() => {});
  storage.frozen = true;
  void second.setItem('a', 'old');
  listeners.pagehide();
  assert.equal(kept.size, 0, 'a paused tab keeps nothing');
});

/** web/sw.js with fake caches and network. */
function serviceWorker(precache, version = 'v2', network = async (p) => ({ body: p, type: p === '/' ? 'text/html' : 'text/javascript' })) {
  const stored = new Map();
  const listeners = {};
  const fetched = [];
  const nameOf = (r) => (typeof r === 'string' ? r : new URL(r.url).pathname);
  const open = async (name) => {
    if (!stored.has(name)) stored.set(name, new Map());
    const map = stored.get(name);
    return { put: async (k, v) => void map.set(nameOf(k), v), match: async (k) => map.get(nameOf(k))?.clone() };
  };
  const self = { location: { origin: 'https://avido.test' }, skipped: 0, addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting() { self.skipped++; } };
  const source = text('web/sw.js').replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache));
  vm.runInNewContext(source, { self, URL, Response, console, Promise,
    caches: { open, keys: async () => [...stored.keys()], delete: async (n) => stored.delete(n), match: async (k) => { for (const map of stored.values()) if (map.has(nameOf(k))) return map.get(nameOf(k)).clone(); } },
    fetch: async (r) => {
      fetched.push(nameOf(r));
      const { body, type, status = 200 } = await network(nameOf(r));
      return new Response(body, { status, headers: { 'content-type': type } });
    } });
  return { stored, fetched, self,
    async lifecycle(type) { let task; listeners[type]({ waitUntil: (p) => { task = p; } }); await task; },
    message: (data) => listeners.message({ data }),
    /** The answer of the worker, or undefined when it leaves the request to the browser. */
    async request(url, { mode = 'cors', method = 'GET', headers = {} } = {}) {
      let answer;
      listeners.fetch({ request: { url, mode, method, headers: new Headers(headers) }, respondWith: (p) => { answer = p; } });
      return answer && (await answer).text();
    } };
}

test('service worker serves the app offline and leaves the rest alone', async () => {
  let offline = false;
  const sw = serviceWorker(['/', '/paused', '/_expo/static/js/app.js'], 'v2', async (p) => {
    if (offline) throw new TypeError('offline');
    return { body: p, type: p === '/' || p === '/paused' ? 'text/html' : 'text/javascript' };
  });
  await sw.lifecycle('install');
  assert.equal(sw.self.skipped, 0, 'waits for the next launch');
  offline = true;
  const site = 'https://avido.test';
  for (const route of ['/', '/library', '/reader/abc']) assert.equal(await sw.request(site + route, { mode: 'navigate' }), '/', route);
  assert.equal(await sw.request(`${site}/paused`, { mode: 'navigate' }), '/paused');
  assert.equal(await sw.request(`${site}/_expo/static/js/app.js`), '/_expo/static/js/app.js');
  for (const route of ['/es/privacy/', '/en/privacy/', '/es/', '/v1/status']) assert.equal(await sw.request(site + route, { mode: 'navigate' }), undefined, route);
  assert.equal(await sw.request('https://server.test/v1/doc'), undefined, 'server');
  assert.equal(await sw.request('https://server.test/v1/live', { headers: { upgrade: 'websocket' } }), undefined, 'live channel');
  assert.equal(await sw.request('http://localhost:8787/v1/books/a'), undefined);
  assert.equal(await sw.request(`${site}/_expo/static/js/app.js`, { headers: { authorization: 'Bearer x' } }), undefined);
  assert.equal(await sw.request(`${site}/_expo/static/js/app.js`, { method: 'PUT' }), undefined);
  assert.deepEqual([...sw.stored.get('avido-app-v2').keys()].sort(), ['/', '/_expo/static/js/app.js', '/paused']);
});

test('service worker never keeps half a version', async () => {
  // The host answers a missing script with the app.
  const broken = serviceWorker(['/', '/_expo/static/js/gone.js'], 'v2', async () => ({ body: 'app', type: 'text/html' }));
  await assert.rejects(broken.lifecycle('install'), /Unexpected answer/);
  assert.equal(broken.stored.has('avido-app-v2'), false);

  const sw = serviceWorker(['/', '/_expo/static/js/same.js']);
  sw.stored.set('avido-app-v1', new Map([['/', new Response('old')], ['/_expo/static/js/same.js', new Response('same')]]));
  sw.stored.set('other', new Map());
  await sw.lifecycle('install');
  assert.deepEqual(sw.fetched, ['/'], 'unchanged files are not downloaded again');
  assert.ok(sw.stored.has('avido-app-v1'), 'the running version keeps its files');
  sw.message('activate');
  assert.equal(sw.self.skipped, 1);
  await sw.lifecycle('activate');
  assert.deepEqual([...sw.stored.keys()].sort(), ['avido-app-v2', 'other']);
});

test('precache leaves out hosting files, privacy pages and PDF extras', () => {
  for (const file of ['/sw.js', '/_headers', '/_redirects', '/index.html', '/es/privacy/index.html', '/assets/privacy.css', '/pdfjs/1.0.0/cmaps/a.bcmap']) assert.match(file, NOT_PRECACHED);
  for (const file of ['/manifest.webmanifest', '/icons/icon-192.png', '/assets/m/font.ttf', '/_expo/static/js/web/entry.js', '/pdfjs/1.0.0/pdf.min.mjs', '/pdfjs/1.0.0/pdf.worker.min.mjs', '/pdfjs/1.0.0/loader.mjs']) assert.doesNotMatch(file, NOT_PRECACHED);
});

test('built site is complete', { skip: !existsSync(path.join(dist, 'sw.js')) && 'run node scripts/build-pwa.cjs first' }, () => {
  const read = (file) => readFileSync(path.join(dist, file), 'utf8');
  const sw = read('sw.js');
  assert.doesNotMatch(sw, /__VERSION__|__PRECACHE__/);
  const precache = JSON.parse(/const PRECACHE = (\[[\s\S]*?\]);/.exec(sw)[1]);
  for (const file of precache) assert.ok(existsSync(path.join(dist, file === '/' ? 'index.html' : file === '/paused' ? 'paused.html' : file)), file);
  const html = read('index.html');
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length > 0);
  for (const [, attributes, body] of scripts) {
    assert.equal(body.trim(), '', 'the content policy blocks inline scripts');
    assert.ok(precache.includes(/src="([^"]+)"/.exec(attributes)[1]), attributes);
  }
  for (const language of ['es', 'en']) {
    const page = read(`${language}/privacy/index.html`);
    for (const [, link] of page.matchAll(/<(?:link|img)\b[^>]*?\b(?:href|src)="([^":]+)"/g)) {
      if (link.endsWith('/')) continue;
      const file = link.startsWith('/') ? path.join(dist, link) : path.join(dist, language, 'privacy', link);
      assert.ok(existsSync(file.split(/[?#]/)[0]), link);
    }
  }
});
