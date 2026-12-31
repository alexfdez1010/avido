import { parseDocument } from 'htmlparser2';

import { cleanText, shiftDigits } from './clean-text';
import { applyMarks } from './inline-marks';
import { breakAtBackslashes } from './line-breaks';
import { lookOf, parseStyles, type Element, type Look, type Styles } from './styles';
import type { Block, BlockKind, Span } from './types';

type Node = {
  type: string;
  name?: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: Node[];
};

const SKIP = new Set(['head', 'script', 'style', 'title', 'meta', 'link', 'svg:title', 'nav', 'noscript', 'template', 'rp', 'annotation', 'annotation-xml', 'audio', 'video', 'iframe', 'textarea', 'select']);
const BLOCK_KIND: Record<string, BlockKind> = {
  p: 'p',
  div: 'p',
  section: 'p',
  article: 'p',
  body: 'p',
  header: 'p',
  footer: 'p',
  aside: 'p',
  figure: 'p',
  figcaption: 'p',
  dd: 'p',
  dt: 'p',
  td: 'p',
  th: 'p',
  tr: 'p',
  table: 'p',
  center: 'p',
  main: 'p',
  address: 'p',
  caption: 'p',
  summary: 'p',
  details: 'p',
  legend: 'p',
  fieldset: 'p',
  hgroup: 'p',
  dl: 'p',
  ul: 'p',
  ol: 'p',
  h1: 'h1',
  h2: 'h2',
  h3: 'h3',
  h4: 'h3',
  h5: 'h3',
  h6: 'h3',
  blockquote: 'q',
  li: 'li',
  pre: 'pre',
};

