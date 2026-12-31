const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(name) {
  const exports = {};
  const source = ts.transpileModule(readFileSync(path.join(__dirname, `../src/lib/${name}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, {
    exports,
    require: (id) => {
      if (id === 'expo-file-system') return {};
      if (id === '@/i18n') return { tx: (es) => es };
      return id.startsWith('./') ? load(id.slice(2)) : require(id);
    },
  });
  return exports;
}

const { parsePlainText } = load('plaintext');
const { htmlToBlocks } = load('html');
const text = (blocks) => Array.from(blocks, (b) => b.s.map((s) => s.t).join(''));
// The blank line and the rule mark the text as split into paragraphs.
const md = (raw) => parsePlainText(`${raw}\n\n---`, true, 'Libro').chapters.flatMap((c) => c.blocks).filter((b) => b.s);
const html = (raw) => htmlToBlocks(raw, () => undefined);

const verse = 'Primer verso.\nSegundo verso;\ntercero sin signo\ny el último!';

test('Markdown line breaks become new lines', () => {
  for (const end of ['\\', ' \\', '  ']) {
    assert.deepEqual(text(md(verse.replace(/\n/g, `${end}\n`))), [verse]);
    assert.deepEqual(text(md(`> ${verse.replace(/\n/g, `${end}\n> `)}`)), [verse]);
  }
  assert.deepEqual(text(md('Una frase\npartida en dos.')), ['Una frase partida en dos.']);
});

test('backslashes left between lines of verse become new lines', () => {
  const raw = verse.replace(/\n/g, ' \\ ');
  for (const blocks of [md(raw), html(`<p>${raw}</p>`), parsePlainText(raw, false, 'Libro').chapters[0].blocks]) {
    assert.deepEqual(text(blocks), [verse]);
    assert.equal(blocks[0].c, verse.length);
  }
  assert.deepEqual(text(html('<p>Primer verso. \\<br/>Segundo. \\</p>')), ['Primer verso.\nSegundo.']);
});

test('a break next to styled text keeps the style', () => {
  for (const blocks of [html('<p><i>Primer verso.</i> \\ <i>Segundo.</i></p>'), md('*Primer verso.* \\\n*Segundo.*')]) {
    assert.deepEqual(text(blocks), ['Primer verso.\nSegundo.']);
    assert.ok(blocks[0].s.filter((s) => s.t.trim()).every((s) => s.i));
  }
  const [both] = md('*Primer verso, \\\nsegundo.*');
  assert.equal(both.s.length, 1);
  assert.equal(both.s[0].i, 1);
});

test('other backslashes stay', () => {
  for (const raw of ['La diferencia A \\ B es un conjunto.', 'Abre C:\\Libros y C:\\ ahora.']) {
    assert.deepEqual(text(html(`<p>${raw}</p>`)), [raw]);
    assert.deepEqual(text(md(raw)), [raw]);
  }
  assert.deepEqual(text(html('<pre>docker run \\\n  image</pre>')), ['docker run \\\n  image']);
  assert.match(text(md('```\ndocker run \\\n  image\n\nnpm test \\\n  now\n```')).join(' '), /run \\ image.*test \\ now/);
});
