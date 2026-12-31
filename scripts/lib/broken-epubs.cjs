/**
 * Synthetic EPUBs with the mistakes found in books around the internet.
 *
 * `node scripts/lib/broken-epubs.cjs <folder>` writes them, to look at them in the app.
 */
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const JSZip = require('jszip');

const page = (body, head = '<title>t</title>') =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head>${head}</head><body>${body}</body></html>`;

function crc32(data) {
  let c = ~0;
  for (const b of data) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
}

/** A grey PNG of the size asked for. */
function png(w, h) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  const rows = Buffer.alloc((w + 1) * h, 0x88);
  for (let y = 0; y < h; y++) rows[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/**
 * `files` maps names to contents. `spine` lists [name, type] in reading order; by default, every page.
 * `raw` replaces parts of the package that are normally generated.
 */
async function epub({ title = 'Libro', files, spine, raw = {} }) {
  const zip = new JSZip();
  const pages = spine ?? Object.keys(files).filter((n) => /html$/.test(n)).map((n) => [n, 'application/xhtml+xml']);
  const listed = new Set(pages.map(([n]) => n));
  const typeOf = (n) => (/png$/.test(n) ? 'image/png' : /css$/.test(n) ? 'text/css' : 'application/octet-stream');
  const manifest = [...pages, ...Object.keys(files).filter((n) => !listed.has(n) && !n.startsWith('META-INF')).map((n) => [n, typeOf(n)])];
  zip.file('mimetype', 'application/epub+zip');
  if (raw.container !== null) zip.file('META-INF/container.xml', raw.container ?? '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
  zip.file('OEBPS/content.opf', raw.opf ?? `<?xml version="1.0"?><package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>${raw.title ?? escapeXml(title)}</dc:title><dc:creator>Avido QA</dc:creator></metadata>
