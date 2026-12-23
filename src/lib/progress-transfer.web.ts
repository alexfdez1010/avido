import { useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { waitForLibraryScan } from './library';
import { backupFromState, decodeProgressBackup, encodeProgressBackup, type ProgressBackup } from './progress-backup';

const MAX_BYTES = 10 * 1024 * 1024;

/** The browser saves the file where the reader has set, with or without asking. */
export async function exportProgress(): Promise<boolean> {
  await waitForLibraryScan();
  const raw = await encodeProgressBackup(backupFromState(useLibrary.getState().books, useGame.getState(), useSettings.getState()));
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `avido-progress-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  link.click();
  // Safari reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export async function pickProgressBackup(): Promise<ProgressBackup | null> {
  const file = await new Promise<File | undefined>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json,text/plain';
    input.style.display = 'none';
    const finish = () => {
      input.remove();
      resolve(input.files?.[0]);
    };
    input.addEventListener('change', finish);
    input.addEventListener('cancel', finish);
    document.body.append(input);
    input.click();
  });
  if (!file) return null;
  if (file.size > MAX_BYTES) throw new Error('Backup too large');
  return decodeProgressBackup(await file.text());
}

export { importProgress } from './progress-import';
