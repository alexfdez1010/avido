import type { ProgressBackup } from '@/lib/progress-backup';

/** See docs/server-protocol.md, the contract these types mirror. */
export const PROTOCOL = 1;
export const MAX_BOOK_BYTES = 95 * 1024 * 1024;

export type ServerBook = { id: string; fileName: string; size: number; uploadedAt: number };

export type ServerErrorCode =
  | 'unauthorized'
  | 'not_configured'
  | 'not_found'
  | 'method_not_allowed'
  | 'invalid'
  | 'conflict'
  | 'too_large'
  | 'upstream'
  /** Raised by the client. */
  | 'offline'
  | 'not_avido'
  /** The document comes from a newer app, is damaged, or the merge would lose history. */
  | 'newer_version'
  | 'bad_document'
  | 'unsafe_write'
  /** The address is not valid, or is plain http outside this computer. */
  | 'invalid_url'
  | 'insecure_url';

export type SyncDocument = {
  format: 'avido-sync';
  version: 1;
  updatedAt: number;
  progress: ProgressBackup;
  deleted: Record<string, number>;
  ops: Record<string, string>;
};

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'unauthorized' | 'error';
