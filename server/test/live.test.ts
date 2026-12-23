import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createState, type Server, sha256, startServer, TOKEN, uploadBook } from './helpers.ts';

let server: Server;
beforeEach(async () => { server = await startServer(); });
afterEach(() => server.stop());

/** Connects like the PWA, with the standard WebSocket of Node, through the real port. */
async function openSocket(protocols: string[] = ['avido', TOKEN]) {
  const url = new URL('/v1/events', server.base);
  url.protocol = 'ws:';
  const socket = new WebSocket(url, protocols);
  const received: string[] = [];
  let wake = () => {};
  socket.addEventListener('message', ({ data }) => { received.push(String(data)); wake(); });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve());
    socket.addEventListener('error', () => reject(new Error('refused')));
  });
  const next = async () => {
    const timeout = AbortSignal.timeout(5000);
    while (!received.length) {
      await new Promise<void>((resolve, reject) => {
        wake = resolve;
        timeout.addEventListener('abort', () => reject(new Error('No message')));
      });
    }
    return received.shift() ?? '';
  };
  return { socket, received, next };
}

test('every open device hears about each change', async () => {
  const devices = await Promise.all([openSocket(), openSocket()]);
  assert.equal(devices[0].socket.protocol, 'avido', 'the token is not echoed');

  const etag = await createState(server);
  for (const { next } of devices) assert.deepEqual(JSON.parse(await next()), { type: 'state', etag });

  await uploadBook(server, 'a.txt', 'hello');
  for (const { next } of devices) assert.deepEqual(JSON.parse(await next()), { type: 'books' });
  await server.request(`/v1/books/${sha256('a.txt:5')}`, { method: 'DELETE' });
  for (const { next } of devices) assert.deepEqual(JSON.parse(await next()), { type: 'books' });

  // A refused write is not announced: the next message is the pong.
  await (await server.request('/v1/state', { method: 'PUT', body: '{}', headers: { 'If-None-Match': '*' } })).body?.cancel();
  devices[0].socket.send('something else');
  devices[0].socket.send('ping');
  assert.equal(await devices[0].next(), 'pong');

  // A device that leaves does not affect the other one.
  devices[0].socket.close();
  await uploadBook(server, 'b.txt', 'hello');
  assert.deepEqual(JSON.parse(await devices[1].next()), { type: 'books' });
  devices[1].socket.close();
});

test('refuses sockets without the right token', async () => {
  for (const protocols of [[], ['avido'], ['avido', `${TOKEN}x`], [TOKEN], ['other', TOKEN]]) {
    await assert.rejects(openSocket(protocols), /refused/, protocols.join());
  }
  const headers = { Upgrade: 'websocket', Authorization: `Bearer ${TOKEN}`, 'Sec-WebSocket-Protocol': 'avido, wrong' };
  assert.equal((await server.request('/v1/events', { headers })).status, 401);
});

test('a plain request to the socket address is invalid', async () => {
  const response = await server.request('/v1/events', { headers: { 'Sec-WebSocket-Protocol': `avido, ${TOKEN}` } });
  assert.equal(response.status, 400);
});

test('a failure to notify does not fail the write', async () => {
  const broken = await startServer({ brokenLive: true });
  try {
    const etag = await createState(broken);
    const replaced = await broken.request('/v1/state', { method: 'PUT', body: '{"n":1}', headers: { 'If-Match': etag } });
    assert.equal(replaced.status, 204);
    assert.equal((await uploadBook(broken, 'a.txt', 'hello')).status, 201);
    assert.equal((await broken.request(`/v1/books/${sha256('a.txt:5')}`, { method: 'DELETE' })).status, 204);
    assert.deepEqual(await (await broken.request('/v1/state')).json(), { n: 1 });
  } finally {
    await broken.stop();
  }
});
