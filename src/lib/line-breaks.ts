import type { Span } from './types';

// A backslash left by Markdown or a converter where a line of verse ends. It needs a word or
// punctuation before it, so that a set difference (A \ B) or a path (C:\Books) stays as it is.
// The first group stands in for a lookbehind, which older versions of Safari cannot parse.
const STRAY = /(\p{L}{2}|[.,;!?…»”"’—])(?:\s+\\(?=\s|$)|\\(?=\s*\n|$))\s*|([.,;!?…»”"’—])\\\s+/gu;

/** Turns stray backslashes into line breaks, also when the text around them has another style. */
export function breakAtBackslashes(spans: Span[]): Span[] {
  const text = spans.map((s) => s.t).join('');
  if (!text.includes('\\')) return spans;
  const cuts = [...text.matchAll(STRAY)].map((m) => ({ from: m.index + (m[1] ?? m[2]).length, to: m.index + m[0].length }));
  if (!cuts.length) return spans;
  let start = 0;
  return spans.map((span) => {
    const end = start + span.t.length;
    let t = '';
    let at = start;
    for (const { from, to } of cuts) {
      if (to <= start || from >= end) continue;
      t += text.slice(at, Math.max(at, from));
      // One break per cut, in the span where it begins, and none at the end of the block.
      if (from >= start && to < text.length) t += '\n';
      at = Math.min(to, end);
    }
    t += text.slice(at, end);
    start = end;
    return { ...span, t };
  }).filter((s) => s.t.length > 0);
}
