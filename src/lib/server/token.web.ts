/**
 * The token is encrypted with AES-GCM and a key that the browser never lets out, not even
 * to this code. Both live in a database of their own, apart from the rest of the app.
 */
const DATABASE = 'avido-secrets';
const STORE = 'token';
const LEGACY_KEY = 'avido.token';

type Sealed = { iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Token storage is blocked'));
  });
}

/** Runs one transaction and resolves with the request result once it is on disk. */
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>[]): Promise<T[]> {
  const database = await open();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = database.transaction(STORE, mode, { durability: 'strict' });
      const requests = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(requests.map((request) => request.result));
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}

async function save(token: string): Promise<void> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  const sealed: Sealed = { iv, ciphertext };
  await transaction<IDBValidKey>('readwrite', (store) => [store.put(key, 'key'), store.put(sealed, 'sealed')]);
}

/** Earlier builds kept the token as plain text. */
async function migrate(): Promise<void> {
  const plain = localStorage.getItem(LEGACY_KEY);
  if (plain === null) return;
  if (plain) await save(plain);
  localStorage.removeItem(LEGACY_KEY);
}

let token: Promise<string | undefined> | undefined;

async function read(): Promise<string | undefined> {
  try {
    await migrate();
    const [key, sealed] = (await transaction<unknown>('readonly', (store) => [store.get('key'), store.get('sealed')])) as [CryptoKey?, Sealed?];
    if (!key || !sealed) return undefined;
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.ciphertext));
  } catch {
    // Unreadable is the same as missing: the reader connects again and keeps their data.
    return undefined;
  }
}

export function getToken(): Promise<string | undefined> {
  token ??= read().then((value) => {
    if (value === undefined) token = undefined;
    return value;
  });
  return token;
}

export async function setToken(value: string): Promise<void> {
  await save(value);
  localStorage.removeItem(LEGACY_KEY);
  token = Promise.resolve(value);
}

export async function clearToken(): Promise<void> {
  token = undefined;
  localStorage.removeItem(LEGACY_KEY);
  await transaction<undefined>('readwrite', (store) => [store.clear()]);
}