<manifest>${manifest.map(([n, t], i) => `<item id="i${i}" href="${escapeXml(raw.href?.(n) ?? n)}" media-type="${t}"/>`).join('')}</manifest>
<spine>${raw.spine ?? pages.map((_, i) => `<itemref idref="i${i}"/>`).join('')}</spine></package>`);
  for (const [name, data] of Object.entries(files)) zip.file(name.startsWith('META-INF') ? name : `OEBPS/${raw.stored?.(name) ?? name}`, data);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const latin1 = (s) => Buffer.from(s, 'latin1');
const utf16 = (s) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
/** UTF-8 read as Windows-1252 and saved again. */
const twice = (s) => Buffer.from(new TextDecoder('windows-1252').decode(Buffer.from(s, 'utf8')), 'utf8');

/**
 * Every case has the HTML of a page and what the reader should show, one entry per block. An entry
 * is its text, with *italic* and **bold** marked, a prefix for its kind and [n] for a list mark.
 */
const PAGES = {
  'self-closed tags': {
    head: '<title/><script src="x.js"/><style/>',
    html: '<p>Uno<a id="k"/> dos<i/> tres.</p><p/><p>Cuatro<b/> cinco.</p>',
    want: ['Uno dos tres.', 'Cuatro cinco.'],
  },
  'cdata and own entities': { doctype: '<!DOCTYPE html [ <!ENTITY casa "la casa"> ]>', html: '<p>En &casa; azul.</p><p><![CDATA[Uno & dos]]></p>', want: ['En la casa azul.', 'Uno & dos'] },
  'entities escaped twice': { html: '<p>Lope&amp;nbsp;de Vega &amp;mdash; caf&amp;eacute; &amp;#8220;s&#237;&amp;#8221; AT&amp;amp;T</p>', want: ['Lope\u00a0de Vega — café “sí” AT&T'] },
  'entities without a semicolon or from windows': { html: '<p>caf&eacute &#151; &#147;hola&#148; &#133;</p>', want: ['café — “hola” …'] },
  'tags escaped by mistake': { html: '<p>Una &lt;i&gt;palabra&lt;/i&gt; y &lt;b&gt;otra&lt;/b&gt;.&lt;br/&gt;Fin de List&lt;T&gt;.</p>', want: ['Una *palabra* y **otra**.\nFin de List<T>.'] },
  'invisible characters': { html: '<p>es\u00adpe\u00adcial, Home\u00ad ro, fre\u200bquente, uni\u2060do\ufeff y \ufffcya\u0007.</p>', want: ['especial, Homero, frequente, unido y ya.'] },
  'ligatures and loose accents': { html: '<p>o\ufb01cina, a\ufb04uir, cancio\u0301n, nin\u0303o</p>', want: ['oficina, affluir, canción, niño'] },
  'private characters of fonts': { html: '<p>\uf0b7 Uno \uf0e0 dos, a\uf731\uf732</p>', want: ['• Uno → dos, a12'] },
  'windows control characters': { html: '<p>\u0093Hola\u0094 \u0096 dijo\u0085</p>', want: ['“Hola” – dijo…'] },
  'spaces around tags': { html: '<p>Uno <i> dos </i> <b> tres</b>\n\t cuatro</p>', want: ['Uno *dos* **tres** cuatro'] },
  'empty paragraphs': { html: '<p>&nbsp;</p><p>\u200b</p><p><br/></p><p>Texto</p><div> </div>', want: ['Texto'] },
  'paragraphs made of line breaks': { html: 'Uno.<br/><br/>Dos<br/>tres.<br/>&nbsp;<br/><i>Cuatro.</i>', want: ['Uno.', 'Dos\ntres.', '*Cuatro.*'] },
  'markdown left behind': { html: '<p>Una **palabra fuerte**, *otra* y _otra más_. \\*Nota\\* de [la web](https://example.com).</p><p>f**k, x**2, snake_case_name y __init__</p>', want: ['Una **palabra fuerte**, *otra* y *otra más*. \\*Nota\\* de la web.', 'f\\*\\*k, x\\*\\*2, snake_case_name y __init__'] },
  'styles of the sheet': {
    css: '.it{font-style:italic} span.bd{font-weight:700} .no{display:none} em.calibre1{font-style:normal} p.x span{font-style:italic} .v{display:block} .cap{display:block;float:left} @media amzn-mobi{.it{display:none}}',
    html: '<p>Un <span class="it">libro</span> <span class="bd">bueno</span> <em class="calibre1">normal</em><span class="no">oculto</span>.</p><p class="x">Y <span>otro</span>.</p><p><span class="v">Primer verso</span><span class="v">Segundo verso</span></p><p><span class="cap">E</span>n un lugar <span style="font-style: italic">de</span></p><p hidden="">No</p>',
    want: ['Un *libro* **bueno** normal.', 'Y *otro*.', 'Primer verso\nSegundo verso', 'En un lugar *de*'],
  },
  'initial as a picture': { html: '<p><img src="cap.png" alt="E"/>n un lugar de la Mancha</p>', want: ['En un lugar de la Mancha'] },
  'numbered lists': {
    html: '<ol><li>Uno<ul><li>• Dentro</li></ul></li><li><p>Dos</p><p>Sigue</p></li></ol><ol start="3" type="a"><li>c. Tres</li><li value="9">Nueve</li></ol><ol type="I" start="4"><li>Cuatro</li></ol><ul style="list-style: none"><li>Libre</li></ul><ul><li>Punto</li></ul>',
    want: ['li[1.] Uno', 'li Dentro', 'li[2.] Dos', 'li[] Sigue', 'li[c.] Tres', 'li[i.] Nueve', 'li[IV.] Cuatro', 'li[] Libre', 'li Punto'],
  },
  'tables': {
    html: '<table><caption>Países</caption><tr><th>País</th><th>Capital</th></tr><tr><td>Francia</td><td><p>París</p></td></tr></table><table><tr><td><p>Uno.</p><p>Dos.</p></td><td>Tres.</td></tr></table>',
    want: ['Países', '**País** · **Capital**', 'Francia · París', 'Uno.', 'Dos.', 'Tres.'],
  },
  'raised and lowered numbers': { html: '<p>Fin de frase.<sup><a href="#n">12</a></sup> 10<sup>-3</sup> m, H<sub>2</sub>O, 1<sup>er</sup> y nota<sup>[4]</sup></p>', want: ['Fin de frase.¹² 10⁻³ m, H₂O, 1er y nota[4]'] },
  'numbers of the printed page': { html: '<p>Iba <span epub:type="pagebreak" id="p12">12</span>por la calle <span class="pagenum">[Pg 13]</span>mayor <span class="pagenum">larga</span>.</p>', want: ['Iba por la calle mayor larga.'] },
  'formulas': { html: '<p>Sea <math><msup><mi>x</mi><mn>2</mn></msup><mo>=</mo><mfrac><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mn>2</mn></mfrac><annotation>x^2</annotation></math>.</p>', want: ['Sea x² = (a + b)/2.'] },
  'ruby and quotes': { html: '<p><ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby> y <q>una <q>cita</q></q></p>', want: ['漢字（かんじ） y “una ‘cita’”'] },
  'tags from Word and with a prefix': { html: '<p>Uno<o:p> </o:p>dos</p><xhtml:p>Tres</xhtml:p><P>CUATRO</P>', want: ['Uno dos', 'Tres', 'CUATRO'] },
  'tags left open': { html: '<p>Uno<p>Dos <i>tres<p>Cuatro</i>', want: ['Uno', 'Dos *tres*', '*Cuatro*'] },
  'content that needs a player': { html: '<p>Antes</p><video src="x">Tu lector no admite vídeo</video><p>Después</p>', want: ['Antes', 'Después'] },
  'pictures of a pixel': { html: '<p>Uno</p><p><img src="pixel.png"/></p><p><img src="figure.png" alt="Figura"/></p><p><img src="lost.png"/>Dos</p>', want: ['Uno', 'img 40x30', 'Dos'] },
  'code stays as it was': { html: '<pre>a \\\n  **b** &amp;nbsp; _c_</pre><p>Usa <code>**x** &amp;amp;</code></p>', want: ['pre a \\\n  \\*\\*b\\*\\* &nbsp; _c_', 'Usa `**x** &amp;`'] },
};

const pictures = { 'pixel.png': png(1, 1), 'figure.png': png(40, 30), 'cap.png': png(60, 60) };

function pageOf({ head = '<title>t</title>', html, css, doctype }) {
  const source = page(html, head + (css ? `<style type="text/css">/* c */ ${css}</style>` : ''));
  return doctype ? source.replace('<!DOCTYPE html>', doctype) : source;
}

const SPANISH = '<p>El niño comió piñas — «qué rico», dijo José…</p>';

/** Whole books that are broken in the package and not in a page. `want` has the blocks of all chapters. */
const BOOKS = {
  'windows-1252 declared': { files: { 'a.xhtml': latin1('<?xml version="1.0" encoding="windows-1252"?><html><body><p>El niño comió piñas \x97 «qué rico»</p></body></html>') }, want: ['El niño comió piñas — «qué rico»'] },
  'windows-1252 that says it is UTF-8': { files: { 'a.xhtml': latin1(page('<p>El niño comió piñas \x97 \x93rico\x94</p>')) }, want: ['El niño comió piñas — “rico”'] },
  'UTF-8 with a few stray bytes': { files: { 'a.xhtml': Buffer.concat([Buffer.from('<html><body><p>El niño '), Buffer.from([0x93]), Buffer.from('comió'), Buffer.from([0x94]), Buffer.from('</p></body></html>')]) }, want: ['El niño “comió”'] },
  'UTF-16': { files: { 'a.xhtml': utf16(page(SPANISH)) }, want: ['El niño comió piñas — «qué rico», dijo José…'] },
  'encoded twice': { files: { 'a.xhtml': twice(page(SPANISH)) }, want: ['El niño comió piñas — «qué rico», dijo José…'] },
  'names with percent signs, accents and capitals': {
    files: { '100%.xhtml': page('<p>Uno</p>'), 'capítulo 2.xhtml': page('<p>Dos</p>'), 'Text/Tres.xhtml': page('<p><img src="..\\figure.png"/>Tres</p>'), 'figure.png': png(40, 30) },
    raw: { stored: (n) => (n === 'capítulo 2.xhtml' ? n.normalize('NFD') : n), href: (n) => (n.startsWith('Text') ? 'text/tres.xhtml' : n) },
    want: ['Uno', 'Dos', 'img 40x30', 'Tres'],
  },
  'names stored with their escapes': { files: { 'cap 1.xhtml': page('<p>Uno</p>') }, raw: { stored: () => 'cap%201.xhtml', href: () => 'cap%201.xhtml' }, want: ['Uno'] },
  'no container': { files: { 'a.xhtml': page('<p>Uno</p>') }, raw: { container: null }, want: ['Uno'] },
  'empty reading order': { files: { 'a.xhtml': page('<p>Uno</p>'), 'b.xhtml': page('<p>Dos</p>') }, raw: { spine: '' }, want: ['Uno', 'Dos'] },
  'picture as a chapter': { files: { 'cover.png': png(40, 30), 'a.xhtml': page('<p>Uno</p>') }, spine: [['cover.png', 'image/png'], ['a.xhtml', 'application/xhtml+xml']], want: ['img 40x30', 'Uno'] },
  'picture inside the page': { files: { 'a.xhtml': page(`<p><img src="data:image/png;base64,${png(40, 30).toString('base64')}"/></p><p>Uno</p>`) }, want: ['img 40x30', 'Uno'] },
  'styles in a file': {
    files: { 'css/s.css': '@charset "utf-8"; .i, .j { font-style: italic }', 'text/a.xhtml': page('<p>Un <span class="j">libro</span></p>', '<title>t</title><link rel="stylesheet" href="../css/s.css"/>') },
    want: ['Un *libro*'],
  },
  'title with entities': { title: 'Crimen', files: { 'a.xhtml': page('<p>Uno</p>') }, raw: { title: 'Crimen &amp;amp; castigo: edici&oacute;n &lt;i&gt;nueva&lt;/i&gt;' }, wantTitle: 'Crimen & castigo: edición nueva', want: ['Uno'] },
};

module.exports = { BOOKS, PAGES, epub, page, pageOf, pictures, png };

if (require.main === module) {
  const folder = path.resolve(process.argv[2] ?? 'artifacts/broken-epubs');
  mkdirSync(folder, { recursive: true });
  (async () => {
    const files = { ...pictures };
    Object.entries(PAGES).forEach(([name, c], i) => { files[`p${String(i).padStart(2, '0')}.xhtml`] = pageOf({ ...c, html: `<h2>${name}</h2>${c.html}` }); });
    writeFileSync(path.join(folder, 'Paginas rotas.epub'), await epub({ title: 'Páginas rotas', files }));
    for (const [name, c] of Object.entries(BOOKS)) writeFileSync(path.join(folder, `${name}.epub`), await epub({ title: name, ...c }));
    console.log(folder);
  })();
}
