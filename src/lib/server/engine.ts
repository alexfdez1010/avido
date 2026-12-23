import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';

import { ACHIEVEMENTS_BY_ID } from '@/game/achievements';
import type { ProgressBackup } from '@/lib/progress-backup';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';

import { listServerBooks, syncFiles } from './books';
import { checkServer, normalizeServerUrl, serverFetch } from './client';
import { syncCovers } from './covers';
import { parseDocument } from './document';
import { errorCode, ServerError } from './error';
import { applyProgress, localProgress, refreshAvailability } from './local';
import { alignIds, isBlankGame, keepsHistory, mergeDeleted, mergeProgress, renameBooks, same, sameProgress, type IdMap } from './merge';
import { EMPTY_SYNC, loadSyncState, saveSyncState, syncState, type PendingWrite, type SyncState } from './state';
import { clearToken, setToken } from './token';
import type { ServerBook, SyncDocument } from './types';

const MAX_ATTEMPTS = 6;
/** Unanswered writes to remember. A slow one can still land after the next was prepared. */
const MAX_PENDING = 8;
/** Browsers finish requests of a closing page only up to 64 KB. */
const KEEPALIVE_BYTES = 60_000;

type Remote = { etag: string; doc: SyncDocument };

/** Last document seen, to ask only for changes and to write without reading first. */
let cached: Remote | undefined;
let files: Map<string, ServerBook> | undefined;
let filesStale = true;
/** Changes with every connection, so that work started for another server stops. */
let session = 0;

