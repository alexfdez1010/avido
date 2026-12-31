import { File } from 'expo-file-system';
import JSZip from 'jszip';

import { cleanLabel } from './clean-text';
import { decodeBytes, looksMisread, repairDoubleEncoding } from './encoding';
import { findAll, htmlToBlocks, localName, parseXml, textOf } from './html';
import { imageSize } from './image-size';
import { bookDir } from './paths';
import { parseStyles, type Styles } from './styles';
import type { Block, BookContent, Chapter } from './types';
import { CONTENT_VERSION } from './types';
import { tx } from '@/i18n';

type ManifestItem = { id: string; href: string; type: string; props: string };

type Package = {
  zip: JSZip;
  opfDir: string;
  title?: string;
  author?: string;
  manifest: Map<string, ManifestItem>;
  spine: string[];
  tocId?: string;
  coverHref?: string;
};

function dirname(path: string) {
  const i = path.lastIndexOf('/');
  return i >= 0 ? path.slice(0, i + 1) : '';
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path; // A plain name with a percent sign.
  }
}

export function resolvePath(base: string, rel: string): string {
  const clean = decodePath(rel.split('#')[0].split('?')[0]).replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.slice(1);
  const parts = (base + clean).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

const looseNames = new WeakMap<JSZip, Map<string, string>>();
const looseName = (path: string) => decodePath(path).replace(/\\/g, '/').replace(/^(\.?\/)+/, '').normalize('NFC').toLowerCase();

/** Finds a file even if its name differs in case, accents, slashes or percent signs. */
function zipFile(zip: JSZip, path: string) {
  const exact = zip.file(path);
  if (exact) return exact;
  let names = looseNames.get(zip);
  if (!names) {
    names = new Map(Object.keys(zip.files).filter((k) => !zip.files[k].dir).map((k) => [looseName(k), k]));
    looseNames.set(zip, names);
  }
  const found = names.get(looseName(path));
  return found ? zip.file(found) : null;
}

async function readText(zip: JSZip, path: string): Promise<string | undefined> {
  const file = zipFile(zip, path);
  if (!file) return undefined;
  const text = await file.async('string');
  return repairDoubleEncoding(looksMisread(text) ? decodeBytes(await file.async('uint8array')) : text);
}

async function openPackage(uri: string): Promise<Package> {
  const bytes = await new File(uri).bytes();
  const zip = await JSZip.loadAsync(bytes);
  const container = await readText(zip, 'META-INF/container.xml');
  const rootfile = container ? findAll(parseXml(container), (n) => localName(n) === 'rootfile')[0] : undefined;
  const named = rootfile?.attribs?.['full-path'];
  const opfPath = named && zipFile(zip, named) ? named : Object.keys(zip.files).find((k) => /\.opf$/i.test(k));
  if (!opfPath) throw new Error('EPUB does not have an OPF package');
  const opfXml = await readText(zip, opfPath);
  if (!opfXml) throw new Error('EPUB OPF package could not be read');
  const opf = parseXml(opfXml);
  const opfDir = dirname(opfPath);

  const manifest = new Map<string, ManifestItem>();
  for (const item of findAll(opf, (n) => localName(n) === 'item')) {
    const a = item.attribs ?? {};
    if (!a.id || !a.href) continue;
    manifest.set(a.id, { id: a.id, href: resolvePath(opfDir, a.href), type: a['media-type'] ?? '', props: a.properties ?? '' });
  }
  const spineNode = findAll(opf, (n) => localName(n) === 'spine')[0];
  const refs = findAll(opf, (n) => localName(n) === 'itemref').filter((n) => manifest.has(n.attribs?.idref ?? ''));
  const linear = refs.filter((n) => n.attribs?.linear !== 'no');
  let spine = (linear.length ? linear : refs).map((n) => n.attribs?.idref ?? '');
  // Without a reading order, the order of the list of files is the best there is.
  if (!spine.length) spine = [...manifest.values()].filter((m) => /html/.test(m.type) && !m.props.split(' ').includes('nav')).map((m) => m.id);

  const title = findAll(opf, (n) => localName(n) === 'title')[0];
  const creator = findAll(opf, (n) => localName(n) === 'creator')[0];

  let coverHref: string | undefined;
  for (const item of manifest.values()) if (item.props.includes('cover-image')) coverHref = item.href;
  if (!coverHref) {
    const meta = findAll(opf, (n) => localName(n) === 'meta' && n.attribs?.name === 'cover')[0];
    const id = meta?.attribs?.content;
    if (id && manifest.get(id)?.type.startsWith('image')) coverHref = manifest.get(id)?.href;
  }
  if (!coverHref) {
    for (const item of manifest.values())
      if (item.type.startsWith('image') && /cover/i.test(item.id + item.href)) {
        coverHref = item.href;
        break;
      }
  }

  return {
    zip,
    opfDir,
    title: title ? cleanLabel(textOf(title)) : undefined,
    author: creator ? cleanLabel(textOf(creator)) : undefined,
    manifest,
    spine,
    tocId: spineNode?.attribs?.toc,
    coverHref,
  };
}

async function writeCover(pkg: Package, id: string): Promise<string | undefined> {
  if (!pkg.coverHref) return undefined;
  const data = await zipFile(pkg.zip, pkg.coverHref)?.async('uint8array');
  if (!data) return undefined;
  const ext = pkg.coverHref.split('.').pop()?.toLowerCase() ?? 'jpg';
  const out = new File(bookDir(id), `cover.${ext}`);
  if (out.exists) out.delete();
  out.create();
  out.write(data);
  return out.uri;
}

export async function readEpubMeta(uri: string, id: string) {
  const pkg = await openPackage(uri);
  const coverUri = await writeCover(pkg, id).catch(() => undefined);
  return { title: pkg.title, author: pkg.author, coverUri };
}

async function tocTitles(pkg: Package): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const navItem = [...pkg.manifest.values()].find((m) => m.props.split(' ').includes('nav'));
  const ncxItem = (pkg.tocId && pkg.manifest.get(pkg.tocId)) || [...pkg.manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml');
  if (ncxItem) {
    const xml = await readText(pkg.zip, ncxItem.href);
    if (xml) {
      const base = dirname(ncxItem.href);
      for (const point of findAll(parseXml(xml), (n) => localName(n) === 'navpoint')) {
        const label = findAll(point, (n) => localName(n) === 'text')[0];
        const content = findAll(point, (n) => localName(n) === 'content')[0];
        const src = content?.attribs?.src;
        if (label && src) {
          const key = resolvePath(base, src);
          if (!titles.has(key)) titles.set(key, cleanLabel(textOf(label)));
        }
      }
    }
  }
  if (titles.size === 0 && navItem) {
    const xml = await readText(pkg.zip, navItem.href);
    if (xml) {
      const base = dirname(navItem.href);
      for (const a of findAll(parseXml(xml), (n) => localName(n) === 'a')) {
        const href = a.attribs?.href;
        if (href) {
          const key = resolvePath(base, href);
          if (!titles.has(key)) titles.set(key, cleanLabel(textOf(a)));
        }
      }
    }
  }
  return titles;
}

/** A book with copy protection has its chapters encrypted. Fonts alone do not stop anyone from reading. */
async function assertReadable(pkg: Package) {
  const xml = await readText(pkg.zip, 'META-INF/encryption.xml');
  if (!xml) return;
  const locked = new Set(findAll(parseXml(xml), (n) => localName(n) === 'cipherreference').map((n) => looseName(n.attribs?.URI ?? '')));
  if (pkg.spine.some((id) => locked.has(looseName(pkg.manifest.get(id)?.href ?? '')))) {
    throw new Error(tx('Este libro tiene protección anticopia (DRM) y no se puede abrir.', 'This book has copy protection (DRM) and cannot be opened.'));
  }
}

const MAX_IMAGES = 2000;

type SheetCache = Map<string, string>;

/** The styles that a chapter asks for, in order: linked files and its own <style>. */
async function stylesOf(pkg: Package, html: string, base: string, sheets: SheetCache, parsed: Map<string, Styles>): Promise<Styles> {
  const css: string[] = [];
  const head = html.slice(0, Math.max(0, html.search(/<body\b/i)) || 20000).replace(/<!--[\s\S]*?-->/g, '');
  for (const m of head.matchAll(/<link\b[^>]*>|<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (m[1] !== undefined) css.push(m[1]);
    else if (/stylesheet/i.test(m[0]) && !/alternate/i.test(m[0])) {
      const href = /href\s*=\s*["']([^"']+)/i.exec(m[0])?.[1];
      if (!href) continue;
      const path = resolvePath(base, href);
      if (!sheets.has(path)) sheets.set(path, (await readText(pkg.zip, path).catch(() => undefined)) ?? '');
      css.push(sheets.get(path)!);
    }
  }
  const key = css.join('\n');
  if (!parsed.has(key)) parsed.set(key, parseStyles(css));
  return parsed.get(key)!;
}

const extensionOf = (path: string, type = '') => /\.(\w{1,5})$/.exec(path)?.[1].toLowerCase() ?? /^image\/(\w+)/.exec(type)?.[1] ?? 'img';

export async function parseEpub(uri: string, id: string, onProgress?: (p: number) => void): Promise<BookContent> {
  const pkg = await openPackage(uri);
  await assertReadable(pkg);
  const titles = await tocTitles(pkg).catch(() => new Map<string, string>());
  const types = new Map([...pkg.manifest.values()].map((m) => [m.href, m.type]));
  const sheets: SheetCache = new Map();
  const parsedStyles = new Map<string, Styles>();
  const imgDir = bookDir(id);
  const written = new Map<string, string>();
  const sizes = new Map<string, { w: number; h: number }>();
  let imgCount = 0;
  let unreadable = 0;
  const chapters: Chapter[] = [];

  for (let i = 0; i < pkg.spine.length; i++) {
    const item = pkg.manifest.get(pkg.spine[i]);
    if (!item) continue;
    const base = dirname(item.href);
    const pending: { path: string; data?: string; out: File }[] = [];
    const resolveImage = (src: string) => {
      const inline = /^data:(image\/[\w+.-]+);base64,(.*)$/s.exec(src.trim());
      if (!inline && /^[a-z][a-z\d+.-]+:/i.test(src)) return undefined;
      const path = inline ? src : resolvePath(base, src);
      const existing = written.get(path);
      if (existing) return existing;
      if ((!inline && !zipFile(pkg.zip, path)) || imgCount >= MAX_IMAGES) return undefined;
      const out = new File(imgDir, `img-${imgCount++}.${inline ? extensionOf('', inline[1]) : extensionOf(path, types.get(path))}`);
      written.set(path, out.uri);
      pending.push({ path, data: inline?.[2], out });
      return out.uri;
    };
    let blocks: Block[] = [];
    try {
      if (/^image\/(?!svg)/.test(item.type)) {
        const src = resolveImage(`/${item.href.replace(/%/g, '%25')}`);
        if (src) blocks = [{ k: 'img', src, c: 200 }];
      } else {
        const html = await readText(pkg.zip, item.href);
        if (!html) continue;
        blocks = htmlToBlocks(html, resolveImage, await stylesOf(pkg, html, base, sheets, parsedStyles));
      }
    } catch (e) {
      console.warn('Chapter could not be read', item.href, e);
      unreadable++;
      const t = tx('Esta parte del libro está dañada y no se puede leer.', 'This part of the book is damaged and cannot be read.');
      blocks = [{ k: 'p', s: [{ t, i: 1 }], c: t.length }];
    }
    for (const p of pending) {
      try {
        const data = p.data === undefined
          ? await zipFile(pkg.zip, p.path)?.async('uint8array')
          : await new JSZip().file('image', p.data.replace(/\s+/g, ''), { base64: true }).file('image')?.async('uint8array');
        if (!data) continue;
        const size = imageSize(data);
        if (size) sizes.set(p.out.uri, size);
        if (p.out.exists) p.out.delete();
        p.out.create();
        p.out.write(data);
      } catch (e) {
        console.warn('Image could not be read', p.path.slice(0, 120), e); // The text is still worth reading.
      }
    }
    blocks = blocks.flatMap((b) => {
      const size = b.src ? sizes.get(b.src) : undefined;
      if (!size) return [b];
      // Pictures of a pixel only push things around on the page.
      return size.w <= 2 || size.h <= 2 ? [] : [{ ...b, ...size }];
    });
    if (blocks.length === 0) continue;
    const firstHeading = blocks.find((b) => b.k === 'h1' || b.k === 'h2' || b.k === 'h3');
    const title =
      titles.get(item.href) ||
      (firstHeading?.s ? cleanLabel(firstHeading.s.map((s) => s.t).join('')) : '') ||
      `${tx('Sección', 'Section')} ${chapters.length + 1}`;
    chapters.push({ title: title.slice(0, 120), blocks, chars: blocks.reduce((a, b) => a + b.c, 0) });
    onProgress?.((i + 1) / pkg.spine.length);
    await new Promise((r) => setTimeout(r, 0));
  }

  if (unreadable && unreadable === chapters.length) throw new Error(tx('El archivo del libro está dañado.', 'The file of the book is damaged.'));

  return {
    v: CONTENT_VERSION,
    title: pkg.title ?? '',
    author: pkg.author,
    chapters,
    totalChars: chapters.reduce((a, c) => a + c.chars, 0),
  };
}
