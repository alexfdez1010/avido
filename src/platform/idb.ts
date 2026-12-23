import { ownTab } from './single-tab';

/**
 * The one IndexedDB database of the web app: files, their index and the key-value pairs that
 * AsyncStorage keeps on native, since localStorage would cap all of it at about 5 MB.
 */
const DB_NAME = 'avido';
const DB_VERSION = 1;

const STORES = ['files', 'index', 'kv'] as const;
export type StoreName = (typeof STORES)[number];

let opening: Promise<IDBDatabase> | null = null;
/** Set once another tab owns the data. From then on this page must not write a single byte. */
let frozen = false;
let failure: unknown;
const inFlight = new Set<Promise<void>>();

/** A write that arrives after losing the storage never settles, so nothing that depends on it goes on. */
const never = () => new Promise<never>(() => {});

/** Whether another tab took the storage over. */
export const isFrozen = () => frozen;

function freezeStorage() {
  frozen = true;
}

export function openDatabase(): Promise<IDBDatabase> {
  opening ??= ownTab(yieldStorage).then(() => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Browsers may close the connection (storage pressure, iOS suspending the app): reopen on demand.
      db.onclose = () => { opening = null; };
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('The storage is blocked by another tab'));
  })).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

/** Starts a transaction, reopening the database once if the browser had closed it. */
async function begin(stores: StoreName[], mode: IDBTransactionMode): Promise<IDBTransaction> {
  // Strict durability: a write is only reported once it has reached the disk.
  const start = (db: IDBDatabase) => db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
  try {
    return start(await openDatabase());
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
    opening = null;
    return start(await openDatabase());
  }
}

export async function read<T>(store: StoreName, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = await begin([store], 'readonly');
  return new Promise<T>((resolve, reject) => {
    const request = run(tx.objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Runs every change in one transaction: all of them reach the disk, or none does. */
export function write(stores: StoreName[], run: (tx: IDBTransaction) => void): Promise<void> {
  if (frozen) return never();
  const task = (async () => {
    const tx = await begin(stores, 'readwrite');
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('The storage transaction was aborted'));
      try {
        run(tx);
        // Without this, a page that is closing aborts what it wrote last.
        tx.commit();
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  })();
  inFlight.add(task);
  task.catch((error) => {
    failure = error;
  }).finally(() => inFlight.delete(task));
  return task;
}

/** Resolves when everything written so far is on disk. Rejects if any write failed since the last call. */
export async function flushStorage(): Promise<void> {
  while (inFlight.size) await Promise.allSettled([...inFlight]);
  if (failure !== undefined) {
    const error = failure;
    failure = undefined;
    throw error;
  }
}

/** Another tab wants the data: finish what is on its way to the disk and write nothing else. */
async function yieldStorage(): Promise<void> {
  while (inFlight.size) await Promise.allSettled([...inFlight]);
  freezeStorage();
}
