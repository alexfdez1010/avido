const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { load, errors, settle } = require('./lib/sync-world.cjs');

const TOKEN = 'avido_a-very-secret_token';
function client(respond, state = { url: 'https://s.example.org' }) {
  const calls = [];
  const api = load('src/lib/server/client.ts', { '@/store/server': { useServer: { getState: () => state } }, './token': { getToken: async () => TOKEN }, './error': errors }, {
    console, Date, setTimeout: () => 0, clearTimeout: () => {}, fetch: async (url, init) => { calls.push({ url, init }); return respond(url, init); },
  });
  return { api, calls };
}
const json = (status, body) => new Response(JSON.stringify(body), { status });

test('addresses are normalised and plain http is only for this computer', () => {
  const { api } = client();
  for (const [input, expected] of [
    [' Books.Example.org/ ', 'https://books.example.org'], ['https://a.example.org:8443/x/', 'https://a.example.org:8443/x'],
    ['localhost:8787', 'http://localhost:8787'], ['http://127.0.0.1:8787/', 'http://127.0.0.1:8787'],
  ]) assert.equal(api.normalizeServerUrl(input), expected);
  for (const [input, code] of [['http://books.example.org', 'insecure_url'], ['', 'invalid_url'], ['ftp://a.org', 'invalid_url'], ['a b', 'invalid_url'], ['nothing', 'invalid_url'], ['https://user:pass@a.org', 'invalid_url'], ['http://localhost.example.org', 'insecure_url']]) {
    assert.throws(() => api.normalizeServerUrl(input), (e) => e.code === code, input);
  }
});

test('each connection problem has its own error, without the token', async () => {
  const cases = [
    [() => { throw new TypeError('failed'); }, 'offline'],
    [() => new Response('<html>'), 'not_avido'],
    [() => json(200, { name: 'other' }), 'not_avido'],
    [(url) => (url.endsWith('/v1/status') ? json(401, { error: 'unauthorized' }) : json(200, { name: 'avido-server' })), 'unauthorized'],
    [(url) => (url.endsWith('/v1/status') ? json(503, { error: 'not_configured' }) : json(200, { name: 'avido-server' })), 'not_configured'],
    [(url) => (url.endsWith('/v1/status') ? new Response('gateway', { status: 500 }) : json(200, { name: 'avido-server' })), 'upstream'],
  ];
  for (const [respond, code] of cases) {
    const { api, calls } = client(respond);
    await assert.rejects(api.checkServer('https://s.example.org', TOKEN), (e) => e.code === code && !`${e.message}${e.stack}`.includes(TOKEN));
    assert.ok(calls.every(({ url }) => !url.includes(TOKEN)));
  }
});

test('the live connection sends the token only as a protocol and recovers from failures', async () => {
  const timers = [];
  const sockets = [];
  class WebSocket {
    constructor(url, protocols) { Object.assign(this, { url, protocols, sent: [] }); sockets.push(this); }
    send(data) { this.sent.push(data); }
    close() { this.closed = true; }
  }
  const later = (run, ms) => timers.push({ run, ms }) && timers.at(-1);
  const drop = (timer) => { if (timer) timer.dead = true; };
  const { listenToServer } = load('src/lib/server/events.ts', { '@/store/server': { useServer: { getState: () => ({ status: 'idle' }) } }, './client': { connection: async () => ({ url: 'https://s.example.org', token: TOKEN }) } },
    { WebSocket, setTimeout: later, setInterval: later, clearTimeout: drop, clearInterval: drop });
  const messages = [];
  let opened = 0;
  const live = listenToServer({ onMessage: (m) => messages.push(m), onOpen: () => opened++ });
  await settle();
  const [socket] = sockets;
  assert.equal(socket.url, 'wss://s.example.org/v1/events');
  assert.deepEqual(socket.protocols, ['avido', TOKEN]);
  socket.onopen();
  assert.deepEqual([live.isOpen(), opened], [true, 1]);
  for (const data of ['pong', '{"type":"state","etag":"\\"1\\""}', '{"type":"books"}', '{"type":"other"}', 'null']) socket.onmessage({ data });
  assert.deepEqual(messages, [{ type: 'state', etag: '"1"' }, { type: 'books' }]);
  timers.find((t) => !t.dead && t.ms === 25000).run();
  assert.deepEqual(socket.sent, ['ping']);
  timers.filter((t) => !t.dead && t.ms === 10000).at(-1).run(); // no answer
  assert.deepEqual([socket.closed, live.isOpen()], [true, false]);
  const retry = timers.at(-1);
  assert.ok(retry.ms >= 500 && retry.ms <= 1000);
  retry.run(); await settle();
  assert.equal(sockets.length, 2);
  live.stop();
  assert.equal(sockets[1].closed, true);
});

test('no log, alert or store in the server code mentions the token', () => {
  const dir = path.join(__dirname, '../src/lib/server');
  for (const file of readdirSync(dir)) {
    const source = readFileSync(path.join(dir, file), 'utf8');
    for (const [call] of source.matchAll(/(?:console\.\w+|showAlert|new Error|new ServerError)\(.*/g)) assert.doesNotMatch(call, /\btoken\b(?!')|\bsecret\b/, `${file}: ${call}`);
  }
  assert.doesNotMatch(readFileSync(path.join(__dirname, '../src/store/server.ts'), 'utf8'), /token\??:/);
});
