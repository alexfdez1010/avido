import { File } from 'expo-file-system';

/** Native talks to Project Gutenberg directly. */
export function fetchGutenberg(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}

export async function downloadGutenberg(url: string, target: File, headers: Record<string, string>): Promise<void> {
  await File.downloadFileAsync(url, target, { headers });
}

/** Headers for the cover images. */
export function coverHeaders(headers: Record<string, string>): Record<string, string> | undefined {
  return headers;
}
