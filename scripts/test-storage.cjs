const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function setup() {
  const rows = new Map();
  const writes = [];
  const AsyncStorage = {
    getItem: async (key) => rows.get(key) ?? null,
    removeItem: async (key) => void rows.delete(key),
    multiGet: async (keys) => keys.map((key) => [key, rows.get(key) ?? null]),
    multiSet: async (pairs) => { writes.push(pairs); for (const [key, value] of pairs) rows.set(key, value); },
  };
  const { outputText } = ts.transpileModule(readFileSync(path.join(__dirname, '../src/platform/storage.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  new Function('exports', 'require', outputText)(exports, () => ({ default: AsyncStorage, __esModule: true }));
  return { rows, writes, AsyncStorage, storage: exports.default };
}

test('values saved by earlier versions are read as they are', async () => {
  const { rows, storage } = setup();
  rows.set('avido.game', '{"state":{}}');
  assert.equal(await storage.getItem('avido.game'), '{"state":{}}');
  assert.equal(await storage.getItem('nothing'), null);
});

test('no row goes past the 2 MB that Android can read, and nothing is lost', async () => {
  const { rows, writes, storage } = setup();
  const long = JSON.stringify({ text: 'ñ€'.repeat(900_000) });
  await storage.multiSet([['a', long], ['b', '1']]);
  assert.equal(writes.length, 1, 'everything goes in one transaction');
  for (const value of rows.values()) assert.ok(Buffer.byteLength(value) < 2_000_000);
  assert.deepEqual(await storage.multiGet(['a', 'b']), [['a', long], ['b', '1']]);
});

test('emoji are never cut in half', async () => {
  const { rows, storage } = setup();
  const long = `"${'📚'.repeat(600_000)}"`;
  await storage.setItem('a', long);
  for (const value of rows.values()) assert.equal(Buffer.from(value).toString(), value);
  assert.equal(await storage.getItem('a'), long);
});

test('a value that grows and shrinks is always read whole', async () => {
  const { storage } = setup();
  for (const length of [2_000_000, 10, 1_200_000, 500_000, 500_001]) {
    const value = 'x'.repeat(length);
    await storage.setItem('a', value);
    assert.equal(await storage.getItem('a'), value);
  }
});

test('an incomplete record is an error and not an empty value', async () => {
  const { rows, storage } = setup();
  await storage.setItem('a', 'x'.repeat(1_200_000));
  rows.delete('a#1');
  await assert.rejects(storage.getItem('a'));
});
