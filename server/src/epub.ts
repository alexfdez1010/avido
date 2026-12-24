import { ApiError } from './http';
import { readZip, type Zip } from './zip';

const MAX_XML_BYTES = 4 * 1024 * 1024;

export type Attributes = Record<string, string | undefined>;
export type Epub = { zip: Zip; opf: string; /** Folder of the package file, with its final slash. */ base: string };

/** Opens a stored file as a ZIP. Undefined when damaged. A storage failure throws, so that it is tried again. */
export function openZip(bucket: R2Bucket, book: { key: string; size: number }): Promise<Zip | undefined> {
  return readZip(book.size, async (offset, length) => {
    const object = await bucket.get(book.key, { range: { offset, length } });
    if (!object) throw new ApiError('not_found');
    return new Uint8Array(await object.arrayBuffer());
  });
}

/** Same rules as `openPackage` in src/lib/epub.ts. */
export async function readPackage(zip: Zip): Promise<Epub | undefined> {
  const text = async (path: string) => {
    const bytes = await zip.read(path, MAX_XML_BYTES);
    return bytes && new TextDecoder().decode(bytes).replace(/<!--[^]*?-->/g, '');
  };
  const container = await text('META-INF/container.xml');
  const opfPath = container && tags(container, 'rootfile')[0]?.['full-path'];
  const opf = opfPath && (await text(opfPath));
  return opf ? { zip, opf, base: opfPath.slice(0, opfPath.lastIndexOf('/') + 1) } : undefined;
}

/** Attributes of every element with that name, with or without a namespace prefix. */
export function tags(xml: string, name: string): Attributes[] {
  return [...xml.matchAll(new RegExp(`<(?:[\\w.-]+:)?${name}(\\s[^>]*)>`, 'gi'))].map(([, inside = '']) =>
    Object.fromEntries([...inside.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, a, b]) => [key, unescapeXml(a ?? b ?? '')])),
  );
}

/** Text of the first element with that name, without the markup inside it. */
export function textOf(xml: string, name: string): string | undefined {
  const inside = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([^]*?)</(?:[\\w.-]+:)?${name}\\s*>`, 'i').exec(xml)?.[1];
  return inside === undefined ? undefined : unescapeXml(inside.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim() || undefined;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(value: string): string {
  return value.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d{1,7})|#x([\da-f]{1,6}));/gi, (all, name?: string, decimal?: string, hex?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = decimal ? Number(decimal) : parseInt(hex ?? '', 16);
    return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });
}
