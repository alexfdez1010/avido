import storage from '@/platform/storage';

import { useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';
import { useSettings } from '@/store/settings';
import { waitForLibraryScan } from './library';
import { restoreBooks, validateProgressBackup, type ProgressBackup } from './progress-backup';
import { isDeleted, loadSyncState, saveRestored } from './server/state';

/** Replaces the progress of this device, and of the server with the next sync. */
export async function importProgress(input: ProgressBackup): Promise<void> {
  const backup = validateProgressBackup(input);
  await waitForLibraryScan();
  const connected = !!useServer.getState().url;
  if (connected) await loadSyncState();
  const { books, idMap } = restoreBooks(useLibrary.getState().books, backup.books);
  // The reader wants these books back, so they count as added after any deletion.
  if (connected) for (const book of Object.values(books)) if (isDeleted(`${book.fileName}:${book.size}`, book.addedAt)) book.addedAt = Date.now();
  const game = { ...backup.game, lastReconciled: backup.game.lastReconciled,
    finished: backup.game.finished.map((b) => ({ ...b, id: idMap.get(b.id) ?? b.id })) };
  const library = { ...useLibrary.getState(), books };
  const settings = { ...useSettings.getState(), ...backup.profile };
  const stores: [string, string][] = [
    ['avido.library', JSON.stringify({ state: library, version: 1 })],
    ['avido.game', JSON.stringify({ state: game, version: 1 })],
    ['avido.settings', JSON.stringify({ state: settings, version: 1 })],
  ];
  const show = () => {
    useLibrary.setState({ books });
    useGame.setState({ ...game, queue: [], hold: false });
    useSettings.setState(backup.profile);
  };
  // Await durable storage before reporting success or updating the visible state.
  if (connected) return saveRestored(stores, show);
  await storage.multiSet(stores);
  show();
}
