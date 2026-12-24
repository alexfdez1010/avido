import { formatOf, safeName } from './add';
import { ToolError } from './library';
import { isPublicHost } from './net';

const MAX_REDIRECTS = 5;
const HEADERS_TIMEOUT_MS = 20_000;

const TYPES: Record<string, string> = { 'application/epub+zip': 'epub', 'application/pdf': 'pdf', 'text/markdown': 'md', 'text/plain': 'txt' };

function parse(target: string, base?: URL): URL {
  if (!URL.canParse(target, base?.href)) throw new ToolError('That address is not valid.');
  const url = new URL(target, base);
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !isPublicHost(url.hostname)) {
    throw new ToolError('Only public https addresses without a port or a password can be used.');
  }
  return url;
}

/** Fetches a public file. Every redirect goes through the same check. */
export async function download(target: string, wantedName: string | undefined): Promise<{ response: Response; fileName: string }> {
  let url = parse(target);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    const response = await fetchHeaders(url);
    const location = response.headers.get('Location');
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = parse(location, url);
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new ToolError(`${url.hostname} answered with status ${response.status}.`);
    }
    const fileName = nameFor(response, url, wantedName);
    if (!fileName) {
      await response.body.cancel();
      throw new ToolError('That address does not look like an EPUB, PDF, TXT or Markdown file. If it is one, give its file_name with the extension.');
    }
    return { response, fileName };
  }
  throw new ToolError('That address redirects too many times.');
}

async function fetchHeaders(url: URL): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), HEADERS_TIMEOUT_MS);
  try {
    return await fetch(url, { redirect: 'manual', signal: abort.signal, headers: { 'User-Agent': 'Avido/1.0', 'Accept-Encoding': 'identity' } });
  } catch {
    throw new ToolError(`Could not reach ${url.hostname}.`);
  } finally {
    clearTimeout(timer);
  }
}

function nameFor(response: Response, url: URL, wanted: string | undefined): string | undefined {
  if (wanted) return formatOf(wanted) && cleanFileName(wanted);
  const candidates = [headerName(response.headers.get('Content-Disposition') ?? ''), decode(url.pathname.split('/').pop() ?? '')];
  const named = candidates.find((name) => name && formatOf(name));
  if (named) return cleanFileName(named);
  const type = TYPES[(response.headers.get('Content-Type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''];
  const base = safeName((candidates.find(Boolean) ?? '').replace(/\.[^.]*$/, ''));
  return type && `${base || 'book'}.${type}`;
}

function headerName(header: string): string | undefined {
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)?.[1];
  return encoded ? decode(encoded.trim()) : /filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(header)?.slice(1).find(Boolean);
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function cleanFileName(name: string): string | undefined {
  const at = name.lastIndexOf('.');
  const base = at > 0 ? safeName(name.slice(0, at)) : '';
  return base ? `${base}.${name.slice(at + 1).toLowerCase()}` : undefined;
}
