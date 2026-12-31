import type { BookContent, BookLocation } from './types';

const LETTERS = 48;

function keyOf(content: BookContent, chapter: number, block: number): string {
  const spans = content.chapters[chapter]?.blocks[block]?.s;
  if (!spans) return '';
  return spans.map((s) => s.t).join('').slice(0, 300).normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase().slice(0, LETTERS);
}

/** Finds in `next` the paragraphs that were in `prev`, another reading of the same file. */
export function relocator(prev: BookContent, next: BookContent): (at: BookLocation) => BookLocation {
  const keys = next.chapters.map((ch, c) => ch.blocks.map((_, b) => keyOf(next, c, b)));
  return (at) => {
    const blocks = prev.chapters[at.chapter]?.blocks ?? [];
    // An image has no text to look for, so the next paragraph stands in for it.
    for (let ahead = 0; ahead < 12 && at.block + ahead < blocks.length; ahead++) {
      const key = keyOf(prev, at.chapter, at.block + ahead);
      if (key.length < 3) continue;
      let best: BookLocation | undefined;
      let distance = Infinity;
      keys.forEach((list, chapter) => list.forEach((other, block) => {
        const far = Math.abs(chapter - at.chapter) * 1e5 + Math.abs(block - at.block);
        if (far >= distance) return;
        if (other === key || (key.length >= 12 && other.length >= 12 && (other.startsWith(key) || key.startsWith(other)))) {
          best = { chapter, block: Math.max(0, block - ahead) };
          distance = far;
        }
      }));
      if (best) return best;
    }
    const chapter = Math.min(at.chapter, Math.max(0, next.chapters.length - 1));
    return { chapter, block: Math.min(at.block, Math.max(0, (next.chapters[chapter]?.blocks.length ?? 1) - 1)) };
  };
}
