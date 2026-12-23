type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;
type Entry = { offset: number; packed: number; size: number; method: number };

export type Zip = {
  /** Undefined when the file is missing, damaged or larger than `limit`. */
  read(path: string, limit: number): Promise<Uint8Array | undefined>;
};

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
const MAX_DIRECTORY = 16 * 1024 * 1024;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Reads single files of a ZIP by ranges, so a large book is never held in memory. No ZIP64. */
export async function readZip(size: number, readRange: ReadRange): Promise<Zip | undefined> {
  if (size < END_SIZE) return undefined;
  const tailLength = Math.min(size, END_SIZE + MAX_COMMENT);
  const tail = view(await readRange(size - tailLength, tailLength));
  let end = tail.byteLength - END_SIZE;
  while (end >= 0 && tail.getUint32(end, true) !== END) end--;
  if (end < 0) return undefined;

  const length = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (!length || length > MAX_DIRECTORY || start + length > size) return undefined;
  const bytes = await readRange(start, length);
  const directory = view(bytes);

  const entries = new Map<string, Entry>();
  for (let at = 0; at + 46 <= bytes.length && directory.getUint32(at, true) === CENTRAL; ) {
    const nameLength = directory.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      method: directory.getUint16(at + 10, true),
      packed: directory.getUint32(at + 20, true),
      size: directory.getUint32(at + 24, true),
      offset: directory.getUint32(at + 42, true),
    });
    at += 46 + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
  }

  return {
    async read(path, limit) {
      const name = entries.has(path) ? path : [...entries.keys()].find((key) => key.toLowerCase() === path.toLowerCase());
      const entry = name === undefined ? undefined : entries.get(name);
      if (!entry || !entry.packed || entry.size > limit || entry.packed > limit || entry.offset + 30 > size) return undefined;
      const local = view(await readRange(entry.offset, 30));
      if (local.byteLength < 30 || local.getUint32(0, true) !== LOCAL) return undefined;
      const from = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
      if (from + entry.packed > size) return undefined;
      const packed = await readRange(from, entry.packed);
      if (entry.method === 0) return packed;
      return entry.method === 8 ? inflate(packed, entry.size) : undefined;
    },
  };
}

/** Stops at the declared size, so a crafted file cannot expand without end. */
async function inflate(packed: Uint8Array, size: number): Promise<Uint8Array | undefined> {
  const out = new Uint8Array(size);
  let length = 0;
  try {
    for await (const chunk of new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))) {
      if (length + chunk.length > size) return undefined;
      out.set(chunk, length);
      length += chunk.length;
    }
  } catch {
    return undefined;
  }
  return length === size ? out : undefined;
}
