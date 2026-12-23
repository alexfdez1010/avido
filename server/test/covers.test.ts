import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { errorOf, type Server, sha256, startServer, uploadBook } from './helpers.ts';

let server: Server;
before(async () => { server = await startServer(); });
after(() => server.stop());

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 7)]);

function zip(files: Record<string, string | Buffer>, stored = false): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = Buffer.from(content);
    const packed = stored ? data : deflateRawSync(data);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), common, name, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), common, tail, name]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const epub = (manifest: string, files: Record<string, string | Buffer>, stored?: boolean) => zip({
  'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>',
  'OEBPS/book.opf': `<package><metadata><meta name="cover" content="pic"/></metadata><manifest>${manifest}</manifest></package>`,
  ...files,
}, stored);

async function cover(name: string, content: Uint8Array | string) {
  assert.equal((await uploadBook(server, name, content)).status, 201);
  const path = `/v1/books/${sha256(`${name}:${Buffer.byteLength(content)}`)}`;
  return { path, response: await server.request(`${path}/cover`) };
}

test('takes the cover out of an EPUB once and keeps it', async () => {
  const book = epub('<item id="x" href="../img/front%20page.jpg" media-type="image/jpeg" properties="cover-image"/>', { 'img/front page.jpg': JPEG });
  const { path, response } = await cover('a.epub', book);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
  assert.ok(Buffer.from(await response.arrayBuffer()).equals(JPEG));

  const again = await server.request(`${path}/cover`);
  assert.ok(Buffer.from(await again.arrayBuffer()).equals(JPEG));
  const headers = { 'If-None-Match': again.headers.get('ETag') ?? '' };
  assert.equal((await server.request(`${path}/cover`, { headers })).status, 304);

  const { books } = (await (await server.request('/v1/books')).json()) as { books: unknown[] };
  assert.equal(books.length, 1, 'covers are not books');
  assert.equal((await server.bucket.list({ prefix: 'covers/' })).objects.length, 1);
  await server.request(path, { method: 'DELETE' });
  assert.equal((await server.bucket.list({ prefix: 'covers/' })).objects.length, 0);
  assert.deepEqual(await errorOf(await server.request(`${path}/cover`)), [404, 'not_found']);
});

test('finds covers declared in older ways, also in uncompressed files', async () => {
  const named = epub("<opf:item href='a&amp;b.jpg' id='pic' media-type='image/jpeg'/>", { 'OEBPS/a&b.jpg': JPEG }, true);
  assert.equal((await cover('named.epub', named)).response.status, 200);
  const guessed = epub('<item id="i1" href="Cover.JPG" media-type="image/jpeg"/>', { 'OEBPS/cover.jpg': JPEG });
  assert.equal((await cover('guessed.epub', guessed)).response.status, 200);
});

test('answers 204 for books without a usable cover', async () => {
  const item = '<item id="pic" href="c.jpg" media-type="image/jpeg"/>';
  const cases: [string, Uint8Array | string][] = [
    ['none.epub', epub('', {})],
    ['missing.epub', epub(item, {})],
    ['script.epub', epub(item, { 'OEBPS/c.jpg': '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>' })],
    ['damaged.epub', 'this is not a zip file at all'],
    ['cut.epub', epub(item, { 'OEBPS/c.jpg': JPEG }).subarray(200)],
    ['empty.epub', ''],
    ['notes.txt', 'plain'],
  ];
  for (const [name, content] of cases) {
    const { path, response } = await cover(name, content);
    assert.equal(response.status, 204, name);
    assert.equal((await server.request(`${path}/cover`)).status, 204, `${name}, remembered`);
  }
});

test('only accepts GET and valid ids', async () => {
  assert.deepEqual(await errorOf(await server.request('/v1/books/short/cover')), [400, 'invalid']);
  assert.deepEqual(await errorOf(await server.request(`/v1/books/${sha256('x')}/cover`, { method: 'PUT', body: 'x' })), [405, 'method_not_allowed']);
});
