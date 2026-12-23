import type { File } from 'expo-file-system';

import { serverFetch } from './server/client';

/** Project Gutenberg sends no CORS headers, so the browser asks the reader's own server for it. */
export function fetchGutenberg(url: string, init: RequestInit = {}): Promise<Response> {
  // The server identifies itself, and its catalogue can be slow to answer.
  return serverFetch(`/v1/gutenberg?url=${encodeURIComponent(url)}`, { signal: init.signal, timeoutMs: 60_000 });
}

export async function downloadGutenberg(url: string, target: File): Promise<void> {
  const response = await serverFetch(`/v1/gutenberg?url=${encodeURIComponent(url)}`, { timeoutMs: 5 * 60_000 });
  target.write(new Uint8Array(await response.arrayBuffer()));
}

/** Images load without CORS, but only as plain image requests without headers. */
export function coverHeaders(): undefined {
  return undefined;
}
