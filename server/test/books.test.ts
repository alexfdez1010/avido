import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { after, before, test } from 'node:test';
import { errorOf, type Server, sha256, startServer, TOKEN, uploadBook } from './helpers.ts';

let server: Server;
before(async () => { server = await startServer(); });
after(() => server.stop());

const NAME = 'Cien años de soledad 📚 (100%).epub';
const TEXT = '0123456789';
const ID = sha256(`${NAME}:10`);
const path = `/v1/books/${ID}`;
const emptyBucket = async () => {
  const { objects } = await server.bucket.list();
  if (objects.length) await server.bucket.delete(objects.map(({ key }) => key));
};

test('uploads, lists, downloads and deletes a book', async () => {
  const started = Date.now();
  const uploaded = await uploadBook(server, NAME, TEXT);
  assert.equal(uploaded.status, 201);
  const book = (await uploaded.json()) as { uploadedAt: number };
  assert.ok(book.uploadedAt >= started && book.uploadedAt <= Date.now());
  assert.deepEqual(book, { id: ID, fileName: NAME, size: 10, uploadedAt: book.uploadedAt });

  assert.equal((await uploadBook(server, NAME, TEXT)).status, 201, 'uploading again is harmless');
  const { books } = (await (await server.request('/v1/books')).json()) as { books: { fileName: string }[] };
  assert.deepEqual(books.map(({ fileName }) => fileName), [NAME]);
  assert.deepEqual(await (await server.request('/v1/status')).json(), { protocol: 1, books: 1, bytes: 10 });

  const download = await server.request(path);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('Content-Length'), '10');
  assert.equal(download.headers.get('Accept-Ranges'), 'bytes');
  assert.equal(download.headers.get('Content-Type'), 'application/epub+zip');
  assert.equal(await download.text(), TEXT);

  const head = await server.request(path, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('Content-Length'), '10');
  const etag = head.headers.get('ETag') ?? '';
  for (const method of ['GET', 'HEAD']) {
    assert.equal((await server.request(path, { method, headers: { 'If-None-Match': etag } })).status, 304);
  }

  assert.equal((await server.request(path, { method: 'DELETE' })).status, 204);
  assert.equal((await server.request(path, { method: 'DELETE' })).status, 204);
  assert.deepEqual(await errorOf(await server.request(path)), [404, 'not_found']);
});

test('serves byte ranges', async () => {
  await uploadBook(server, NAME, TEXT);
  const cases: [string, number, string | null, string][] = [
    ['bytes=0-3', 206, 'bytes 0-3/10', '0123'],
    ['bytes=4-', 206, 'bytes 4-9/10', '456789'],
    ['bytes=8-99', 206, 'bytes 8-9/10', '89'],
    ['bytes=-3', 206, 'bytes 7-9/10', '789'],
    ['bytes=-99', 206, 'bytes 0-9/10', TEXT],
    ['bytes=10-', 416, 'bytes */10', ''],
    ['bytes=-0', 416, 'bytes */10', ''],
    ['bytes=5-2', 200, null, TEXT],
    ['bytes=0-1,4-5', 200, null, TEXT],
    ['pages=1-2', 200, null, TEXT],
  ];
  for (const [Range, status, contentRange, body] of cases) {
    const response = await server.request(path, { headers: { Range } });
    assert.equal(response.status, status, Range);
    assert.equal(response.headers.get('Content-Range'), contentRange, Range);
    assert.equal(await response.text(), body, Range);
    if (status === 206) assert.equal(response.headers.get('Content-Length'), String(body.length), Range);
  }
});

test('refuses names and ids that break the contract', async () => {
  assert.deepEqual(await errorOf(await uploadBook(server, NAME, TEXT, sha256('other'))), [400, 'invalid']);
  assert.deepEqual(await errorOf(await uploadBook(server, NAME, TEXT, 'short')), [400, 'invalid']);
  for (const name of ['virus.exe', 'epub', 'book.epub.zip', '../book.epub', 'a\nb.epub', '']) {
    assert.deepEqual(await errorOf(await uploadBook(server, name, TEXT)), [400, 'invalid'], name);
  }
  for (const headers of [{}, { 'X-File-Name': '%E0%A4%A' }] as Record<string, string>[]) {
    assert.deepEqual(await errorOf(await server.request(path, { method: 'PUT', body: TEXT, headers })), [400, 'invalid']);
  }
  for (const name of ['a.PDF', 'b.txt', 'c.md', 'd.markdown', `${'ñ'.repeat(120)}.epub`]) {
    assert.equal((await uploadBook(server, name, TEXT)).status, 201, name);
  }
});

/** Sends a raw upload, to declare sizes that `fetch` would not allow. */
function rawUpload(headers: string[], body = ''): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(Number(server.base.port), server.base.hostname);
    let answer = '';
    socket.on('data', (data) => { answer += data; });
    socket.on('close', () => resolve(answer));
    socket.on('error', reject);
    socket.write([`PUT ${path} HTTP/1.1`, 'Host: x', `Authorization: Bearer ${TOKEN}`, `X-File-Name: ${encodeURIComponent(NAME)}`, 'Connection: close', ...headers, '', body].join('\r\n'));
    setTimeout(() => socket.end(), 300);
  });
}

test('refuses more than 95 MB before reading it, and unknown sizes', async () => {
  assert.match(await rawUpload([`Content-Length: ${95 * 1024 * 1024 + 1}`]), /^HTTP\/1.1 413[^]*too_large/);
  assert.match(await rawUpload(['Transfer-Encoding: chunked'], '0\r\n\r\n'), /^HTTP\/1.1 400[^]*invalid/);
});

test('an upload cut halfway stores nothing', async () => {
  await emptyBucket();
  await rawUpload(['Content-Length: 10'], '01234');
  assert.equal((await server.bucket.list()).objects.length, 0);
});

test('stores a large book unchanged', async () => {
  const content = new Uint8Array(30 * 1024 * 1024).map((_, index) => index % 251);
  assert.equal((await uploadBook(server, 'big.pdf', content)).status, 201);
  const response = await server.request(`/v1/books/${sha256(`big.pdf:${content.length}`)}`);
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(content));
});

test('lists more books than one R2 page, and ignores foreign objects', async () => {
  await emptyBucket();
  await server.bucket.put('books/notes', 'added by hand');
  const count = 1105;
  for (let start = 0; start < count; start += 100) {
    await Promise.all(Array.from({ length: Math.min(100, count - start) }, (_, index) => {
      const fileName = `${start + index}.txt`;
      return server.bucket.put(`books/${sha256(`${fileName}:1`)}`, 'x', { customMetadata: { fileName, uploadedAt: '5' } });
    }));
  }
  const { books } = (await (await server.request('/v1/books')).json()) as { books: { fileName: string; uploadedAt: number }[] };
  assert.equal(new Set(books.map(({ fileName }) => fileName)).size, count);
  assert.equal(books[0]?.uploadedAt, 5);
  assert.deepEqual(await (await server.request('/v1/status')).json(), { protocol: 1, books: count, bytes: count });
});