/** Drops the internal part of a DOCTYPE, which would show as text, and applies its entities. */
function withoutDoctype(source: string): string {
  const m = /<!DOCTYPE[^>[]*\[([\s\S]*?)\]\s*>/i.exec(source);
  if (!m) return source;
  const entities = new Map([...m[1].matchAll(/<!ENTITY\s+([\w.-]+)\s+(?:"([^"]*)"|'([^']*)')\s*>/g)].map((e) => [e[1], e[2] ?? e[3]]));
  const rest = source.slice(0, m.index) + source.slice(m.index + m[0].length);
  return entities.size ? rest.replace(/&([\w.-]+);/g, (all, name: string) => entities.get(name) ?? all) : rest;
}

// EPUB files are XHTML: <title/> is closed. Read as HTML, it would swallow the rest of the chapter.
const parseHtml = (html: string) =>
  parseDocument(withoutDoctype(html), { decodeEntities: true, lowerCaseTags: true, recognizeSelfClosing: true, recognizeCDATA: true }) as unknown as Node;

export function parseXml(xml: string): Node {
  return parseDocument(withoutDoctype(xml), { xmlMode: true, decodeEntities: true }) as unknown as Node;
}

export function findAll(node: Node, pred: (n: Node) => boolean, out: Node[] = []): Node[] {
  if (pred(node)) out.push(node);
  node.children?.forEach((c) => findAll(c, pred, out));
  return out;
}

export function localName(n: Node): string {
  const name = (n.name ?? '').toLowerCase();
  const idx = name.indexOf(':');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

export function textOf(n: Node): string {
  if (n.type === 'text') return n.data ?? '';
  return (n.children ?? []).map(textOf).join('');
}

export type ImageResolver = (src: string) => string | undefined;

const MONO = new Set(['code', 'kbd', 'samp', 'tt']);
const CODE_CLASS = /(^|[\s_-])(code|programlisting|screen|listing|sourcecode|codeblock|pre)(\d*)(?=[\s_-]|$)/i;
const RAW_WS = /white-space\s*:\s*(pre|break-spaces)/i;

type RawSpan = Span & { raw?: boolean };

const sameStyle = (a: Span, b: Span) => a.i === b.i && a.b === b.b && a.m === b.m;

function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && sameStyle(last, s)) last.t += s.t;
    else out.push({ ...s });
  }
  return out;
}

const textOfSpans = (spans: Span[]) => spans.map((s) => s.t).join('');

function codeLines(spans: RawSpan[]): Span[][] {
  const lines: Span[][] = [[]];
  for (const s of spans) {
    s.t
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .forEach((part, idx) => {
        if (idx > 0) lines.push([]);
        const line = lines[lines.length - 1];
        let t = part;
        if (!s.raw && line.length === 0) t = t.replace(/^[ \t]+/, '');
        t = t.replace(/\t/g, '    ').replace(/\u00a0/g, ' ');
        if (t) line.push({ t, ...(s.b ? { b: 1 as const } : {}) });
      });
  }
  for (const line of lines) {
    const last = line[line.length - 1];
    if (last) last.t = last.t.replace(/\s+$/, '');
  }
  const blank = (l: Span[]) => textOfSpans(l).trim() === '';
  while (lines.length && blank(lines[0])) lines.shift();
  while (lines.length && blank(lines[lines.length - 1])) lines.pop();
  return lines;
}

function joinLines(lines: Span[][]): Span[] {
  const out: Span[] = [];
  lines.forEach((line, idx) => {
    if (idx > 0) out.push({ t: '\n' });
    out.push(...line);
  });
  return mergeSpans(out).filter((s) => s.t.length > 0);
}

function dedent(spans: Span[]): Span[] {
  const lines: Span[][] = [[]];
  for (const s of spans) {
    s.t.split('\n').forEach((part, idx) => {
      if (idx > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ ...s, t: part });
    });
  }
  const indents = lines.map(textOfSpans).filter((t) => t.trim()).map((t) => /^ */.exec(t)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  if (cut === 0) return spans;
  const out = lines.map((line) => {
    let left = cut;
    const kept: Span[] = [];
    for (const s of line) {
      const n = Math.min(left, /^ */.exec(s.t)![0].length);
      const t = s.t.slice(n);
      left = t.length > 0 ? 0 : left - n;
      if (t) kept.push({ ...s, t });
    }
    return kept;
  });
  return joinLines(out);
}

const CODE_CHARS = /[{}<>=;|\\$#`~^]/g;

// Converters like Pandoc turn indented prose (typically block quotes) into <pre><code>.
function looksLikeProse(text: string): boolean {
  const body = text.replace(/\s+/g, '');
  if (body.length < 80) return false;
  const letters = (body.match(/\p{L}/gu) ?? []).length;
  const code = (body.match(CODE_CHARS) ?? []).length;
  const lines = text.split('\n').filter((l) => l.trim());
  const words = text.split(/\s+/).filter(Boolean).length;
  const stops = (text.match(/[,.;:!?…]["”»)]?(\s|$)/g) ?? []).length;
  const flags = /(^|\s)(--[a-z]|-[a-z](\s|$))/i.test(text);
  return !flags && letters / body.length > 0.85 && code / body.length < 0.005 && words / lines.length >= 6 && stops >= Math.max(2, words / 40);
}

function proseQuotes(spans: Span[]): Block[] {
  const out: Block[] = [];
  let cur: Span[] = [];
  const push = () => {
    const s = mergeSpans(cur.map((x) => ({ ...x, t: x.t.replace(/\s+/g, ' ') }))).filter((x) => x.t);
    if (s.length) {
      s[0].t = s[0].t.trimStart();
      s[s.length - 1].t = s[s.length - 1].t.trimEnd();
      const c = s.reduce((a, x) => a + x.t.length, 0);
      if (c) out.push({ k: 'q', s, c });
    }
    cur = [];
  };
  for (const span of spans) {
    span.t.split(/\n[ \t]*\n/).forEach((part, idx) => {
      if (idx > 0) push();
      if (part) cur.push({ ...span, t: part });
    });
  }
  push();
  return out;
}

/** Cuts a run of spans wherever its text matches, keeping the style of each piece. */
function splitSpans(spans: Span[], gap: RegExp): Span[][] {
  const text = textOfSpans(spans);
  const cuts = [...text.matchAll(gap)].map((m) => [m.index, m.index + m[0].length]);
  if (!cuts.length) return [spans];
  const bounds = [0, ...cuts.flat(), text.length];
  const out: Span[][] = [];
  for (let k = 0; k < bounds.length; k += 2) {
    const part: Span[] = [];
    let at = 0;
    for (const s of spans) {
      const t = s.t.slice(Math.max(0, bounds[k] - at), Math.max(0, bounds[k + 1] - at));
      if (t) part.push({ ...s, t });
      at += s.t.length;
    }
    if (part.length) out.push(part);
  }
  return out;
}

const PAGE_CLASS = /^(pagenum|page-?num(ber)?|pageno|pagebreak|page-?break)$/i;
const PAGE_TEXT = /^\W*(p(ág|g|age)?\.?\s*)?([\divxlc]+)?\W*$/i;

/** Marks where a page of the printed book began. The number would show up in the middle of a sentence. */
function isPageMark(n: Node, classes: string[]): boolean {
  const type = `${n.attribs?.['epub:type'] ?? ''} ${n.attribs?.role ?? ''}`;
  return (/\b(doc-)?pagebreak\b/.test(type) || classes.some((c) => PAGE_CLASS.test(c))) && PAGE_TEXT.test(textOf(n).trim());
}

const childNamed = (n: Node) => (n.children ?? []).filter((c) => c.type === 'tag');

/** A formula in one line, since the reader has no layout for it. */
function mathText(n: Node): string {
  if (n.type === 'text') return (n.data ?? '').replace(/\s+/g, ' ').trim();
  const name = localName(n);
  if (SKIP.has(name)) return '';
  const parts = childNamed(n);
  const group = (x: Node | undefined) => {
    const t = x ? mathText(x) : '';
    return /^[\p{L}\p{N}.,]*$/u.test(t) ? t : `(${t})`;
  };
  const script = (x: Node | undefined, to: 'super' | 'sub') => {
    const t = x ? mathText(x) : '';
    const shifted = shiftDigits(t, to);
    return !t || shifted !== t ? shifted : `${to === 'super' ? '^' : '_'}${group(x)}`;
  };
  const [a, b, c] = parts;
  if (name === 'mfrac') return `${group(a)}/${group(b)}`;
  if (name === 'msqrt') return `√(${parts.map(mathText).join('')})`;
  if (name === 'mroot') return `${script(b, 'super')}√(${mathText(a)})`;
  if (name === 'msup' || name === 'mover') return group(a) + script(b, 'super');
  if (name === 'msub' || name === 'munder') return group(a) + script(b, 'sub');
  if (name === 'msubsup' || name === 'munderover') return group(a) + script(b, 'sub') + script(c, 'super');
  if (name === 'mtr') return parts.map(mathText).join(' ');
  if (name === 'mtable') return parts.map(mathText).join('; ');
  const text = (n.children ?? []).map(mathText).join('');
  return name === 'mo' && /^[=<>≤≥≠≈+\u2212±×→∈]$/.test(text) ? ` ${text} ` : text;
}

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

function numberMark(n: number, type: string | undefined): string {
  let out = String(n);
  if (n > 0 && /^a$/i.test(type ?? '')) {
    out = '';
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out;
  } else if (n > 0 && /^i$/i.test(type ?? '')) {
    let left = n;
    out = '';
    for (const [value, letters] of ROMAN) for (; left >= value; left -= value) out += letters;
  }
  return `${type === 'A' || type === 'I' ? out.toUpperCase() : out}.`;
}

type List = { next?: number; step: number; type?: string; plain?: boolean };

const INLINE_TAGS = 'i|em|b|strong|u|s|sup|sub|span|small|a';
const ESCAPED_PAIR = new RegExp(`<(${INLINE_TAGS})(\\s[^<>]*)?>[^<]*</\\1>|<br\\s*/?>`, 'i');
const OTHER_TAG = new RegExp(`<(?!/?(?:${INLINE_TAGS}|br)\\b[^<>]*>)`, 'gi');

const QUOTE_START = /^\s*["“”«‹„‘'—]/;
const NO_STYLES = parseStyles([]);
const BLOCK_TAGS = new Set([...Object.keys(BLOCK_KIND), 'hr', 'img', 'image', 'svg']);

/** Cells of a table of data, or nothing when the table only gives the page its layout. */
function rowCells(row: Node): Node[] | undefined {
  const cells = childNamed(row).filter((c) => /^t[dh]$/.test(localName(c)) && textOf(c).trim());
  if (cells.length < 2 || cells.reduce((a, c) => a + textOf(c).trim().length, 0) > 400) return undefined;
  const simple = cells.every((c) => {
    const inner = findAll(c, (n) => n !== c && n.type === 'tag' && BLOCK_TAGS.has(localName(n)));
    return inner.length === 0 || (inner.length === 1 && /^(p|div)$/.test(localName(inner[0])));
  });
  return simple ? cells : undefined;
}

export function htmlToBlocks(html: string, resolveImage: ImageResolver, styles: Styles = NO_STYLES): Block[] {
  const doc = parseHtml(html);
  const blocks: Block[] = [];
  let spans: RawSpan[] = [];
  let style: { i: boolean; b: boolean; m: boolean } = { i: false, b: false, m: false };
  const trail: Element[] = [];
  const lists: List[] = [];
  /** Mark of the list item being read, until its first paragraph takes it. */
  let mark: string | undefined;
  let quotes = 0;

  // Code listings split over sibling elements (one <p class="code"> per line) are joined
  // back into one block: `true` always joins, a string joins only with the same source.
  type Join = boolean | string;
  let codeKey: string | undefined;
  let blankLines = 0;

  const pushBlock = (kind: BlockKind, s: Span[], join: Join) => {
    const chars = s.reduce((a, x) => a + x.t.length, 0);
    const last = blocks[blocks.length - 1];
    const joins = kind === 'pre' && last?.k === 'pre' && !!last.s && (join === true || (!!join && join === codeKey));
    if (!s.some((x) => /[^\s\u200b-\u200f]/.test(x.t))) {
      if (joins && kind === 'pre') blankLines++;
      return;
    }
    if (joins && last.s) {
      const gap = '\n'.repeat(1 + blankLines);
      last.s = mergeSpans([...last.s, { t: gap }, ...s]);
      last.c += chars + gap.length;
    } else {
      const block: Block = { k: kind, s, c: chars };
      if (kind === 'li' && mark !== '•') block.n = mark ?? '';
      if (kind === 'li') mark = '';
      blocks.push(block);
      codeKey = undefined;
    }
    blankLines = 0;
    if (kind === 'pre' && typeof join === 'string') codeKey = join;
  };

  const flush = (kind: BlockKind, join: Join = false) => {
    if (spans.length === 0) {
      if (kind === 'pre') pushBlock('pre', [], join);
      return;
    }
    const visible = spans.filter((s) => s.t.trim());
    if (kind === 'p' && visible.length > 0 && visible.every((s) => s.m)) {
      kind = 'pre';
      join = 'mono';
    }
    if (kind === 'pre') {
      pushBlock('pre', joinLines(codeLines(spans)), join);
      spans = [];
      return;
    }
    for (const part of tidy(spans, kind)) pushBlock(kind, part, false);
    spans = [];
  };

  /** Prose ready to draw: one entry per paragraph, since some books only separate them with <br/>. */
  const tidy = (source: RawSpan[], kind: BlockKind): Span[][] => {
    const joined: RawSpan[] = [];
    let end = '\n';
    for (const s of source) {
      // Spaces on both sides of a tag are one space.
      const t = !s.raw && /[ \n]$/.test(end) ? s.t.replace(/^ +/, '') : s.t;
      if (!t) continue;
      joined.push({ ...s, t });
      end = t;
    }
    let merged = mergeSpans(joined.map(({ raw: _raw, ...s }) => s));
    merged = merged.flatMap((s) => applyMarks(s));
    if (!merged.some((s) => s.m)) merged = breakAtBackslashes(merged); // Inline code keeps its backslashes.
    const text = textOfSpans(merged);
    const long = text.length > 3000 && (text.match(/\n/g)?.length ?? 0) >= 8;
    const gap = kind !== 'p' && kind !== 'q' ? undefined : long ? /[^\S\n]*\n\s*/g : /[^\S\n]*\n\s*\n\s*/g;
    return (gap ? splitSpans(merged, gap) : [merged]).map((part) => {
      if (part.length) {
        part[0].t = part[0].t.trimStart();
        part[part.length - 1].t = part[part.length - 1].t.trimEnd();
      }
      if (kind === 'li' && mark && part.length) {
        // The number or the bullet, typed by hand as well.
        const typed = mark === '•' ? /^[•·▪◦‣●○■]\s*/ : new RegExp(`^${mark.replace('.', '[.)]')}\\s+`, 'i');
        part[0].t = part[0].t.replace(typed, '');
      }
      return part.map((s) => ({ ...s, t: s.t.replace(/[ \t]*\n[ \t]*/g, '\n') })).filter((s) => s.t.length > 0);
    });
  };

  const push = (t: string, raw = false) => {
    const span: RawSpan = { t };
    if (style.i) span.i = 1;
    if (style.b) span.b = 1;
    if (style.m) span.m = 1;
    if (raw) span.raw = true;
    spans.push(span);
  };

  const newLine = () => spans.push({ t: '\n', raw: true });

  const pushText = (data: string, kind: BlockKind, pre: boolean) => {
    const prose = !pre && !style.m && kind !== 'pre';
    if (prose && data.includes('<') && ESCAPED_PAIR.test(data)) {
      // Tags escaped by mistake, which would be read as "<i>word</i>".
      const inner = parseHtml(data.replace(/&/g, '&amp;').replace(OTHER_TAG, '&lt;'));
      inner.children?.forEach((c) => walk(c, kind, pre));
      return;
    }
    const text = pre ? data : (prose ? cleanText(data) : data).replace(/[ \t\n\r\f]+/g, ' ');
    if (text) push(text, pre);
  };

  const pushImage = (n: Node, src: string, kind: BlockKind, after: string) => {
    const alt = (n.attribs?.alt ?? '').trim();
    // An ornate initial is part of its word, and a tiny numbered icon part of its sentence.
    if (/^["“«¿¡]?\p{L}$/u.test(alt) && /^\p{L}/u.test(after)) return push(alt);
    if (/^\d{1,2}$/.test(alt) && Number(n.attribs?.width) <= 32) return push(`(${alt})`);
    const resolved = resolveImage(src);
    if (!resolved) return;
    flush(kind);
    blocks.push({ k: 'img', src: resolved, c: 200 });
  };

  const walkChildren = (n: Node, kind: BlockKind, pre: boolean) => {
    n.children?.forEach((c, i) => {
      const name = c.type === 'tag' ? localName(c) : '';
      if (name === 'img' || name === 'image' || (name === 'object' && /^image\//.test(c.attribs?.type ?? ''))) {
        const src = c.attribs?.src ?? c.attribs?.['xlink:href'] ?? c.attribs?.href ?? c.attribs?.data;
        if (src) pushImage(c, src, kind, n.children?.slice(i + 1).map(textOf).join('') ?? '');
      } else walk(c, kind, pre);
    });
  };

  const walk = (n: Node, kind: BlockKind, pre: boolean) => {
    if (n.type === 'text') {
      pushText(n.data ?? '', kind, pre);
      return;
    }
    if (n.type !== 'tag' && n.type !== 'root') {
      walkChildren(n, kind, pre);
      return;
    }
    const name = localName(n);
    if (SKIP.has(name)) return;
    if (name === 'br') {
      newLine();
      return;
    }
    if (name === 'math') {
      const formula = mathText(n).replace(/ {2,}/g, ' ').trim();
      if (n.attribs?.display === 'block') flush(kind);
      if (formula) push(formula);
      if (n.attribs?.display === 'block') flush(kind);
      return;
    }
    const classes = (n.attribs?.class ?? '').split(/\s+/).filter(Boolean);
    if (isPageMark(n, classes)) return;
    trail.push({ name, id: n.attribs?.id, classes });
    const look = n.type === 'root' ? {} : lookOf(styles, trail, n.attribs?.style);
    if (!look.none && n.attribs?.hidden === undefined) walkVisible(n, name, look, kind, pre);
    trail.pop();
  };

  const walkVisible = (n: Node, name: string, look: Look, kind: BlockKind, pre: boolean) => {
    if (name === 'hr') {
      flush(kind);
      blocks.push({ k: 'hr', c: 0 });
      return;
    }
    const outer = style;
    const rawWs = name === 'pre' || RAW_WS.test(n.attribs?.style ?? '');
    // Word writes <o:p> inside its paragraphs.
    const blockKind = n.name === 'o:p' ? undefined : BLOCK_KIND[name];
    if (blockKind) {
      const isCode = blockKind === 'pre' || (blockKind === 'p' && (rawWs || CODE_CLASS.test(n.attribs?.class ?? '')));
      const inCode = kind === 'pre';
      flush(kind, inCode);
      const start = blocks.length;
      const inner: BlockKind = isCode ? 'pre' : blockKind === 'p' && kind !== 'p' ? kind : blockKind;
      const heading = /^h[1-6]$/.test(name);
      style = { ...outer, i: look.i ?? outer.i, b: heading ? outer.b : look.b ?? outer.b };
      const isList = name === 'ul' || name === 'ol';
      const outerMark = mark;
      if (isList) {
        const count = childNamed(n).filter((c) => localName(c) === 'li').length;
        const reversed = n.attribs?.reversed !== undefined;
        const first = parseInt(n.attribs?.start ?? '', 10);
        lists.push({
          next: name === 'ol' ? (Number.isFinite(first) ? first : reversed ? count : 1) : undefined,
          step: reversed ? -1 : 1,
          type: n.attribs?.type,
          plain: look.plainList,
        });
      }
      if (name === 'li') {
        const list = lists[lists.length - 1];
        const value = parseInt(n.attribs?.value ?? '', 10);
        mark = '•';
        if (list?.next !== undefined) {
          if (Number.isFinite(value)) list.next = value;
          mark = numberMark(list.next, list.type);
          list.next += list.step;
        }
        if (look.plainList ?? list?.plain) mark = '';
      }
      const cells = name === 'tr' && inner !== 'pre' ? rowCells(n) : undefined;
      if (cells) {
        cells.forEach((cell, i) => {
          if (i > 0) push(' · ');
          const plain = style;
          if (localName(cell) === 'th') style = { ...style, b: true };
          trail.push({ name: localName(cell), classes: [] });
          const only = childNamed(cell).length === 1 && /^(p|div)$/.test(localName(childNamed(cell)[0])) ? childNamed(cell)[0] : cell;
          const lead = spans.length;
          walkChildren(only, inner, pre);
          if (spans[lead]) spans[lead].t = spans[lead].t.trimStart();
          trail.pop();
          style = plain;
        });
      } else walkChildren(n, inner, pre || rawWs);
      const key = isCode && name !== 'pre' ? `${name}.${n.attribs?.class ?? ''}` : false;
      flush(inner, inCode || blocks.length > start || key);
      style = outer;
      if (isList) lists.pop();
      if (isList || name === 'li') mark = outerMark === undefined ? undefined : name === 'li' ? outerMark : '';
      return;
    }
    const isItalic = name === 'em' || name === 'i' || name === 'cite' || name === 'var' || name === 'dfn';
    const isBold = name === 'strong' || name === 'b';
    style = { i: look.i ?? (isItalic || outer.i), b: look.b ?? (isBold || outer.b), m: MONO.has(name) || outer.m };
    const prose = kind !== 'pre' && !pre && !style.m;
    const from = spans.length;
    const before = blocks.length;
    // Lines of verse are often a <span> each. A floating one is an ornate initial.
    const ownLine = prose && look.block && !look.float && textOf(n).trim().length > 2;
    if (ownLine && spans.length && !/\n$/.test(spans[spans.length - 1].t)) newLine();
    const quoted = name === 'q' && !styles.ownQuotes && !QUOTE_START.test(textOf(n));
    if (quoted) push(quotes++ % 2 ? '‘' : '“');
    if (name === 'rt' && prose && textOf(n).trim()) push('（');
    walkChildren(n, kind, pre || rawWs);
    if (name === 'rt' && prose && textOf(n).trim()) push('）');
    if (quoted) push(--quotes % 2 ? '’' : '”');
    const shift = name === 'sup' ? 'super' : name === 'sub' ? 'sub' : look.shift;
    if (shift && prose && blocks.length === before && spans.length === from + 1) spans[from].t = shiftDigits(spans[from].t, shift);
    if (ownLine && spans.length) newLine();
    style = outer;
  };

  walk(doc, 'p', false);
  flush('p');
  return blocks.flatMap((b) => {
    if (b.k !== 'pre' || !b.s) return [b];
    if (looksLikeProse(textOfSpans(b.s))) return proseQuotes(b.s);
    b.s = dedent(b.s);
    b.c = b.s.reduce((a, x) => a + x.t.length, 0);
    return [b];
  });
}
