const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

const { BOOKS, PAGES, epub, page, pageOf, pictures } = require('./lib/broken-epubs.cjs');

const SRC = process.env.AVIDO_SRC ?? path.join(__dirname, '../src');
let opened;
class File {
  constructor(...parts) { this.uri = parts.map((p) => p.uri ?? p).join('/'); }
  get exists() { return false; }
  create() {}
  write() {}
  async bytes() { return opened; }
  async text() { return Buffer.from(opened).toString('utf8'); }
}
const cache = {};
function load(name) {
  if (cache[name]) return cache[name];
  const exports = (cache[name] = {});
  const source = ts.transpileModule(readFileSync(path.join(SRC, `lib/${name}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  new Function('exports', 'require', source)(exports, (id) => {
    if (id === 'expo-file-system') return { File };
    if (id === '@/i18n') return { tx: (es) => es };
    if (id === './paths') return { bookDir: (b) => ({ uri: `file:///books/${b}` }) };
    return id.startsWith('./') ? load(id.slice(2)) : require(id);
  });
  return exports;
}

const escape = (t, m) => (m ? t : t.replace(/\*/g, '\\*'));
function show(b) {
  if (b.k === 'img') return `img ${b.w}x${b.h}`;
  if (b.k === 'hr') return 'hr';
  const text = b.s.map((s) => {
    const mark = s.m ? '`' : s.b && s.i ? '***' : s.b ? '**' : s.i ? '*' : '';
    // Style on a space cannot be seen, so the marks go around the words.
    const [, before, body, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s.t);
    return before + (body && mark) + escape(body, s.m) + (body && mark) + after;
  }).join('');
  return `${b.k === 'p' ? '' : b.k}${b.n === undefined ? '' : `[${b.n}]`}${b.k === 'p' ? '' : ' '}${text}`;
}

async function read(book) {
  opened = await epub(book);
  const content = await load('epub').parseEpub('book.epub', 'id');
  return { content, shown: content.chapters.flatMap((c) => c.blocks).map(show) };
}

for (const [name, c] of Object.entries(PAGES)) {
  test(`page: ${name}`, async () => {
    const { content, shown } = await read({ files: { 'a.xhtml': pageOf(c), ...pictures } });
    assert.deepEqual(shown, c.want);
    for (const b of content.chapters[0].blocks) if (b.s) assert.equal(b.c, b.s.reduce((a, s) => a + s.t.length, 0));
  });
}

for (const [name, c] of Object.entries(BOOKS)) {
  test(`book: ${name}`, async () => {
    const { content, shown } = await read({ title: name, ...c });
    assert.deepEqual(shown, c.want);
    if (c.wantTitle) assert.equal(content.title, c.wantTitle);
  });
}

test('a protected book says so, and protected fonts do not matter', async () => {
  const encryption = (uri) => `<encryption><EncryptedData><CipherData><CipherReference URI="${uri}"/></CipherData></EncryptedData></encryption>`;
  const files = { 'a.xhtml': page('<p>Uno</p>') };
  await assert.rejects(read({ files: { ...files, 'META-INF/encryption.xml': encryption('OEBPS/a.xhtml') } }), /DRM/);
  assert.deepEqual((await read({ files: { ...files, 'META-INF/encryption.xml': encryption('OEBPS/fonts/a.otf') } })).shown, ['Uno']);
});

test('correct text is never touched', async () => {
  const lines = [
    'JOSÉ» dijo «Ándale», ¿qué? Ça va, Ünal; “É” — naïve…',
    '—No sé —dijo—. Mide 5 * 3 * 2 y 3 < 4 & 7 > 5.',
    'C:\\Libros\\nuevo y A \\ B; IRMÃ e NÃO; ½ × 2 = 1º',
    'שלום עולם, Привет, 你好, สวัสดี, 👩‍👩‍👧',
  ];
  const html = lines.map((l) => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('');
  const { content } = await read({ files: { 'a.xhtml': page(html) } });
  assert.deepEqual(content.chapters[0].blocks.map((b) => b.s.map((s) => s.t).join('')), lines);
});

test('plain text and Markdown', async () => {
  const { parsePlainText, readTextFile } = load('plaintext');
  const blocks = (raw, markdown) => parsePlainText(raw, markdown, 'Libro').chapters.flatMap((c) => c.blocks).map(show);
  assert.deepEqual(blocks('Un _libro_ de caf&eacute;.\n\nMide 2 * 3 * 4, snake_case_name.', false), ['Un *libro* de café.', 'Mide 2 \\* 3 \\* 4, snake_case_name.']);
  assert.deepEqual(
    blocks('# Título {#t}\nTexto con `a_b_c` y ***todo***, \\*nada\\*.\n\n1. Uno\n   sigue\n2. Dos\n\n- Tres\n\n```js\nlet a = "**x**";\n\nfin\n```\n\nCon [enlace](https://example.com "x") y a<br>b', true),
    ['h1 Título', 'Texto con `a_b_c` y ***todo***, \\*nada\\*.', 'li[1.] Uno sigue', 'li[2.] Dos', 'li Tres', 'pre let a = "\\*\\*x\\*\\*";\n\nfin', 'Con enlace y a\nb'],
  );
  for (const bytes of [Buffer.from('El niño \x93comió\x94', 'latin1'), Buffer.from('\ufeffEl niño “comió”', 'utf16le')]) {
    opened = bytes;
    assert.equal(await readTextFile('x.txt'), 'El niño “comió”');
  }
});

test('the place in the book follows its paragraph', async () => {
  const { relocator } = load('relocate');
  const book = (...chapters) => ({ chapters: chapters.map((c) => ({ blocks: c.map((t) => (t === null ? { k: 'img', src: 'x', c: 200 } : { k: 'p', s: [{ t }], c: t.length })) })) });
  const prev = book(['Portada'], [null, 'Celda uno', 'Celda dos', 'El ofi\u00adcio de escribir', 'Fin']);
  const move = relocator(prev, book(['Capítulo que antes no se leía'], ['Portada'], ['Celda uno · Celda dos', 'El oficio de escribir', 'Fin']));
  assert.deepEqual(move({ chapter: 1, block: 3 }), { chapter: 2, block: 1 });
  assert.deepEqual(move({ chapter: 1, block: 4 }), { chapter: 2, block: 2 });
  assert.deepEqual(move({ chapter: 0, block: 0 }), { chapter: 1, block: 0 });
  assert.deepEqual(relocator(prev, prev)({ chapter: 1, block: 0 }), { chapter: 1, block: 0 });
});
