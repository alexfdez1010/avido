import { validateProgressBackup } from '@/lib/progress-backup';

import { ServerError } from './error';
import type { ServerBook, SyncDocument } from './types';

const BOOK_NAME = /^[^/\\\u0000-\u001f\u007f]{1,1024}\.(epub|pdf|txt|md|markdown)$/i;

function entries(value: unknown): [string, unknown][] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object');
  return Object.entries(value);
}

/** Nothing from the server is used before it passes here. Throws a ServerError. */
export function parseDocument(value: unknown): SyncDocument {
  const doc = value as Partial<SyncDocument> | null;
  if (doc?.format === 'avido-sync' && typeof doc.version === 'number' && doc.version > 1) throw new ServerError('newer_version');
  try {
    if (doc?.format !== 'avido-sync' || doc.version !== 1 || !Number.isFinite(doc.updatedAt)) throw new Error('Unknown document');
    const deleted = entries(doc.deleted).map(([key, at]): [string, number] => {
      if (key.length > 8192 || typeof at !== 'number' || !Number.isFinite(at) || at < 0) throw new Error('Invalid deletion');
      return [key, at];
    });
    const ops = entries(doc.ops).map(([device, op]): [string, string] => {
      if (device.length > 128 || typeof op !== 'string' || op.length > 128) throw new Error('Invalid operation');
      return [device, op];
    });
    return {
      format: 'avido-sync',
      version: 1,
      updatedAt: doc.updatedAt!,
      progress: validateProgressBackup(doc.progress),
      deleted: Object.fromEntries(deleted),
      ops: Object.fromEntries(ops),
    };
  } catch {
    throw new ServerError('bad_document');
  }
}

/** Keeps the entries this version can open. The names become file names, so they must be plain. */
export function parseBooks(value: unknown): ServerBook[] {
  const books = (value as { books?: unknown } | null)?.books;
  if (!Array.isArray(books)) throw new ServerError('not_avido');
  return books.filter((b): b is ServerBook =>
    !!b && typeof b === 'object' && typeof b.id === 'string' && /^[0-9a-f]{64}$/.test(b.id)
    && typeof b.fileName === 'string' && BOOK_NAME.test(b.fileName)
    && Number.isSafeInteger(b.size) && b.size >= 0 && Number.isFinite(b.uploadedAt));
}
