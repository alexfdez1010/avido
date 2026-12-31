// What Windows-1252 has in the range where Latin-1 only has control characters.
const HIGH = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const BYTE_OF = new Map([...HIGH].map((c, i) => [c, 0x80 + i]));

const windowsChar = (byte: number) => (byte >= 0x80 && byte < 0xa0 ? HIGH[byte - 0x80] : String.fromCharCode(byte));

/** Files that mix encodings, or are declared wrongly, hold these as raw control characters. */
export function fixControlCharacters(text: string): string {
  return text.replace(/[\u0080-\u009f]/g, (c) => HIGH[c.charCodeAt(0) - 0x80]);
}

function collect(length: number, next: (i: number, push: (s: string) => void) => number): string {
  const out: string[] = [];
  let part = '';
  const push = (s: string) => {
    part += s;
    if (part.length > 4096) { out.push(part); part = ''; }
  };
  for (let i = 0; i < length;) i = next(i, push);
  return out.join('') + part;
}

/** Length of the UTF-8 sequence at `i`, or 0 when the bytes are something else. */
function sequence(bytes: Uint8Array, i: number): number {
  const b = bytes[i];
  const size = b < 0x80 ? 1 : b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
  if (i + size > bytes.length) return 0;
  for (let k = 1; k < size; k++) if ((bytes[i + k] & 0xc0) !== 0x80) return 0;
  if ((b === 0xe0 && bytes[i + 1] < 0xa0) || (b === 0xed && bytes[i + 1] > 0x9f) || (b === 0xf0 && bytes[i + 1] < 0x90) || (b === 0xf4 && bytes[i + 1] > 0x8f)) return 0;
  return size;
}

/** UTF-8 where any byte that is not valid is read as Windows-1252, the usual stray encoding. */
function decodeUtf8(bytes: Uint8Array): string {
  return collect(bytes.length, (i, push) => {
    const size = sequence(bytes, i);
    if (size <= 1) push(size ? String.fromCharCode(bytes[i]) : windowsChar(bytes[i]));
    else {
      let code = bytes[i] & (0xff >> (size + 1));
      for (let k = 1; k < size; k++) code = (code << 6) | (bytes[i + k] & 0x3f);
      push(String.fromCodePoint(code));
    }
    return i + Math.max(1, size);
  });
}

function decodeUtf16(bytes: Uint8Array, little: boolean): string {
  return collect(bytes.length - 1, (i, push) => {
    push(String.fromCharCode(little ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]));
    return i + 2;
  });
}

const DECLARED = /^[^>]{0,200}?encoding\s*=\s*["']([\w-]+)|<meta[^>]{0,200}?charset\s*=\s*["']?([\w-]+)/i;

function declaredEncoding(head: string): string {
  const m = DECLARED.exec(head.slice(0, 2048));
  return (m?.[1] ?? m?.[2] ?? '').toLowerCase();
}

/** Decodes a text file without trusting what it says about itself. */
export function decodeBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodeUtf16(bytes.subarray(2), true);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodeUtf16(bytes.subarray(2), false);
  if (bytes[0] === 0 && bytes[1]) return decodeUtf16(bytes, false);
  if (bytes[0] && bytes[1] === 0) return decodeUtf16(bytes, true);
  let i = 0;
  while (i < bytes.length) {
    const size = sequence(bytes, i);
    if (!size) break;
    i += size;
  }
  if (i < bytes.length) {
    const name = declaredEncoding(String.fromCharCode(...bytes.subarray(0, 2048)));
    if (name && !/^(utf-?8|us-ascii|iso-8859-1|latin-?1|windows-1252)$/.test(name)) {
      // Cyrillic, Central European or Asian encodings, where the engine knows them.
      try { return new TextDecoder(name).decode(bytes); } catch { /* Not in this engine. */ }
    }
  }
  return decodeUtf8(bytes);
}

/** Text already decoded as UTF-8 that has to be read again from its bytes. */
export function looksMisread(text: string): boolean {
  return /[\uFFFD\u0000]/.test(text);
}

const BROKEN = /[ÃÂ][\u0080-\u00bf]|â€|â\u0080/g;
const HIGH_RUN = /[\u0080-\u00ffŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™]{2,}/g;

/** Undoes UTF-8 that was read as Windows-1252 and saved again: "Ã©" for "é", "â€”" for "—". */
export function repairDoubleEncoding(text: string): string {
  if ((text.match(BROKEN)?.length ?? 0) < 3) return text;
  return text.replace(HIGH_RUN, (run) => {
    const bytes = Uint8Array.from([...run], (c) => BYTE_OF.get(c) ?? c.charCodeAt(0));
    let out = '';
    for (let i = 0; i < bytes.length;) {
      const size = sequence(bytes, i);
      const char = size > 1 ? decodeUtf8(bytes.subarray(i, i + size)) : '';
      // Letters with accents and punctuation. "É»" is also valid UTF-8, for a letter nobody uses.
      if (/^[\u00a0-\u024f\u2000-\u22ff]$/.test(char)) { out += char; i += size; }
      else { out += run[i]; i++; }
    }
    return out;
  });
}
