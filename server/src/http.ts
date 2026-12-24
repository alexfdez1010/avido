const STATUS = {
  invalid: 400,
  unauthorized: 401,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 412,
  too_large: 413,
  upstream: 502,
  not_configured: 503,
} as const;

export type ErrorCode = keyof typeof STATUS;

/** Thrown anywhere in a request; the entry point turns it into the JSON answer. */
export class ApiError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

const BASE_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'ETag, Content-Length, Content-Range, Accept-Ranges, WWW-Authenticate',
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'X-Content-Type-Options': 'nosniff',
};

export function respond(body: BodyInit | null, status: number, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...BASE_HEADERS, ...headers } });
}

export function json(data: unknown, status = 200): Response {
  return respond(JSON.stringify(data), status, { 'Content-Type': 'application/json; charset=utf-8' });
}

export function failure(code: ErrorCode): Response {
  return json({ error: code }, STATUS[code]);
}

export function preflight(): Response {
  return respond(null, 204, {
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, If-Match, If-None-Match, Range, X-File-Name, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID',
    'Access-Control-Max-Age': '86400',
  });
}

/** Declared body size, or undefined when the header is missing or malformed. */
export function contentLength(headers: Headers): number | undefined {
  const value = headers.get('Content-Length');
  return value && /^\d{1,15}$/.test(value) ? Number(value) : undefined;
}

/** `If-None-Match` uses weak comparison, so `W/"x"` matches `"x"`. */
export function notModified(request: Request, httpEtag: string): boolean {
  const header = request.headers.get('If-None-Match');
  if (!header) return false;
  return header.split(',').some((tag) => ['*', httpEtag].includes(tag.trim().replace(/^W\//, '')));
}

/** Reads a body that must be small. A declared size is not to be trusted, so it counts too. */
export async function readText(source: Request | Response, limit: number): Promise<string> {
  if ((contentLength(source.headers) ?? 0) > limit) throw new ApiError('too_large');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of source.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new ApiError('too_large');
    chunks.push(chunk);
  }
  return new Blob(chunks).text();
}
