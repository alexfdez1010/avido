import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { createState, errorOf, rawPut, type Server, startServer, utcDay } from './helpers.ts';

let server: Server;
beforeEach(async () => { server = await startServer(); });
afterEach(() => server.stop());

const put = (body: string, headers: Record<string, string>) => server.request('/v1/state', { method: 'PUT', body, headers });

test('creates, reads and replaces the document', async () => {
  assert.deepEqual(await errorOf(await server.request('/v1/state')), [404, 'not_found']);
  const first = await createState(server, { title: 'Año' });

  const read = await server.request('/v1/state');
  assert.equal(read.headers.get('ETag'), first);
  assert.match(read.headers.get('Cache-Control') ?? '', /no-store/);
  assert.deepEqual(await read.json(), { title: 'Año' });

  const replaced = await put('{"n":2}', { 'If-Match': first });
  assert.equal(replaced.status, 204);
  assert.notEqual(replaced.headers.get('ETag'), first);
  assert.deepEqual(await (await server.request('/v1/state')).json(), { n: 2 });
});

test('answers 304 while nothing changed', async () => {
  const etag = await createState(server);
  for (const header of [etag, `W/${etag}`, `"other", ${etag}`]) {
    const response = await server.request('/v1/state', { headers: { 'If-None-Match': header } });
    assert.equal(response.status, 304, header);
    assert.equal(response.headers.get('ETag'), etag);
  }
  const changed = await server.request('/v1/state', { headers: { 'If-None-Match': '"other"' } });
  assert.equal(changed.status, 200);
  await changed.body?.cancel();
});

test('no write can replace a version its device has not seen', async () => {
  const etag = await createState(server);
  assert.deepEqual(await errorOf(await put('{"n":9}', { 'If-None-Match': '*' })), [412, 'conflict']);
  assert.equal((await put('{"n":1}', { 'If-Match': etag })).status, 204);
  assert.deepEqual(await errorOf(await put('{"n":9}', { 'If-Match': etag })), [412, 'conflict']);
  assert.deepEqual(await (await server.request('/v1/state')).json(), { n: 1 });
});

test('a write for a document that does not exist conflicts', async () => {
  assert.deepEqual(await errorOf(await put('{}', { 'If-Match': '"gone"' })), [412, 'conflict']);
});

test('accepts the ETag that Cloudflare weakens when it compresses', async () => {
  const etag = await createState(server);
  assert.equal((await put('{"n":1}', { 'If-Match': `W/${etag}` })).status, 204);
});

test('needs exactly one specific condition', async () => {
  const etag = await createState(server);
  const conditions: Record<string, string>[] = [
    {}, { 'If-Match': '*' }, { 'If-None-Match': etag }, { 'If-Match': etag, 'If-None-Match': '*' }, { 'If-Match': `${etag}, "b"` },
  ];
  for (const headers of conditions) {
    assert.deepEqual(await errorOf(await put('{}', headers)), [400, 'invalid'], JSON.stringify(headers));
  }
});

test('only stores JSON objects up to 10 MB', async () => {
  for (const body of ['', 'text', '[]', 'null', '1', '{"a":']) {
    assert.deepEqual(await errorOf(await put(body, { 'If-None-Match': '*' })), [400, 'invalid'], body);
  }
  const filled = (size: number) => `{"a":"${'x'.repeat(size - 8)}"}`;
  const limit = 10 * 1024 * 1024;
  assert.match(await rawPut(server, '/v1/state', ['If-None-Match: *', `Content-Length: ${limit + 1}`]), /^HTTP\/1.1 413[^]*too_large/);
  assert.equal((await put(filled(limit), { 'If-None-Match': '*' })).status, 204);
});

test('20 simultaneous writes over the same version have one winner', async () => {
  const etag = await createState(server);
  const answers = await Promise.all(
    Array.from({ length: 20 }, (_, device) => put(JSON.stringify({ device }), { 'If-Match': etag })),
  );
  const winners = answers.flatMap((answer, device) => (answer.status === 204 ? [device] : []));
  assert.equal(winners.length, 1);
  assert.equal(answers.filter((answer) => answer.status === 412).length, 19);
  assert.deepEqual(await (await server.request('/v1/state')).json(), { device: winners[0] });
  assert.deepEqual(await (await server.request(`/v1/state/history/${utcDay()}`)).json(), { n: 0 });
});

test('20 simultaneous first writes have one winner', async () => {
  const answers = await Promise.all(
    Array.from({ length: 20 }, (_, device) => put(JSON.stringify({ device }), { 'If-None-Match': '*' })),
  );
  assert.equal(answers.filter((answer) => answer.status === 204).length, 1);
});

test('keeps the document from before the first write of each day', async () => {
  let etag = await createState(server, { n: 0 });
  assert.deepEqual(await (await server.request('/v1/state/history')).json(), { snapshots: [] });

  for (const n of [1, 2, 3]) {
    const response = await put(JSON.stringify({ n }), { 'If-Match': etag });
    assert.equal(response.status, 204);
    etag = response.headers.get('ETag') ?? '';
  }
  assert.deepEqual(await (await server.request('/v1/state/history')).json(), { snapshots: [{ day: utcDay(), size: 7 }] });
  assert.deepEqual(await (await server.request(`/v1/state/history/${utcDay()}`)).json(), { n: 0 });
  assert.deepEqual(await errorOf(await server.request('/v1/state/history/2001-01-01')), [404, 'not_found']);
  assert.deepEqual(await errorOf(await server.request('/v1/state/history/today')), [404, 'not_found']);
});

test('a refused write takes no snapshot', async () => {
  await createState(server);
  await (await put('{"n":1}', { 'If-Match': '"stale"' })).body?.cancel();
  assert.deepEqual(await (await server.request('/v1/state/history')).json(), { snapshots: [] });
});

test('keeps the newest 30 snapshots', async () => {
  const etag = await createState(server);
  for (let age = 1; age <= 32; age += 1) await server.bucket.put(`history/${utcDay(-age)}.json`, '{}');
  assert.equal((await put('{"n":1}', { 'If-Match': etag })).status, 204);

  const { snapshots } = (await (await server.request('/v1/state/history')).json()) as { snapshots: { day: string }[] };
  assert.deepEqual(snapshots.map(({ day }) => day), Array.from({ length: 30 }, (_, age) => utcDay(-age)));
});
