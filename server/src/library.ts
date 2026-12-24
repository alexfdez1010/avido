import type { Book, GameState, Profile } from './game';
import { ApiError } from './http';
import type { Env } from './env';
import { notify } from './live';
import { MAX_STATE_BYTES, readState, writeState } from './state';

/** The document of docs/server-protocol.md. Fields that this server does not know are kept as they are. */
export type SyncDocument = {
  format: 'avido-sync';
  version: 1;
  updatedAt: number;
  progress: { exportedAt: number; books: Book[]; game: GameState; profile: Profile };
  deleted: Record<string, number>;
  ops: Record<string, string>;
};

const MAX_ATTEMPTS = 5;

/** A problem to explain to the assistant, which can then act on it. */
export class ToolError extends Error {}

export const bookKey = (book: { fileName: string; size: number }) => `${book.fileName}:${book.size}`;

function check(value: unknown): SyncDocument {
  const doc = value as Partial<SyncDocument> | null;
  if (doc?.format === 'avido-sync' && typeof doc.version === 'number' && doc.version > 1) {
    throw new ToolError('The reading progress was written by a newer version of Ávido. This server must be updated first.');
  }
  const { books, game, profile } = doc?.progress ?? {};
  if (doc?.format !== 'avido-sync' || doc.version !== 1 || !Array.isArray(books) || !game?.days || !Array.isArray(game.finished) || !game.unlocked || !profile || !doc.deleted) {
    throw new ToolError('The reading progress on the server is damaged. Nothing was changed.');
  }
  return doc as SyncDocument;
}

/** Undefined until a device syncs for the first time. */
export async function readLibrary(env: Env): Promise<{ doc: SyncDocument; etag: string } | undefined> {
  const object = await readState(env);
  if (!object) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(await object.text());
  } catch {
    value = undefined;
  }
  return { doc: check(value), etag: object.httpEtag };
}

/**
 * Changes the document as one more device would. `ops` stays the same, so every device still finds
 * its last write there and merges this change with what it has read meanwhile.
 * `change` returns false when there is nothing to write. Returns undefined when there is no document.
 */
export async function changeLibrary(env: Env, ctx: ExecutionContext, change: (doc: SyncDocument) => boolean): Promise<SyncDocument | undefined> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const current = await readLibrary(env);
    if (!current) return undefined;
    const { doc, etag } = current;
    if (!change(doc)) return doc;
    doc.updatedAt = doc.progress.exportedAt = Date.now();
    const body = JSON.stringify(doc);
    if (new TextEncoder().encode(body).byteLength > MAX_STATE_BYTES) throw new ApiError('too_large');
    let stored: R2Object | null = null;
    try {
      stored = await writeState(env, body, new Headers({ 'If-Match': etag }));
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'conflict') throw error;
    }
    if (stored) {
      ctx.waitUntil(notify(env, { type: 'state', etag: stored.httpEtag }));
      return doc;
    }
  }
  throw new ToolError('Another device was saving at the same time. Try again.');
}