const bareEtag = (etag: string | null) => etag?.replace(/^W\//, '') ?? '';

async function readRemote(): Promise<Remote | undefined> {
  let res: Response;
  try {
    res = await serverFetch('/v1/state', cached ? { headers: { 'If-None-Match': cached.etag } } : undefined);
  } catch (error) {
    if (errorCode(error) !== 'not_found') throw error;
    return undefined;
  }
  if (res.status === 304 && cached) return cached;
  const etag = bareEtag(res.headers.get('ETag'));
  let raw: string;
  try {
    raw = await res.text();
  } catch {
    throw new ServerError('offline');
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ServerError('bad_document');
  }
  const doc = parseDocument(body);
  if (!etag) throw new ServerError('upstream');
  return { etag, doc };
}

type Common = Pick<SyncState, 'opId' | 'base' | 'ids' | 'deleted' | 'restoreId'>;

/** Finds which local progress the document already includes. */
function commonGround(state: SyncState, doc: SyncDocument | undefined, deviceId: string): Common {
  const opId = doc?.ops[deviceId];
  const landed = opId === undefined ? undefined : state.pending.find((write) => write.opId === opId);
  if (landed) {
    return {
      opId,
      base: landed.local,
      ids: landed.ids,
      deleted: withoutSent(state.deleted, landed.deleted),
      restoreId: state.restoreId === landed.restoreId ? undefined : state.restoreId,
    };
  }
  const { ids, deleted, restoreId } = state;
  if (opId !== undefined && opId === state.opId && state.base) return { opId, base: state.base, ids, deleted, restoreId };
  // First connection, or a server that was emptied or rolled back: merge by maximums.
  return { ids, deleted, restoreId };
}

const withoutSent = (all: Record<string, number>, sent: Record<string, number>) =>
  Object.fromEntries(Object.entries(all).filter(([key, at]) => sent[key] !== at));

const rewardOf = (id: string) => (Object.hasOwn(ACHIEVEMENTS_BY_ID, id) ? ACHIEVEMENTS_BY_ID[id].xp : 0);

/** Adds what was read since `before` to a document and shows it. Nothing is awaited until it is done. */
function adopt(doc: SyncDocument, before: ProgressBackup, sent: Pick<PendingWrite, 'ids' | 'deleted' | 'restoreId'>, opId: string | undefined): Promise<void> {
  const state = syncState();
  const now = localProgress();
  const ids: IdMap = alignIds(now, doc.progress, sent.ids);
  const local = renameBooks(now, ids);
  const deleted = withoutSent(state.deleted, sent.deleted);
  const restoreId = state.restoreId === sent.restoreId ? undefined : state.restoreId;
  const unchanged = sameProgress(local, before) && !Object.keys(deleted).length;
  const result = unchanged
    ? doc.progress
    : mergeProgress({ base: before, local, remote: doc.progress, deleted: mergeDeleted(doc.deleted, deleted), replace: !!restoreId, rewardOf });
  return applyProgress(result, ids, { opId, base: doc.progress, deleted, tombstones: doc.deleted, pending: [], restoreId }).catch(async (error) => {
    // The device is out of space. Without a base the next merge cannot count anything twice.
    await saveSyncState({ opId: undefined, base: undefined, pending: [] }).catch(() => {});
    throw error;
  });
}

async function syncDocument(alive: () => boolean): Promise<void> {
  // A known document saves a round trip. If it is old, the conditional write fails and we read.
  let optimistic = cached;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const listing = filesStale || !files
      ? listServerBooks().then((list) => { if (alive()) { files = list; filesStale = false; } }, () => {})
      : undefined;
    const remote = optimistic ?? (await readRemote());
    if (!optimistic) await listing;
    if (!alive()) return;

    // From here to the write nothing is awaited, so the snapshot and the state agree.
    const { deviceId } = useServer.getState();
    const state = syncState();
    const doc = remote?.doc;
    const common = commonGround(state, doc, deviceId);
    const snapshot = localProgress();
    // Local storage was lost while the sync state survived. Take the document as it is.
    const lost = !!common.base && !common.restoreId && isBlankGame(snapshot.game) && !isBlankGame(common.base.game);
    const base = lost ? undefined : common.base;
    const ids = doc ? alignIds(snapshot, doc.progress, common.ids) : alignIds(snapshot, snapshot);
    const local = renameBooks(snapshot, ids);
    const deleted = doc ? mergeDeleted(doc.deleted, common.deleted) : mergeDeleted(state.tombstones, common.deleted);
    const replace = !!common.restoreId && !!base;
    const merged = mergeProgress({ base, local, remote: doc?.progress ?? local, deleted, replace, rewardOf });
    const sent = { ids, deleted: common.deleted, restoreId: common.restoreId };

    if (doc && common.opId && !lost && sameProgress(merged, doc.progress) && same(deleted, doc.deleted)) {
      if (optimistic) {
        // Nothing to send, so this is a check for news.
        optimistic = undefined;
        continue;
      }
      cached = remote;
      await adopt(doc, local, sent, common.opId);
      return;
    }
    if (doc && !replace && !keepsHistory(doc.progress, merged)) throw new ServerError('unsafe_write');

    const opId = randomUUID();
    const now = Date.now();
    const next: SyncDocument = {
      format: 'avido-sync',
      version: 1,
      updatedAt: now,
      progress: { ...merged, exportedAt: now },
      deleted,
      ops: { ...doc?.ops, [deviceId]: opId },
    };
    // Stored first: if the answer is lost, the next read tells whether the write landed.
    const match = remote?.etag ?? null;
    // Earlier writes made for another version of the document can no longer land.
    const pending = [...state.pending.filter((write) => write.match === match), { opId, match, local, ...sent }].slice(-MAX_PENDING);
    await saveSyncState(common.opId ? { ...common, pending } : { pending });
    if (!alive()) return;

    const body = JSON.stringify(next);
    let etag: string;
    try {
      const res = await serverFetch('/v1/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(remote ? { 'If-Match': remote.etag } : { 'If-None-Match': '*' }) },
        body,
        keepalive: Platform.OS === 'web' && body.length < KEEPALIVE_BYTES,
      });
      etag = bareEtag(res.headers.get('ETag'));
    } catch (error) {
      if (!alive()) return;
      // Without an answer the document may be the new one. It must be read before writing again.
      cached = optimistic = undefined;
      if (errorCode(error) === 'conflict') continue;
      throw error;
    }
    if (!alive()) return;
    cached = etag ? { etag, doc: next } : undefined;
    await adopt(next, local, sent, opId);
    if (!listing) return;
    await listing;
    return;
  }
  throw new ServerError('conflict');
}

let running: Promise<void> | null = null;
let again = false;
let runningFiles: Promise<void> | null = null;
let runningCovers: Promise<void> | null = null;
export const isSendingFiles = () => !!runningFiles;

