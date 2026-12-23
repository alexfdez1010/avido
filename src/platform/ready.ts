/** Web needs its storage opened before anything reads it. Native has nothing to wait for. */
export function platformReady(): Promise<void> {
  return Promise.resolve();
}

/** Folder with the original books where the reader cannot choose one, which is only the web. */
export function booksDirectoryUri(): string | undefined {
  return undefined;
}

/** Waits until every file written so far is on disk. Native writes are synchronous. */
export function flushFiles(): Promise<void> {
  return Promise.resolve();
}
