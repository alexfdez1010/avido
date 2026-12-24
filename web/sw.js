/* Template of the service worker. scripts/build-pwa.cjs fills in the version and the file list. */
const VERSION = '__VERSION__';
/** Everything needed to start and read offline. Installed whole or not at all. */
const PRECACHE = __PRECACHE__;

const PREFIX = 'avido-app-';
const CACHE = PREFIX + VERSION;
const files = new Set(PRECACHE);
/** Names with a hash or a version never change, so an earlier build's copy is as good as a new one. */
const IMMUTABLE = /^\/(_expo\/static|assets\/m|pdfjs)\//;
/** Paths the app does not answer: old addresses that redirect, and the server. */
const OUTSIDE = /^\/(es|en|v1)(\/|$)/;

async function copy(cache, path) {
  if (IMMUTABLE.test(path)) {
    const known = await caches.match(path);
    if (known) return cache.put(path, known);
  }
  const response = await fetch(path, { cache: 'reload', credentials: 'omit' });
  const type = response.headers.get('content-type') || '';
  // The host answers unknown paths with the app itself, which must not pass for a script or a font.
  if (!response.ok || (type.includes('text/html') && path !== '/' && path !== '/paused')) throw new Error('Unexpected answer for ' + path);
  // A new response, because browsers refuse to open a page from one that was redirected.
  await cache.put(path, new Response(await response.blob(), { status: 200, headers: response.headers }));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await Promise.all(PRECACHE.map((path) => copy(cache, path)));
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  })());
});

// Sent by the app when it starts, never in the middle of a session.
self.addEventListener('message', (event) => {
  if (event.data === 'activate') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  // The reader's server is another origin: its answers and the token never touch this cache.
  if (request.method !== 'GET' || url.origin !== self.location.origin || OUTSIDE.test(url.pathname) || request.headers.has('authorization')) return;

  if (request.mode === 'navigate') {
    if (/\.\w+$/.test(url.pathname)) return;
    const page = url.pathname === '/paused' ? '/paused' : '/';
    event.respondWith(serve(page, request));
  } else if (files.has(url.pathname)) {
    event.respondWith(serve(url.pathname, request));
  } else if (url.pathname.startsWith('/pdfjs/')) {
    event.respondWith(serve(url.pathname, request, true));
  }
});

async function serve(path, request, keep) {
  const cache = await caches.open(CACHE);
  const known = await cache.match(path);
  if (known) return known;
  const response = await fetch(request);
  const html = (response.headers.get('content-type') || '').includes('text/html');
  if (keep && response.ok && !html) await cache.put(path, response.clone());
  return response;
}
