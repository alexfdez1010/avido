import { File } from 'expo-file-system';

import { cleanLabel, cleanText } from './clean-text';
import { decodeBytes, looksMisread, repairDoubleEncoding } from './encoding';
import { applyMarks } from './inline-marks';
import { breakAtBackslashes } from './line-breaks';
import type { Block, BookContent, Chapter } from './types';
import { CONTENT_VERSION } from './types';
import { tx } from '@/i18n';

const HEADING_RE =
  /^(cap[ií]tulo|chapter|parte|part|libro|book|pr[oó]logo|prologue|ep[ií]logo|epilogue|introducci[oó]n|introduction|acto|act|canto)\b[^\n]{0,80}$/i;
const ROMAN_RE = /^(?=[MDCLXVI])M*(C[MD]|D?C{0,3})(X[CL]|L?X{0,3})(I[XV]|V?I{0,3})\.?$/;

export async function readTextFile(uri: string): Promise<string> {
  const file = new File(uri);
  const text = await file.text();
  return repairDoubleEncoding(looksMisread(text) ? decodeBytes(await file.bytes()) : text);
}

function stripGutenberg(text: string): string {
  const start = text.search(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n/i);
  let body = text;
  if (start >= 0) body = body.slice(body.indexOf('\n', start) + 1);
  const end = body.search(/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i);
  if (end >= 0) body = body.slice(0, end);
  return body;
}

function block(k: Block['k'], text: string, md: boolean): Block {
  const spans = applyMarks({ t: cleanText(text) }, md ? { markdown: true } : { underscores: true });
  const s = spans.some((x) => x.m) ? spans : breakAtBackslashes(spans);
  return { k, s, c: s.reduce((a, x) => a + x.t.length, 0) };
}

const FENCE = /^ {0,3}(```+|~~~+)[^\n]*\n([\s\S]*?)(?:\n {0,3}\1[ \t]*$|$(?![\s\S]))/gm;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?(?:[ \t]*\{[#.][^}]*\})?[ \t]*$/;

type Part = { text: string; code?: boolean };

/** Listings stay whole, whatever they contain, and a heading does not need blank lines around it. */
function markdownParts(text: string): Part[] {
  const out: Part[] = [];
  const prose = (from: number, to: number) => {
    const body = text.slice(from, to).replace(/^( {0,3}#{1,6}[ \t].*)$/gm, '\n$1\n').replace(/<br\s*\/?>\n?/gi, '\\\n');
    for (const para of body.split(/\n\s*\n/)) out.push({ text: para });
  };
  let at = 0;
  for (const m of text.matchAll(FENCE)) {
    prose(at, m.index);
    out.push({ text: m[2], code: true });
    at = m.index + m[0].length;
  }
  prose(at, text.length);
  return out;
}

const ITEM = /^\s*(?:[-*+]|(\d{1,3}[.)]))\s+/;

function listItems(para: string): Block[] {
  const items: { mark?: string; lines: string[] }[] = [];
  for (const line of para.split('\n').filter((l) => l.trim())) {
    const m = ITEM.exec(line);
    if (m) items.push({ mark: m[1], lines: [line.slice(m[0].length)] });
    else items[items.length - 1].lines.push(line);
  }
  return items.map((it) => ({ ...block('li', joinMarkdownLines(it.lines.join('\n')), true), ...(it.mark ? { n: it.mark } : {}) }));
}

/** Joins the lines of a paragraph, except where Markdown asks for a break: `\` or two spaces at the end. */
function joinMarkdownLines(para: string): string {
  return para
    .trim()
    .replace(/[ \t]*(?:\\| {2})[ \t]*\n\s*/g, '\u0000')
    .replace(/\s+/g, ' ')
    .replace(/ ?\u0000 ?/g, '\n');
}

export function parsePlainText(raw: string, markdown: boolean, fallbackTitle: string): BookContent {
  const text = stripGutenberg(raw.replace(/\r\n?/g, '\n')).replace(/\u00a0/g, ' ');
  const lines = text.split('\n');
  const blankRatio = lines.filter((l) => l.trim() === '').length / Math.max(1, lines.length);
  const paragraphs: Part[] =
    markdown && (blankRatio > 0.05 || /^ {0,3}#{1,6} /m.test(text))
      ? markdownParts(text)
      : (blankRatio > 0.05 ? text.split(/\n\s*\n+/) : lines).map((t) => ({ text: t }));

  const chapters: Chapter[] = [];
  let current: Chapter = { title: '', blocks: [], chars: 0 };
  const push = () => {
    if (current.blocks.length) {
      current.chars = current.blocks.reduce((a, b) => a + b.c, 0);
      chapters.push(current);
    }
  };

  for (const { text: para, code } of paragraphs) {
    const clean = para.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim();
    if (!clean) continue;
    if (markdown) {
      if (code || /^\n*( {4}|\t)/.test(para)) {
        const t = para.replace(/^\n+|\s+$/g, '').replace(/^( {4}|\t)/gm, code ? '$1' : '');
        current.blocks.push({ k: 'pre', s: [{ t }], c: t.length });
        continue;
      }
      const h = HEADING.exec(para.trim());
      if (h) {
        const level = h[1].length;
        if (level <= 2) {
          push();
          current = { title: cleanLabel(block('h1', h[2], true).s!.map((x) => x.t).join('')), blocks: [], chars: 0 };
        }
        current.blocks.push(block(level === 1 ? 'h1' : level === 2 ? 'h2' : 'h3', h[2].trim(), true));
        continue;
      }
      if (/^([-*_] ?){3,}$/.test(clean)) {
        current.blocks.push({ k: 'hr', c: 0 });
        continue;
      }
      if (/^>\s?/.test(clean)) {
        current.blocks.push(block('q', joinMarkdownLines(para.replace(/^\s*>[ \t]?/gm, '')), true));
        continue;
      }
      if (ITEM.test(para)) {
        current.blocks.push(...listItems(para));
        continue;
      }
      current.blocks.push(block('p', joinMarkdownLines(para), true));
      continue;
    }
    if (clean.length < 90 && (HEADING_RE.test(clean) || ROMAN_RE.test(clean))) {
      push();
      current = { title: clean, blocks: [block('h2', clean, false)], chars: 0 };
      continue;
    }
    if (/^[*\s]{3,}$/.test(clean)) {
      current.blocks.push({ k: 'hr', c: 0 });
      continue;
    }
    current.blocks.push(block('p', clean, false));
  }
  push();

  let result = chapters;
  if (result.length <= 1) {
    const all = result[0]?.blocks ?? [];
    result = [];
    const size = 80;
    for (let i = 0; i < all.length; i += size) {
      const blocks = all.slice(i, i + size);
      result.push({ title: `${tx('Parte', 'Part')} ${result.length + 1}`, blocks, chars: blocks.reduce((a, b) => a + b.c, 0) });
    }
  }
  result.forEach((c, i) => {
    if (!c.title) c.title = i === 0 ? tx('Inicio', 'Start') : `${tx('Sección', 'Section')} ${i + 1}`;
  });

  return {
    v: CONTENT_VERSION,
    title: fallbackTitle,
    chapters: result,
    totalChars: result.reduce((a, c) => a + c.chars, 0),
  };
}
