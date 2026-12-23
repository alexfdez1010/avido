const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, errors, merge } = require('./lib/sync-world.cjs');

function setup(answers) {
  const book = (id, patch) => [id, { id, fileName: `${id}.epub`, size: 1, format: 'epub', metaLoaded: true, remote: true, ...patch }];
  let state = { books: Object.fromEntries([book('yes'), book('none'), book('broken'), book('has', { coverUri: 'file:///old.jpg' }), book('text', { format: 'txt' }), book('unlisted')]) };
  const useLibrary = { getState: () => state, setState: (patch) => { state = { ...state, ...patch }; } };
  const asked = [];
  const disk = new Map();
  class File {
    constructor(dir, name) { this.uri = `${dir}/${name}`; }
    get exists() { return disk.has(this.uri); }
    create() { disk.set(this.uri, null); }
    delete() { disk.delete(this.uri); }
  }
  const { syncCovers } = load('src/lib/server/covers.ts', {
    'expo-file-system': { File },
    '@/lib/paths': { bookDir: (id) => `file:///books/${id}` },
    '@/store/library': { useLibrary },
    './books': { serverBookId: async (b) => b.id },
    './client': { serverFetch: async (path) => { const id = path.split('/')[3]; asked.push(id); return answers[id](useLibrary); } },
    './error': errors,
    './merge': merge,
    './transfer': { writeFile: async (file, bytes) => { disk.set(file.uri, bytes); } },
  });
  const files = new Map(Object.values(state.books).filter((b) => b.id !== 'unlisted').map((b) => [merge.bookKey(b), b]));
  return { sync: () => syncCovers(files, () => true), books: () => state.books, asked, disk };
}
const image = () => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/png' } });
const fail = (code) => () => { throw new errors.ServerError(code); };

test('stores the covers of listed books and asks for each one once', async () => {
  const world = setup({ yes: image, none: () => new Response(null, { status: 204 }), broken: fail('not_found') });
  await world.sync();
  assert.deepEqual(world.asked.sort(), ['broken', 'none', 'yes']);
  assert.equal(world.books().yes.coverUri, 'file:///books/yes/cover.png');
  assert.deepEqual([...world.disk.get('file:///books/yes/cover.png')], [1, 2]);
  assert.equal(world.books().none.noCover, true);
  assert.equal(world.books().broken.noCover, undefined, 'an older server says nothing about the book');
  await world.sync();
  assert.equal(world.asked.length, 3);
});

test('goes on after a lost connection, and a deleted book stays deleted', async () => {
  let online = false;
  const world = setup({
    yes: () => (online ? image() : fail('offline')()),
    none: (library) => { const { none: _, ...books } = library.getState().books; library.setState({ books }); return image(); },
    broken: image,
  });
  await world.sync();
  assert.equal(world.books().yes.coverUri, undefined);
  assert.equal(world.books().none, undefined);
  assert.equal(world.disk.has('file:///books/none/cover.png'), false);
  online = true;
  await world.sync();
  assert.ok(world.books().yes.coverUri);
});
