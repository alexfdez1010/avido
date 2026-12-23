/**
 * Only one tab may use the storage at a time: every store lives in memory and is written whole, so
 * two tabs would overwrite each other. The newest tab wins. The previous one saves what it has,
 * lets go of the lock and shows `/paused`, which offers to use the app there again.
 */
const NAME = 'avido.active-tab';
/** Time the other tab has to save. After it the lock is taken by force, as that tab may be frozen. */
const YIELD_MS = 2_500;

let owned: Promise<void> | null = null;

/** Makes the app believe that it goes to the background, which is when everything is saved. */
function announceBackground() {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  document.dispatchEvent(new Event('visibilitychange'));
}

function leave() {
  const lang = document.documentElement.lang === 'es' ? 'es' : 'en';
  window.location.replace(`/paused#${lang}`);
}

/** Resolves when this tab is the only one using the storage. `onYield` must save and stop writing. */
export function ownTab(onYield: () => Promise<void>): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.locks || typeof BroadcastChannel === 'undefined') return Promise.resolve();
  owned ??= new Promise<void>((resolve) => {
    const channel = new BroadcastChannel(NAME);
    let release = () => {};
    const hold = () => {
      resolve();
      let yielding = false;
      channel.onmessage = async () => {
        if (yielding) return;
        yielding = true;
        announceBackground();
        // The app saves from effects and timers that run right after the event.
        await new Promise((done) => setTimeout(done, 50));
        await onYield();
        release();
        leave();
      };
      return new Promise<void>((done) => { release = done; });
    };
    const lost = () => {
      // Taken by force while this page was suspended.
      void onYield();
      leave();
    };
    const take = async () => {
      channel.postMessage('yield');
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), YIELD_MS);
      let held = false;
      try {
        await navigator.locks.request(NAME, { signal: timeout.signal }, () => {
          clearTimeout(timer);
          held = true;
          return hold();
        });
      } catch {
        if (held) return lost();
        navigator.locks.request(NAME, { steal: true }, hold).catch(lost);
      }
    };
    void take();
  });
  return owned;
}
