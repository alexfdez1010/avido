import { randomUUID } from 'expo-crypto';

import type { Book } from '@/lib/types';
import type { ProgressBackup } from '@/lib/progress-backup';
import storage from '@/platform/storage';

import { bookKey, mergeDeleted, type IdMap, type Place } from './merge';

/** A write sent to the server whose answer has not been processed yet. */
export type PendingWrite = {
  opId: string;
  /** Version of the document it replaces, or null when it creates it. */
  match: string | null;
  /** Local progress included in the write, in document ids. It becomes `base` if the write landed. */
  local: ProgressBackup;
  ids: IdMap;
  deleted: Record<string, number>;
  restoreId?: string;
};

/**
 * What this device knows about its last sync. It is valid only while the document still
 * carries `opId` for this device, so a server that was emptied or rolled back is noticed.
 */
export type SyncState = {
  opId?: string;
  /** Local progress already counted in the document, in document ids. */
  base?: ProgressBackup;
  ids: IdMap;
  /** Deletions made here that the document does not have yet. */
  deleted: Record<string, number>;
  /** Deletions in the last document seen. */
  tombstones: Record<string, number>;
  pending: PendingWrite[];
  /** Set by an explicit restore until it reaches the server. */
  restoreId?: string;
  /** Books open here when another device moved on: the place shown and the one in the document. */
  held: Record<string, { shown: Place; elsewhere: Place }>;
};

type Pair = [string, string];

const META = 'avido.sync';
const BASE = 'avido.sync.base';
const PENDING = 'avido.sync.pending';
export const EMPTY_SYNC: SyncState = { opId: undefined, base: undefined, restoreId: undefined, ids: {}, deleted: {}, tombstones: {}, pending: [], held: {} };

let state = EMPTY_SYNC;
let loading: Promise<void> | null = null;
let onDeleted: (() => void) | undefined;

export const syncState = () => state;

export function loadSyncState(): Promise<void> {
  loading ??= (async () => {
    const [meta, base, pending] = (await storage.multiGet([META, BASE, PENDING])).map(([, raw]) => raw);
    try {
      const saved = JSON.parse(meta ?? '{}') as Partial<SyncState>;
      // These records are written together. Without all of them there is nothing to rely on.
      state = { ...EMPTY_SYNC, ...saved, base: JSON.parse(base ?? 'null') ?? undefined, pending: JSON.parse(pending ?? '[]') };
    } catch {
      state = EMPTY_SYNC;
    }
  })().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

/**
 * Changes the state in memory at once and stores it with `extra` in one transaction, so a
 * crash leaves either everything or nothing. `multiSet` is atomic in SQLite and in IndexedDB.
 */
export function saveSyncState(patch: Partial<SyncState>, extra: Pair[] = []): Promise<void> {
  const previous = state;
  state = { ...state, ...patch };
  const { base, pending, ...meta } = state;
  const pairs: Pair[] = [...extra, [META, JSON.stringify(meta)]];
  if (base !== previous.base) pairs.push([BASE, JSON.stringify(base ?? null)]);
  if (pending !== previous.pending) pairs.push([PENDING, JSON.stringify(pending)]);
  return storage.multiSet(pairs);
}

export function onBookDeleted(listener: () => void): () => void {
  onDeleted = listener;
  return () => { onDeleted = undefined; };
}

/** Remembers a deletion until the server has it. */
export function noteDeleted(book: Book): Promise<void> {
  const deleted = mergeDeleted(state.deleted, { [bookKey(book)]: Math.max(Date.now(), book.addedAt) });
  const saved = saveSyncState({ deleted });
  onDeleted?.();
  return saved;
}

/**
 * Stores restored progress together with the mark that makes it replace the document. The
 * memory changes only in `show`, called after everything is on disk and without waiting.
 */
export async function saveRestored(stores: Pair[], show: () => void): Promise<void> {
  const patch: Partial<SyncState> = { restoreId: randomUUID(), held: {} };
  const { base: _base, pending: _pending, ...meta } = { ...state, ...patch };
  await storage.multiSet([...stores, [META, JSON.stringify(meta)]]);
  // A sync may have finished meanwhile, so the mark goes over its result.
  const saved = saveSyncState(patch, stores);
  show();
  await saved;
}

export function isDeleted(key: string, addedAt: number): boolean {
  return addedAt <= (mergeDeleted(state.tombstones, state.deleted)[key] ?? -1);
}
