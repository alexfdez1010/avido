import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Android reads each SQLite row through a 2 MB window and fails on longer ones, so long
 * values are split. This many UTF-16 units take at most 1.5 MB as UTF-8.
 */
const PART_LENGTH = 500_000;
/** Stored values are JSON, which never starts like this. */
const HEADER = /^parts:(\d+):(\d+)$/;

export type StoredPair = [string, string];

const partKey = (key: string, index: number) => `${key}#${index}`;

/** Never cuts between the two halves of a surrogate pair, which SQLite could not store. */
function split(value: string): string[] {
  const parts: string[] = [];
  for (let start = 0; start < value.length;) {
    let end = Math.min(value.length, start + PART_LENGTH);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
    parts.push(value.slice(start, end));
    start = end;
  }
  return parts;
}

function stored([key, value]: StoredPair): StoredPair[] {
  if (value.length <= PART_LENGTH) return [[key, value]];
  const parts = split(value);
  return [[key, `parts:${parts.length}:${value.length}`], ...parts.map((part, i): StoredPair => [partKey(key, i), part])];
}

async function read(key: string): Promise<string | null> {
  // The parts are read after the header, so a write in between can change them. Then read again.
  for (let attempt = 0; attempt < 3; attempt++) {
    const value = await AsyncStorage.getItem(key);
    const header = value === null ? null : HEADER.exec(value);
    if (!header) return value;
    const keys = Array.from({ length: Number(header[1]) }, (_, i) => partKey(key, i));
    const joined = (await AsyncStorage.multiGet(keys)).map(([, part]) => part ?? '').join('');
    if (joined.length === Number(header[2])) return joined;
  }
  throw new Error(`Incomplete record: ${key}`);
}

/** The part of AsyncStorage that the app uses, without its limit on the size of a value. */
const storage = {
  getItem: read,
  setItem: (key: string, value: string): Promise<void> => storage.multiSet([[key, value]]),
  removeItem: (key: string): Promise<void> => AsyncStorage.removeItem(key),
  multiGet: (keys: readonly string[]): Promise<[string, string | null][]> =>
    Promise.all(keys.map(async (key): Promise<[string, string | null]> => [key, await read(key)])),
  /** One transaction: either every value is stored or none. */
  multiSet: (pairs: readonly StoredPair[]): Promise<void> => AsyncStorage.multiSet(pairs.flatMap(stored)),
};

export default storage;
