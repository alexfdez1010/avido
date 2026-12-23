import { File } from 'expo-file-system';

import { fetchFrom } from './client';
import { ServerError } from './error';
import type { Transfer } from './transfer';

type WebFile = File & { blob(): Promise<Blob>; save(data: Uint8Array): Promise<void> };

/** Arguments of `fetchFrom`, so that errors are read the same way as in any other request. */
function target(url: string, token: string): [string, string, string] {
  const at = url.lastIndexOf('/v1/');
  return [url.slice(0, at), token, url.slice(at)];
}

export async function sendFile(uri: string, fileName: string, { url, token }: Transfer): Promise<void> {
  const body = await (new File(uri) as WebFile).blob();
  // The browser sets Content-Length. Books are large, so there is no time limit.
  await fetchFrom(...target(url, token), { method: 'PUT', body, timeoutMs: 0, headers: { 'X-File-Name': encodeURIComponent(fileName) } });
}

export async function receiveFile(file: File, { url, token, onProgress }: Transfer): Promise<void> {
  const res = await fetchFrom(...target(url, token), { timeoutMs: 0 });
  const total = Number(res.headers.get('Content-Length')) || 0;
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    const reader = res.body!.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (total) onProgress?.(received / total);
    }
  } catch {
    throw new ServerError('offline');
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  await writeFile(file, bytes);
}

/** Resolves once the file is on disk, or rejects when the browser has no space left. */
export async function writeFile(file: File, bytes: Uint8Array): Promise<void> {
  await (file as WebFile).save(bytes);
}
