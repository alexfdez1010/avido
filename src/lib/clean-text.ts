import { parseDocument } from 'htmlparser2';

import { fixControlCharacters } from './encoding';

const LIGATURES = ['ff', 'fi', 'fl', 'ffi', 'ffl', 'st', 'st'];
// Languages without spaces mark with it where a line may break.
const NEEDS_BREAKS = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]/;

/** Characters of fonts with their own encoding, which any other font draws as an empty box. */
function privateUse(c: string): string {
  const code = c.charCodeAt(0);
  if (code === 0xf0b7 || code === 0xf0a7 || code === 0xf0d8) return '•';
  if (code === 0xf0e0) return '→';
  // Small capitals and old style figures of Adobe fonts.
  if (code >= 0xf721 && code <= 0xf77a) return String.fromCharCode(code - 0xf700).toUpperCase();
  return c;
}

/** Entities escaped twice ("&amp;nbsp;") or that XML does not know ("&eacute;"). */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#\d{2,7}|#x[\da-f]{2,6}|[a-z][a-z\d]{1,30});/gi, (entity) => {
    const node = parseDocument(entity).children[0] as unknown as { data?: string } | undefined;
    // An unknown name keeps its semicolon and stays as it was.
    return node?.data && !node.data.endsWith(';') ? node.data : entity;
  });
}

/** Leaves in prose only what a reading font can draw and search can find. */
export function cleanText(raw: string): string {
  let text = decodeEntities(raw);
  // Plain ASCII, most of the text of most books, has nothing else to fix.
  if (!/[^\n\t\u0020-\u007e]/.test(text)) return text;
  text = fixControlCharacters(text)
    .replace(/[\u000b\u000c\r\u0085\u2028\u2029]/g, ' ')
    .replace(/[\u0000-\u0008\u000e-\u001f\u007f\u2060\ufeff\ufffc]/g, '')
    // A soft hyphen with a space after it is a word cut at the end of a printed line.
    .replace(/\u00ad(?:\s+(?=\p{Ll}))?/gu, '')
    .replace(/[\ufb00-\ufb06]/g, (c) => LIGATURES[c.charCodeAt(0) - 0xfb00])
    .replace(/[\uf000-\uf7ff]/g, privateUse);
  if (!NEEDS_BREAKS.test(text)) text = text.replace(/\u200b/g, '');
  return text.normalize('NFC');
}

/** One line of metadata, such as a title. */
export function cleanLabel(raw: string): string {
  return cleanText(decodeEntities(raw)).replace(/<\/?(?:i|em|b|strong|br|span|sup|sub)\b[^<>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
}

const SUPER = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUB = '₀₁₂₃₄₅₆₇₈₉';

/** Raises or lowers numbers, so that "10³" does not read "103" nor a note mark joins the word. */
export function shiftDigits(text: string, to: 'super' | 'sub'): string {
  if (!/^[\s\d,+\u2212-]*\d[\s\d,+\u2212-]*$/.test(text)) return text;
  const digits = to === 'super' ? SUPER : SUB;
  return text.replace(/\d/g, (d) => digits[Number(d)]).replace(/\+/g, to === 'super' ? '⁺' : '₊').replace(/[-\u2212]/g, to === 'super' ? '⁻' : '₋');
}
