import { File } from 'expo-file-system';

import { codeForStatus, ServerError } from './error';

export type Transfer = { url: string; token: string; onProgress?: (progress: number) => void };

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Streams a file to the server without loading it in memory. */
export async function sendFile(uri: string, fileName: string, { url, token, onProgress }: Transfer): Promise<void> {
  let result: { status: number };
  try {
    result = await new File(uri).upload(url, {
      httpMethod: 'PUT',
      headers: { ...auth(token), 'X-File-Name': encodeURIComponent(fileName), 'Content-Type': 'application/octet-stream' },
      onProgress: ({ bytesSent, totalBytes }) => onProgress?.(totalBytes > 0 ? bytesSent / totalBytes : 0),
    });
  } catch {
    throw new ServerError('offline');
  }
  if (result.status < 200 || result.status >= 300) throw new ServerError(codeForStatus(result.status));
}

/** Streams a file from the server to `target`, a location the app owns. */
export async function receiveFile(target: File, { url, token, onProgress }: Transfer): Promise<void> {
  try {
    await File.downloadFileAsync(url, target, {
      headers: auth(token),
      idempotent: true,
      onProgress: ({ bytesWritten, totalBytes }) => onProgress?.(totalBytes > 0 ? bytesWritten / totalBytes : 0),
    });
  } catch (error) {
    const status = Number(/(?:status:?|HTTP) (\d{3})/.exec(String(error))?.[1]);
    throw new ServerError(status ? codeForStatus(status) : 'offline');
  }
}

/** Writes `bytes` in a new file. Native writes are synchronous. */
export async function writeFile(file: File, bytes: Uint8Array): Promise<void> {
  file.write(bytes);
}
