import { lang } from '@/i18n';

import { booksDirectory, flushFiles, hydrateFileSystem } from './file-system.web';
import { registerServiceWorker } from './service-worker';

export { flushFiles };

let ready: Promise<void> | null = null;

/** Asks the browser not to evict the books when space runs low. Browsers may refuse. */
export async function requestPersistence(): Promise<void> {
  try {
    if (!(await navigator.storage?.persisted?.())) await navigator.storage?.persist?.();
  } catch { /* Not supported: storage stays best-effort, and the server keeps a copy. */ }
}

export function platformReady(): Promise<void> {
  ready ??= (async () => {
    document.documentElement.lang = lang;
    await hydrateFileSystem();
    registerServiceWorker();
    if (booksDirectory().list().length) void requestPersistence();
  })();
  return ready;
}

export function booksDirectoryUri(): string | undefined {
  return booksDirectory().uri;
}
