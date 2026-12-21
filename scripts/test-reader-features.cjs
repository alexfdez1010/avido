const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function loadHelpers() {
  const exports = {};
  const source = ts.transpileModule(readFileSync(path.join(__dirname, '../src/lib/reader-helpers.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports });
  return exports;
}

const helpers = loadHelpers();
const plain = (v) => JSON.parse(JSON.stringify(v));

const sampleBook = {
  v: 5,
  title: 'La biblioteca de la lluvia',
  totalChars: 600,
  chapters: [
    {
      title: 'Capítulo 1',
      chars: 300,
      blocks: [
        { k: 'p', c: 150, s: [{ t: 'La lluvia caía despacio sobre el jardín del árbol antiguo.' }] },
        { k: 'p', c: 150, s: [{ t: 'Clara encontró una carta doblada entre las páginas.' }] },
      ],
    },
    {
      title: 'Capítulo 2',
      chars: 300,
      blocks: [
        { k: 'p', c: 150, s: [{ t: 'Al amanecer el tren partió hacia la estación de Córdoba.' }] },
        { k: 'p', c: 150, s: [{ t: 'Llevaba el cuaderno azul y la brújula de su abuelo.' }] },
      ],
    },
  ],
};

test('classifyTapZone handles standard, oneHand and swipeOnly with center always toggle', () => {
  const w = 400;
  const h = 800;
  for (const mode of ['standard', 'oneHand', 'swipeOnly']) {
    assert.equal(helpers.classifyTapZone(w * 0.5, h * 0.5, w, h, mode), 'toggle');
  }
  assert.equal(helpers.classifyTapZone(40, 600, w, h, 'standard'), 'prev');
  assert.equal(helpers.classifyTapZone(200, 600, w, h, 'standard'), 'toggle');
  assert.equal(helpers.classifyTapZone(340, 600, w, h, 'standard'), 'next');

  assert.equal(helpers.classifyTapZone(40, 120, w, h, 'oneHand'), 'prev');
  assert.equal(helpers.classifyTapZone(40, 600, w, h, 'oneHand'), 'next');
  assert.equal(helpers.classifyTapZone(340, 600, w, h, 'oneHand'), 'next');

  assert.equal(helpers.classifyTapZone(40, 600, w, h, 'swipeOnly'), 'toggle');
  assert.equal(helpers.classifyTapZone(340, 600, w, h, 'swipeOnly'), 'toggle');
});

test('clampDimmer and clampFontSize stay inside safe bounds', () => {
  assert.equal(helpers.clampDimmer(-0.5), 0);
  assert.equal(helpers.clampDimmer(0.334), 0.33);
  assert.equal(helpers.clampDimmer(1.2), helpers.DIMMER_MAX);
  assert.equal(helpers.clampDimmer(NaN), 0);

  assert.equal(helpers.clampFontSize(8), 12);
  assert.equal(helpers.clampFontSize(19.6), 20);
  assert.equal(helpers.clampFontSize(99), 40);
  assert.equal(helpers.clampFontSize(Infinity), 19);
});

test('locationForProgress maps normalized scrubber positions to chapter and block', () => {
  const offsets = [0, 300];
  assert.deepEqual(plain(helpers.locationForProgress(sampleBook, offsets, 0)), { chapter: 0, block: 0, charPos: 0 });
  assert.deepEqual(plain(helpers.locationForProgress(sampleBook, offsets, 0.3)), { chapter: 0, block: 1, charPos: 180 });
  assert.deepEqual(plain(helpers.locationForProgress(sampleBook, offsets, 0.6)), { chapter: 1, block: 0, charPos: 360 });
  assert.deepEqual(plain(helpers.locationForProgress(sampleBook, offsets, 0.9)), { chapter: 1, block: 1, charPos: 540 });
  assert.deepEqual(plain(helpers.locationForProgress(sampleBook, offsets, 1.5)), { chapter: 1, block: 1, charPos: 600 });
});

test('searchBookContent performs accent- and case-insensitive matching with snippets', () => {
  assert.deepEqual(plain(helpers.searchBookContent(sampleBook, 'a')), []);
  const hits1 = helpers.searchBookContent(sampleBook, 'arbol');
  assert.equal(hits1.length, 1);
  assert.equal(hits1[0].chapter, 0);
  assert.equal(hits1[0].block, 0);
  assert.equal(hits1[0].match, 'árbol');

  const hits2 = helpers.searchBookContent(sampleBook, 'CORDOBA');
  assert.equal(hits2.length, 1);
  assert.equal(hits2[0].chapter, 1);
  assert.equal(hits2[0].match, 'Córdoba');
  assert.ok(hits2[0].before.includes('estación de '));
});

test('findMatchingBookmark deduplicates nearby reflowable spots and exact PDF pages', () => {
  const bms = [
    { id: 'b1', chapter: 0, block: 4, progress: 0.2, excerpt: 'One', createdAt: 1 },
    { id: 'b2', chapter: 0, block: 0, pdfPage: 12, progress: 0.5, excerpt: 'Page 12', createdAt: 2 },
  ];
  assert.equal(helpers.findMatchingBookmark(bms, { chapter: 0, block: 5 }, false)?.id, 'b1');
  assert.equal(helpers.findMatchingBookmark(bms, { chapter: 0, block: 8 }, false), undefined);
  assert.equal(helpers.findMatchingBookmark(bms, { chapter: 1, block: 4 }, false), undefined);
  assert.equal(helpers.findMatchingBookmark(bms, { chapter: 0, block: 0, pdfPage: 12 }, true)?.id, 'b2');
  assert.equal(helpers.findMatchingBookmark(bms, { chapter: 0, block: 0, pdfPage: 13 }, true), undefined);
});

test('bookmarkExcerpt pulls readable block text and falls back cleanly', () => {
  assert.match(helpers.bookmarkExcerpt(sampleBook, 1, 0, 'Fallback'), /Al amanecer/);
  assert.equal(helpers.bookmarkExcerpt(null, 0, 0, 'Fallback'), 'Fallback');
});
