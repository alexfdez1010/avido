import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { errorOf, type Server, sha256, startServer, TOKEN } from './helpers.ts';

let server: Server;
before(async () => { server = await startServer(); });
after(() => server.stop());

test('the root says what this is without a token', async () => {
  const response = await server.request('/', { headers: { Authorization: '' } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { name: 'avido-server', protocol: 1 });
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('refuses a missing, malformed or wrong token everywhere', async () => {
  for (const Authorization of ['', TOKEN, `Basic ${TOKEN}`, `Bearer ${TOKEN}x`, `Bearer ${sha256(TOKEN)}`]) {
    assert.deepEqual(await errorOf(await server.request('/v1/status', { headers: { Authorization } })), [401, 'unauthorized']);
  }
  for (const path of ['/v1/state', '/v1/state/history', '/v1/books', `/v1/books/${sha256('x')}`, '/v1/events', '/v1/gutenberg?url=x', '/v1/other']) {
    assert.deepEqual(await errorOf(await server.request(path, { headers: { Authorization: '' } })), [401, 'unauthorized'], path);
  }
});

test('answers not_configured without a valid hash, even to the matching text', async () => {
  for (const tokenHash of [null, '', 'paste-the-hash-here', sha256(TOKEN).slice(1), TOKEN]) {
    const unconfigured = await startServer({ tokenHash });
    try {
      assert.deepEqual(await errorOf(await unconfigured.request('/v1/status')), [503, 'not_configured'], String(tokenHash));
    } finally {
      await unconfigured.stop();
    }
  }
});

test('accepts a hash pasted with spaces or in upper case', async () => {
  const pasted = await startServer({ tokenHash: ` ${sha256(TOKEN).toUpperCase()}\n` });
  try {
    assert.equal((await pasted.request('/v1/status')).status, 200);
  } finally {
    await pasted.stop();
  }
});

test('unknown paths and methods', async () => {
  assert.deepEqual(await errorOf(await server.request('/other')), [404, 'not_found']);
  assert.deepEqual(await errorOf(await server.request('/v1/other')), [404, 'not_found']);
  assert.deepEqual(await errorOf(await server.request('/v1/state', { method: 'DELETE' })), [405, 'method_not_allowed']);
  assert.deepEqual(await errorOf(await server.request('/v1/books', { method: 'POST' })), [405, 'method_not_allowed']);
});

test('CORS preflight needs no token, and errors stay readable from the PWA', async () => {
  const preflight = await server.request('/v1/state', {
    method: 'OPTIONS',
    headers: { Authorization: '', Origin: 'https://app.example', 'Access-Control-Request-Method': 'PUT' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  const list = (name: string) => (preflight.headers.get(name) ?? '').toLowerCase().split(', ');
  for (const header of ['authorization', 'if-match', 'if-none-match', 'range', 'x-file-name', 'content-type']) {
    assert.ok(list('Access-Control-Allow-Headers').includes(header), header);
  }
  for (const method of ['get', 'head', 'put', 'delete']) assert.ok(list('Access-Control-Allow-Methods').includes(method), method);

  const refused = await server.request('/v1/status', { headers: { Authorization: '', Origin: 'https://app.example' } });
  assert.equal(refused.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(refused.headers.get('Access-Control-Expose-Headers') ?? '', /ETag.*Content-Length.*Content-Range.*Accept-Ranges/);
  await refused.body?.cancel();
});
