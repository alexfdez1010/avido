import { useEffect, useState } from 'react';

import { File, onFileChange } from './file-system.web';

type Entry = { users: number; url: Promise<string>; release?: ReturnType<typeof setTimeout> };

const RELEASE_MS = 30_000;
const urls = new Map<string, Entry>();

function drop(uri: string) {
  const entry = urls.get(uri);
  if (!entry) return;
  clearTimeout(entry.release);
  urls.delete(uri);
  entry.url.then(URL.revokeObjectURL, () => {});
}

onFileChange((uri) => {
  // Mounted images keep the old picture until they mount again; unused ones are freed now.
  if (urls.get(uri)?.users === 0) drop(uri);
});

function acquire(uri: string): Entry {
  let entry = urls.get(uri);
  if (!entry) {
    entry = { users: 0, url: new File(uri).blob().then(URL.createObjectURL) };
    entry.url.catch(() => urls.delete(uri));
    urls.set(uri, entry);
  }
  clearTimeout(entry.release);
  entry.users++;
  return entry;
}

function releaseUrl(uri: string, entry: Entry) {
  entry.users--;
  // Lists recycle rows constantly, so an unused picture stays ready for a while.
  if (entry.users === 0 && urls.get(uri) === entry) entry.release = setTimeout(() => drop(uri), RELEASE_MS);
}

/** Object URL of a stored file while the component is mounted. Object URLs are never persisted. */
export function useFileUrl(uri: string | undefined): string | undefined {
  const local = uri?.startsWith('file:') ? uri : undefined;
  const [loaded, setLoaded] = useState<{ uri: string; url: string } | null>(null);
  useEffect(() => {
    if (!local) return;
    let alive = true;
    const entry = acquire(local);
    entry.url.then((url) => alive && setLoaded({ uri: local, url }), () => {});
    return () => {
      alive = false;
      releaseUrl(local, entry);
    };
  }, [local]);
  if (!local) return uri;
  return loaded?.uri === local ? loaded.url : undefined;
}
