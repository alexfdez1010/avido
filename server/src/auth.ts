import type { Env } from './env';
import { ApiError } from './http';

/** Browsers cannot set headers on a WebSocket, so there the token is a subprotocol. */
export function socketToken(request: Request): string | undefined {
  const protocols = (request.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((part) => part.trim());
  return protocols.length === 2 && protocols[0] === 'avido' ? protocols[1] : undefined;
}

export function bearerToken(request: Request): string | undefined {
  return /^Bearer +(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
}

export async function authorize(token: string | undefined, env: Env): Promise<void> {
  // Pasted by hand in the dashboard, and PowerShell prints hashes in upper case.
  const expected = (env.TOKEN_HASH ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) throw new ApiError('not_configured');
  if (!token) throw new ApiError('unauthorized');

  const actual = await sha256Hex(token);
  const encoder = new TextEncoder();
  if (!crypto.subtle.timingSafeEqual(encoder.encode(actual), encoder.encode(expected))) {
    throw new ApiError('unauthorized');
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
