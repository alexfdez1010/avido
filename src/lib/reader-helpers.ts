import type { Block, BookContent, Bookmark } from './types';

export type TapZone = 'prev' | 'toggle' | 'next';
export type TapZonePreference = 'standard' | 'oneHand' | 'swipeOnly';

export type SearchHit = {
  chapter: number;
  chapterTitle: string;
  block: number;
  before: string;
  match: string;
  after: string;
  progress: number;
};

export const DIMMER_MAX = 0.68;

/** Classify a tap coordinate inside the reader viewport according to the chosen zone preset. */
export function classifyTapZone(x: number, y: number, width: number, height: number, mode: TapZonePreference): TapZone {
  if (mode === 'swipeOnly' || width <= 0) return 'toggle';
  const rx = x / width;
  const ry = height > 0 ? y / height : 0.5;
  if (mode === 'oneHand') {
    if (rx < 0.25 && ry <= 0.35) return 'prev';
    if (rx < 0.25 || rx > 0.70) return 'next';
    return 'toggle';
  }
  if (rx < 0.25) return 'prev';
  if (rx > 0.70) return 'next';
  return 'toggle';
}

export function clampDimmer(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(DIMMER_MAX, Math.max(0, Math.round(value * 100) / 100));
}

export function clampFontSize(value: number, min = 12, max = 40): number {
  if (!Number.isFinite(value)) return 19;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function blockPlainText(block: Block): string {
  return (block.s?.map((s) => s.t).join('') ?? '').replace(/\s+/g, ' ').trim();
}

/** Map a normalized [0, 1] reading progress to the closest chapter and block inside a book. */
export function locationForProgress(content: BookContent, offsets: number[], progress: number): { chapter: number; block: number; charPos: number } {
  if (!content.chapters.length) return { chapter: 0, block: 0, charPos: 0 };
  const clamped = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const target = clamped * Math.max(0, content.totalChars);
  let ch = content.chapters.length - 1;
  for (let i = 0; i < content.chapters.length; i++) {
    const start = offsets[i] ?? 0;
    const end = start + content.chapters[i].chars;
    if (target <= end || i === content.chapters.length - 1) {
      ch = i;
      break;
    }
  }
  const chapter = content.chapters[ch];
  let acc = offsets[ch] ?? 0;
  let block = 0;
  for (let i = 0; i < chapter.blocks.length; i++) {
    const len = chapter.blocks[i].c;
    if (acc + len >= target) {
      block = i;
      break;
    }
    acc += len;
    block = i;
  }
  return { chapter: ch, block, charPos: Math.min(content.totalChars, Math.round(target)) };
}

function foldForSearch(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Search across all chapters using accent- and case-insensitive matching with contextual snippets. */
export function searchBookContent(content: BookContent, query: string, maxResults = 60): SearchHit[] {
  const needle = foldForSearch(query.trim());
  if (needle.length < 2 || !content.chapters.length) return [];
  const total = Math.max(1, content.totalChars);
  const hits: SearchHit[] = [];
  let charOffset = 0;

  for (let ci = 0; ci < content.chapters.length; ci++) {
    const ch = content.chapters[ci];
    let blockAcc = 0;
    for (let bi = 0; bi < ch.blocks.length; bi++) {
      const b = ch.blocks[bi];
      const text = blockPlainText(b);
      if (text) {
        // Fold character-by-character so hit indices stay aligned with original Spanish/Unicode characters.
        let folded = '';
        const starts: number[] = [];
        const ends: number[] = [];
        for (let idx = 0; idx < text.length; idx++) {
          const piece = foldForSearch(text[idx]);
          for (let k = 0; k < piece.length; k++) {
            starts.push(idx);
            ends.push(idx + 1);
            folded += piece[k];
          }
        }
        const found = folded.indexOf(needle);
        if (found >= 0) {
          const rawStart = starts[found];
          const rawEnd = ends[found + needle.length - 1];
          const ctxStart = Math.max(0, rawStart - 34);
          const ctxEnd = Math.min(text.length, rawEnd + 46);
          hits.push({
            chapter: ci,
            chapterTitle: ch.title,
            block: bi,
            before: (ctxStart > 0 ? '…' : '') + text.slice(ctxStart, rawStart),
            match: text.slice(rawStart, rawEnd),
            after: text.slice(rawEnd, ctxEnd) + (ctxEnd < text.length ? '…' : ''),
            progress: Math.min(1, (charOffset + blockAcc) / total),
          });
          if (hits.length >= maxResults) return hits;
        }
      }
      blockAcc += b.c;
    }
    charOffset += ch.chars;
  }
  return hits;
}

/** Find an existing bookmark near the current reading position so toggling removes duplicates cleanly. */
export function findMatchingBookmark(
  bookmarks: Bookmark[] | undefined,
  loc: { chapter: number; block: number; pdfPage?: number },
  isPdf: boolean
): Bookmark | undefined {
  if (!bookmarks?.length) return undefined;
  if (isPdf) {
    return bookmarks.find((bm) => bm.pdfPage === loc.pdfPage);
  }
  return bookmarks.find((bm) => bm.chapter === loc.chapter && Math.abs(bm.block - loc.block) <= 2);
}

/** Extract a concise bookmark excerpt from the current chapter and block. */
export function bookmarkExcerpt(content: BookContent | null, chapter: number, block: number, fallback: string): string {
  const ch = content?.chapters[chapter];
  if (!ch) return fallback;
  for (let i = Math.max(0, block); i < Math.min(ch.blocks.length, block + 3); i++) {
    const text = blockPlainText(ch.blocks[i]);
    if (text.length >= 12) return text.length > 140 ? `${text.slice(0, 137).trim()}…` : text;
  }
  const first = ch.blocks.map(blockPlainText).find((t) => t.length > 0);
  if (first) return first.length > 140 ? `${first.slice(0, 137).trim()}…` : first;
  return ch.title || fallback;
}
