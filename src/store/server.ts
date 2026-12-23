import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { Place } from '@/lib/server/merge';
import type { ServerErrorCode, SyncStatus } from '@/lib/server/types';

import { jsonStorage } from './storage';

type ServerState = {
  /** Normalised address of the connected server. The token lives in secure storage. */
  url?: string;
  /** Key of this device under `SyncDocument.ops`. It changes with every connection. */
  deviceId: string;
  status: SyncStatus;
  /** Why the status is `error`. */
  problem?: ServerErrorCode;
  lastSyncAt?: number;
  uploading?: { done: number; total: number };
  /** Download progress from 0 to 1, by library id. */
  downloading: Record<string, number>;
  /** Where another device is in the book open in the reader. */
  elsewhere?: Place;
  set: (patch: Partial<Omit<ServerState, 'set'>>) => void;
};

export const useServer = create<ServerState>()(
  persist(
    (set) => ({
      deviceId: randomUUID(),
      status: 'off',
      downloading: {},
      set: (patch) => set(patch),
    }),
    {
      name: 'avido.server',
      storage: jsonStorage,
      version: 1,
      partialize: ({ url, deviceId, lastSyncAt }) => ({ url, deviceId, lastSyncAt }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ServerState>;
        return { ...current, ...p, status: p.url ? 'idle' : 'off' };
      },
    }
  )
);
