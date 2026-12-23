import { useEffect } from 'react';

/**
 * Replaces expo-keep-awake on web: browsers drop the wake lock whenever the page is hidden, so it
 * has to be requested again, and refusing it (battery saver) must not be an error.
 */
export function useKeepAwake() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let active = true;
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      if (!active || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (active) lock = next;
        else await next.release();
      } catch { /* The screen turns off as usual. */ }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', request);
      lock?.release().catch(() => {});
    };
  }, []);
}
