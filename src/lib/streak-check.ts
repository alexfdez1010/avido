import { syncNow } from '@/lib/server';
import { useGame } from '@/store/game';
import { useServer } from '@/store/server';

import { dayKey } from './dates';

/** The streak never waits longer than this for the server. */
const LONGEST_WAIT_MS = 5_000;

/** Days covered with a freeze that the server has not confirmed as missed. */
let unconfirmed: string[] = [];

function announce(): void {
  const days = unconfirmed;
  unconfirmed = [];
  useGame.getState().announceFreezes(days);
}

/**
 * Covers missed days with freezes. With a server it asks first, because those days may have
 * been read on another device. If there is no answer the freeze is spent, which a later sync
 * undoes when it was not needed, but nothing is announced until then.
 */
export async function checkStreak(): Promise<void> {
  const { url, lastSyncAt } = useServer.getState();
  if (url && useGame.getState().lastReconciled !== dayKey()) {
    await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT_MS))]);
  }
  unconfirmed.push(...useGame.getState().reconcile());
  if (!url || useServer.getState().lastSyncAt !== lastSyncAt) announce();
}

/** Announces the freezes that were waiting for the server once it answers. */
export function onLateSync(): () => void {
  return useServer.subscribe((now, before) => {
    if (now.lastSyncAt && now.lastSyncAt !== before.lastSyncAt) announce();
  });
}
