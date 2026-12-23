import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Response } from 'miniflare';
import { errorOf, type Server, startServer, TOKEN } from './helpers.ts';

let server: Server;
let requests: { url: string; headers: Headers }[] = [];
const redirect = (location: string) => new Response(null, { status: 302, headers: { Location: location } });
const MB = 1024 * 1024;

const routes: Record<string, () => Response> = {
  '/ebooks/search.opds/': () => new Response('<feed/>', { headers: { 'Content-Type': 'application/atom+xml', 'Set-Cookie': 'a=b' } }),
  '/ebooks/1.epub': () => redirect('/cache/epub/1/pg1.epub'),
  '/cache/epub/1/pg1.epub': () => new Response('book'),
  '/ebooks/foreign': () => redirect('https://evil.example/ebooks/1'),
  '/ebooks/lookalike': () => redirect('https://www.gutenberg.org.evil.example/ebooks/1'),
  '/ebooks/suffix': () => redirect('https://evilgutenberg.org/ebooks/1'),
  '/ebooks/metadata': () => redirect('http://169.254.169.254/ebooks/'),
  '/ebooks/insecure': () => redirect('http://www.gutenberg.org/ebooks/1'),
  '/ebooks/path': () => redirect('/admin'),
  '/ebooks/loop': () => redirect('/ebooks/loop'),
  '/ebooks/missing': () => new Response('no', { status: 404 }),
  '/ebooks/huge': () => {
    let sent = 0;
    return new Response(new ReadableStream({
      async pull(controller) {
        await setImmediate();
        controller.enqueue(new Uint8Array(MB));
        if (++sent === 120) controller.close();
      },
    }));
  },
};

before(async () => {
  server = await startServer({
    upstream: (url, headers) => {
      requests.push({ url: url.href, headers });
      return routes[url.pathname]?.() ?? new Response('unexpected', { status: 500 });
    },
  });
});
after(() => server.stop());
beforeEach(() => { requests = []; });

const proxy = (url: string, method = 'GET') => server.request(`/v1/gutenberg?url=${encodeURIComponent(url)}`, { method });

test('forwards the catalog without passing anything private on', async () => {
  const response = await proxy('https://www.gutenberg.org/ebooks/search.opds/?query=a%20b');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'application/atom+xml');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(await response.text(), '<feed/>');

  const [sent] = requests;
  assert.equal(sent?.url, 'https://www.gutenberg.org/ebooks/search.opds/?query=a%20b');
  assert.equal(sent?.headers.get('User-Agent'), 'Avido/1.0');
  assert.equal(sent?.headers.get('Authorization'), null);
  assert.ok(![...(sent?.headers ?? [])].some(([, value]) => value.includes(TOKEN)));
});

test('follows redirects inside Project Gutenberg', async () => {
  const response = await proxy('https://www.gutenberg.org/ebooks/1.epub');
  assert.equal(await response.text(), 'book');
  assert.equal(requests.length, 2);
});

test('never follows a redirect anywhere else', async () => {
  for (const name of ['foreign', 'lookalike', 'suffix', 'metadata', 'insecure', 'path']) {
    requests = [];
    assert.deepEqual(await errorOf(await proxy(`https://www.gutenberg.org/ebooks/${name}`)), [502, 'upstream'], name);
    assert.equal(requests.length, 1, name);
  }
  requests = [];
  assert.deepEqual(await errorOf(await proxy('https://www.gutenberg.org/ebooks/loop')), [502, 'upstream']);
  assert.equal(requests.length, 6);
});

test('refuses any other address without a request', async () => {
  for (const url of [
    '', 'nonsense', 'https://example.com/ebooks/1', 'http://www.gutenberg.org/ebooks/1', 'https://gutenberg.org/ebooks/1',
    'https://www.gutenberg.org/', 'https://www.gutenberg.org/ebooks/../admin', 'https://www.gutenberg.org/ebooks/%2e%2e/admin',
    'https://www.gutenberg.org:8443/ebooks/1', 'https://user:pass@www.gutenberg.org/ebooks/1',
    'https://www.gutenberg.org@evil.example/ebooks/1', 'https://www.gutenberg.org.evil.example/ebooks/1', 'file:///ebooks/1',
  ]) {
    assert.deepEqual(await errorOf(await proxy(url)), [400, 'invalid'], url);
  }
  assert.deepEqual(await errorOf(await server.request('/v1/gutenberg')), [400, 'invalid']);
  assert.deepEqual(await errorOf(await proxy('https://www.gutenberg.org/ebooks/1.epub', 'PUT')), [405, 'method_not_allowed']);
  assert.equal(requests.length, 0);
});

test('reports upstream errors and limits the size', async () => {
  assert.deepEqual(await errorOf(await proxy('https://www.gutenberg.org/ebooks/missing')), [502, 'upstream']);

  let received = 0;
  await assert.rejects(async () => {
    const response = await proxy('https://www.gutenberg.org/ebooks/huge');
    for await (const chunk of response.body ?? []) received += (chunk as Uint8Array).byteLength;
  });
  assert.ok(received <= 95 * MB, `${received}`);
});
