import { hydrateFileSystem } from './file-system.web';
import { isFrozen, read, write } from './idb';

/**
 * Replaces @react-native-async-storage/async-storage on web, where the original uses localStorage.
 * Every call is one IndexedDB transaction, so `multiSet` is atomic. Calls are applied in order.
 */
type Pair = readonly [string, string];

/**
 * A page that closes or reloads may be gone before IndexedDB finishes, and localStorage is the
 * only storage that answers at once. What was not on disk yet waits there for the next launch.
 */
const JOURNAL = 'avido.unsaved';
const unsaved = new Map<string, string>();
let leaving = false;
let recovering: Promise<void> | null = null;

function keepUnsaved() {
  // The tab that took the storage over has newer data.
  if (!unsaved.size || isFrozen()) return;
  try {
    localStorage.setItem(JOURNAL, JSON.stringify([...unsaved]));
  } catch { /* Too large or not allowed: the transaction may still finish. */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    leaving = true;
    keepUnsaved();
  });
  // Back from the page cache, where this page goes on with its own data.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    leaving = false;
    localStorage.removeItem(JOURNAL);
  });
}

function recover(): Promise<void> {
  recovering ??= (async () => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(JOURNAL);
    } catch { /* Not allowed here, so nothing was kept either. */ }
    if (!raw) return;
    const pairs = JSON.parse(raw) as Pair[];
    await write(['kv'], (tx) => {
      for (const [key, value] of pairs) tx.objectStore('kv').put(value, key);
    });
    localStorage.removeItem(JOURNAL);
  })().catch((error) => {
    recovering = null;
    throw error;
  });
  return recovering;
}

const AsyncStorage = {
  async getItem(key: string): Promise<string | null> {
    // Stores are read at import time, and what they start next may already touch files.
    await hydrateFileSystem();
    await recover();
    return (await read<string | undefined>('kv', (s) => s.get(key))) ?? null;
  },
  setItem(key: string, value: string): Promise<void> {
    return AsyncStorage.multiSet([[key, value]]);
  },
  removeItem(key: string): Promise<void> {
    return AsyncStorage.multiRemove([key]);
  },
  async getAllKeys(): Promise<string[]> {
    return (await read('kv', (s) => s.getAllKeys())).map(String);
  },
  async multiGet(keys: readonly string[]): Promise<[string, string | null][]> {
    return Promise.all(keys.map(async (key): Promise<[string, string | null]> => [key, await AsyncStorage.getItem(key)]));
  },
  multiSet(pairs: readonly Pair[]): Promise<void> {
    for (const [key, value] of pairs) unsaved.set(key, value);
    if (leaving) keepUnsaved();
    return write(['kv'], (tx) => {
      for (const [key, value] of pairs) tx.objectStore('kv').put(value, key);
    }).finally(() => {
      for (const [key, value] of pairs) if (unsaved.get(key) === value) unsaved.delete(key);
    });
  },
  multiRemove(keys: readonly string[]): Promise<void> {
    for (const key of keys) unsaved.delete(key);
    return write(['kv'], (tx) => {
      for (const key of keys) tx.objectStore('kv').delete(key);
    });
  },
  clear(): Promise<void> {
    unsaved.clear();
    return write(['kv'], (tx) => void tx.objectStore('kv').clear());
  },
};

export default AsyncStorage;
