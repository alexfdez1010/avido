/** Size in pixels read from the first bytes of a PNG, GIF, JPEG or WebP picture. */
export function imageSize(d: Uint8Array): { w: number; h: number } | undefined {
  const be = (i: number) => (d[i] << 8) | d[i + 1];
  const le = (i: number) => d[i] | (d[i + 1] << 8);
  if (d.length < 26) return undefined;
  if (d[0] === 0x89 && d[1] === 0x50) return { w: be(16) * 65536 + be(18), h: be(20) * 65536 + be(22) };
  if (d[0] === 0x47 && d[1] === 0x49) return { w: le(6), h: le(8) };
  if (d[0] === 0x52 && d[8] === 0x57 && d[12] === 0x56 && d.length >= 30) {
    if (d[15] === 0x20) return { w: le(26) & 0x3fff, h: le(28) & 0x3fff };
    if (d[15] === 0x58) return { w: 1 + le(24) + d[26] * 65536, h: 1 + le(27) + d[29] * 65536 };
    return undefined;
  }
  if (d[0] !== 0xff || d[1] !== 0xd8) return undefined;
  for (let i = 2; i + 8 < d.length;) {
    if (d[i] !== 0xff) return undefined;
    const marker = d[i + 1];
    if (marker === 0xff) { i++; continue; }
    // Start of frame, except the markers in that range that mean something else.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { w: be(i + 7), h: be(i + 5) };
    i += 2 + be(i + 2);
  }
  return undefined;
}
