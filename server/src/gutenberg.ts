import { ApiError, contentLength, respond } from './http';

const MAX_BYTES = 95 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const HEADERS_TIMEOUT_MS = 20_000;

/** Read-only proxy for Project Gutenberg. It must never reach any other site. */
export async function proxyGutenberg(target: string | null): Promise<Response> {
  let url = parseTarget(target);
  if (!url || url.hostname !== 'www.gutenberg.org') throw new ApiError('invalid');

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await fetchHeaders(url);
    if (response.status < 300 || response.status >= 400) return forward(response);

    await response.body?.cancel();
    // Every hop goes through the same check, so a redirect cannot leave the site.
    url = parseTarget(response.headers.get('Location'), url);
    if (!url) break;
  }
  throw new ApiError('upstream');
}

/** The URL when it is an allowed catalog or book address, otherwise undefined. */
function parseTarget(target: string | null, base?: URL): URL | undefined {
  if (!target || !URL.canParse(target, base?.href)) return undefined;
  const url = new URL(target, base);
  const allowed =
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    /^(?:[a-z0-9-]+\.)?gutenberg\.org$/.test(url.hostname) &&
    /^\/(?:ebooks|cache\/epub)\//.test(url.pathname);
  return allowed ? url : undefined;
}

async function fetchHeaders(url: URL): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), HEADERS_TIMEOUT_MS);
  try {
    return await fetch(url, {
      redirect: 'manual',
      signal: abort.signal,
      // Built from scratch: nothing from the client's request is forwarded.
      headers: { 'User-Agent': 'Avido/1.0', 'Accept-Encoding': 'identity' },
    });
  } catch {
    throw new ApiError('upstream');
  } finally {
    clearTimeout(timer);
  }
}

async function forward(response: Response): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': response.headers.get('Content-Type') ?? 'application/octet-stream',
  };
  // The declared size describes the compressed bytes if the site compressed them anyway.
  const size = response.headers.has('Content-Encoding') ? undefined : contentLength(response.headers);

  if (!response.ok || !response.body || (size ?? 0) > MAX_BYTES) {
    await response.body?.cancel();
    throw new ApiError(response.ok && response.body ? 'too_large' : 'upstream');
  }
  if (size === undefined) return respond(response.body.pipeThrough(limitBytes(MAX_BYTES)), 200, headers);
  return respond(response.body, 200, {
    ...headers,
    'Cache-Control': 'private, no-store, no-transform',
    'Content-Length': String(size),
  });
}

/** Cuts the connection when a body of unknown size grows too much. */
function limitBytes(limit: number): TransformStream<Uint8Array, Uint8Array> {
  let total = 0;
  return new TransformStream({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > limit) controller.error(new Error('Response too large'));
      else controller.enqueue(chunk);
    },
  });
}