function fail(error: unknown) {
  const code = errorCode(error);
  if (!code) console.warn('Sync failed', error instanceof Error ? error.message : 'unknown error');
  const { set } = useServer.getState();
  if (code === 'offline' || code === 'upstream') set({ status: 'offline', problem: undefined });
  else if (code === 'unauthorized') set({ status: 'unauthorized', problem: undefined });
  else set({ status: 'error', problem: code });
}

function startFiles(alive: () => boolean) {
  if (runningFiles || !files) return;
  const run: Promise<void> = syncFiles(files, alive)
    .catch((error) => { if (alive()) fail(error); })
    .finally(() => { if (runningFiles === run) runningFiles = null; });
  runningFiles = run;
}

function startCovers(alive: () => boolean) {
  if (runningCovers || !files) return;
  const run: Promise<void> = syncCovers(files, alive)
    // The library shows a drawn cover meanwhile, so this is not a problem to report.
    .catch((error) => console.warn('Could not get the covers', error))
    .finally(() => { if (runningCovers === run) runningCovers = null; });
  runningCovers = run;
}

/** Resolves when no book is being sent. */
export const filesSettled = () => runningFiles ?? Promise.resolve();

/**
 * Exchanges progress with the server and starts sending the missing books. Never rejects:
 * the result is in `useServer`. Calls made meanwhile share the run, which then repeats.
 */
export function syncNow(): Promise<void> {
  if (!useServer.getState().url) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  const own = session;
  const alive = () => own === session;
  const run: Promise<void> = (async () => {
    try {
      await loadSyncState();
      do {
        again = false;
        if (!alive()) return;
        useServer.getState().set({ status: 'syncing' });
        await syncDocument(alive);
        if (alive() && files && refreshAvailability(files)) again = true;
      } while (again && alive());
      if (!alive()) return;
      useServer.getState().set({ status: 'idle', problem: undefined, lastSyncAt: Date.now() });
      startFiles(alive);
      startCovers(alive);
    } catch (error) {
      if (alive()) fail(error);
    }
  })().finally(() => { if (running === run) running = null; });
  running = run;
  return run;
}

/** Another device wrote a document. Syncs unless it is the one this device already has. */
export async function heardOf(etag: string): Promise<void> {
  await running;
  if (cached?.etag !== bareEtag(etag)) await syncNow();
}

/** The list of books changed on the server, or may have. */
export function invalidateFiles(): void {
  filesStale = true;
}

/** Like `syncNow`, but also checks which books the server has. */
export function refreshFromServer(): Promise<void> {
  invalidateFiles();
  return syncNow();
}

/** Stops the work in progress. It checks `session` after every wait, so it changes nothing else. */
function reset(): void {
  session++;
  cached = undefined;
  files = undefined;
  filesStale = true;
  running = null;
  runningFiles = null;
  runningCovers = null;
  again = false;
}

/** Connects this device and does a first sync. Throws a ServerError when the server or token is not valid. */
export async function connectServer(input: string, token: string): Promise<void> {
  const url = normalizeServerUrl(input);
  const secret = token.trim();
  await checkServer(url, secret);
  await loadSyncState();
  reset();
  await setToken(secret);
  // A new identity: this device has no history in common with the document yet.
  await saveSyncState(EMPTY_SYNC);
  useServer.getState().set({ url, deviceId: randomUUID(), status: 'idle', problem: undefined, lastSyncAt: undefined });
  await syncNow();
}

/** Forgets the server. Everything on the device stays, and also the copy on the server. */
export async function disconnectServer(): Promise<void> {
  useServer.getState().set({ url: undefined, status: 'off', problem: undefined, lastSyncAt: undefined, uploading: undefined, elsewhere: undefined });
  reset();
  await clearToken();
  await saveSyncState(EMPTY_SYNC);
  const { books } = useLibrary.getState();
  if (!Object.values(books).some((book) => book.remote)) return;
  // Without the server there is no file to open. The progress stays, and reconnects by name and size.
  useLibrary.setState({ books: Object.fromEntries(Object.entries(books).map(([id, book]) => [id, book.remote ? { ...book, remote: false, missing: true } : book])) });
}
