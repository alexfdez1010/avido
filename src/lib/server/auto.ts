import { AppState } from 'react-native';

import { onOnline } from '@/platform/online';
import { useGame } from '@/store/game';
import { useLibrary, useScan } from '@/store/library';
import { useServer } from '@/store/server';
import { useSettings } from '@/store/settings';

import { heardOf, invalidateFiles, isSendingFiles, syncNow } from './engine';
import { listenToServer } from './events';
import { isApplying, setOpenBook } from './local';
import { loadSyncState, onBookDeleted } from './state';

/** Wait after the last change, and the most a change waits while the reader keeps going. */
const QUIET_MS = 2_000;
const LONGEST_WAIT_MS = 15_000;
/** Without a live connection, how often to look for changes. */
const POLL_MS = 30_000;

let timer: ReturnType<typeof setTimeout> | undefined;
let waitingSince: number | undefined;

/** Sends the changes at once: leaving a book or the app, or finishing it. */
export function flushSync(): Promise<void> {
  clearTimeout(timer);
  waitingSince = undefined;
  return syncNow();
}

/** Sends the changes when the reader pauses, or every few seconds if they do not. */
export function requestSync(): void {
  if (!useServer.getState().url) return;
  waitingSince ??= Date.now();
  clearTimeout(timer);
  timer = setTimeout(() => void flushSync(), Math.max(0, Math.min(QUIET_MS, waitingSince + LONGEST_WAIT_MS - Date.now())));
}

/** Keeps this device up to date while the app runs. Call it once the stores are loaded. */
export function startAutoSync(): () => void {
  let live: ReturnType<typeof listenToServer> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;

  const rest = () => {
    live?.stop();
    live = undefined;
    clearInterval(poll);
  };
  const wake = () => {
    rest();
    const { url } = useServer.getState();
    if (!url || AppState.currentState === 'background') return;
    invalidateFiles();
    void flushSync();
    live = listenToServer({
      onOpen: () => void syncNow(),
      onMessage: (message) => {
        if (message.type === 'state') void heardOf(message.etag);
        else if (!isSendingFiles()) {
          invalidateFiles();
          requestSync();
        }
      },
    });
    poll = setInterval(() => {
      if (live?.isOpen() || useServer.getState().status === 'unauthorized') return;
      invalidateFiles();
      void syncNow();
    }, POLL_MS);
  };
  const online = () => {
    live?.retryNow();
    void syncNow();
  };

  const onChange = () => { if (!isApplying()) requestSync(); };
  const stops = [
    useGame.subscribe((now, before) => {
      if (now.finished.length > before.finished.length && !isApplying()) void flushSync();
      else if (now.days !== before.days || now.xp !== before.xp || now.unlocked !== before.unlocked || now.freezes !== before.freezes) onChange();
    }),
    useLibrary.subscribe((now, before) => { if (now.books !== before.books) onChange(); }),
    useSettings.subscribe((now, before) => {
      if (now.name !== before.name || now.yearlyGoal !== before.yearlyGoal || now.dailyGoalMin !== before.dailyGoalMin
        || now.weeklyGoalMin !== before.weeklyGoalMin || now.weeklyGoalsEnabled !== before.weeklyGoalsEnabled) onChange();
    }),
    // A scan may have found books to send.
    useScan.subscribe((now, before) => { if (before.scanning && !now.scanning) requestSync(); }),
    useServer.subscribe((now, before) => { if (now.deviceId !== before.deviceId || now.url !== before.url) wake(); }),
    onBookDeleted(() => void flushSync()),
    onOnline(online),
  ];
  const app = AppState.addEventListener('change', (state) => {
    if (state === 'active') wake();
    else if (state === 'background') {
      // The reader saves its position in this same event, before the request reads the stores.
      void Promise.resolve().then(flushSync);
      rest();
    }
  });
  const page = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined;
  const leave = () => void flushSync();
  page?.addEventListener('pagehide', leave);

  void loadSyncState().then(() => {
    // The app closed with a book open that had moved on elsewhere.
    setOpenBook(undefined);
    wake();
  }).catch(console.warn);

  return () => {
    stops.forEach((stop) => stop());
    app.remove();
    page?.removeEventListener('pagehide', leave);
    clearTimeout(timer);
    rest();
  };
}
