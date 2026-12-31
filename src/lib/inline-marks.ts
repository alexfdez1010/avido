import type { Span } from './types';

type Options = { /** Real Markdown, with code and links. Otherwise only what a converter forgets. */ markdown?: boolean; /** Only _this_, the italics of plain text files. */ underscores?: boolean };

const OPEN = String.raw`(^|[\s([{¿¡"'“‘«—–-])`;
const CLOSE = String.raw`(?=$|[\s)\]}.,;:!?…"'”’»—–-])`;
const run = (mark: string, not: string) => `${OPEN}${mark}(?=[^\\s${not}])([^${not}]*[^\\s${not}])${mark}${CLOSE}`;
const MARKS: [RegExp, Partial<Span>][] = [
  [new RegExp(run(String.raw`\*\*\*`, '*')), { b: 1, i: 1 }],
  [new RegExp(String.raw`${OPEN}\*\*(?=[^\s*])((?:[^*]|\*(?!\*))*[^\s*]\*?)\*\*${CLOSE}`), { b: 1 }],
  // Two words at least: __init__ is a name.
  [new RegExp(String.raw`${OPEN}__(?=[^\s_])([^_]*\s[^_]*[^\s_])__${CLOSE}`), { b: 1 }],
  [new RegExp(run(String.raw`\*`, '*')), { i: 1 }],
  [new RegExp(run('_', '_')), { i: 1 }],
];
const UNDERSCORE = MARKS.slice(-1);

// Escaped marks wait here, out of the reach of the rules above.
const HOLD = 0xe000;
const ESCAPED = /\\([*_#[\]~`'"<>|!$.-])/g;
const LATEX = /\\[a-z]{2,}/i;

function marked(text: string, style: Span, marks: typeof MARKS): Span[] {
  let first: { m: RegExpExecArray; add: Partial<Span> } | undefined;
  for (const [re, add] of marks) {
    const m = re.exec(text);
    if (m && (!first || m.index + m[1].length < first.m.index + first.m[1].length)) first = { m, add };
  }
  if (!first) return text ? [{ ...style, t: text }] : [];
  const { m, add } = first;
  const before = text.slice(0, m.index + m[1].length);
  return [
    ...(before ? [{ ...style, t: before }] : []),
    ...marked(m[2], { ...style, ...add }, marks),
    ...marked(text.slice(m.index + m[0].length), style, marks),
  ];
}

/** Turns the marks of Markdown left in the text into the style they stand for. */
export function applyMarks(span: Span, { markdown, underscores }: Options = {}): Span[] {
  if (span.m || !(underscores ? /_/ : /[*_\\`\]]/).test(span.t)) return [span];
  if (underscores) return marked(span.t, span, UNDERSCORE);
  if (markdown && span.t.includes('`')) {
    const parts = span.t.split(/(`+)([\s\S]*?[^`])\1(?!`)/);
    // split() gives text, fence, code, text, fence, code…
    return parts.flatMap((t, i): Span[] => (i % 3 === 1 || !t ? [] : i % 3 === 2 ? [{ ...span, t: t.trim(), m: 1 }] : applyMarks({ ...span, t }, { markdown })));
  }
  let text = span.t;
  if (!LATEX.test(text)) text = text.replace(ESCAPED, (_, c: string) => String.fromCharCode(HOLD + c.charCodeAt(0)));
  text = text.replace(/!?\[([^\][]*)\]\((?:https?:|mailto:|#|\.{0,2}\/|[\w%-]+\.x?html?)[^\s()]*(?:\s+"[^"]*")?\)/g, '$1');
  return marked(text, span, MARKS).map((s) => ({ ...s, t: s.t.replace(/[\ue021-\ue07e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HOLD)) }));
}
