const UPDATE_EVERY_MS = 60 * 60 * 1000;

/**
 * Offline start and updates. A new version downloads in the background and waits; the next launch
 * activates it before the reader does anything. Pages and scripts of two versions never mix,
 * because each worker only serves the files of its own build.
 */
export function registerServiceWorker() {
  if (__DEV__ || !('serviceWorker' in navigator)) return;
  const container = navigator.serviceWorker;
  void (async () => {
    try {
      const known = await container.getRegistration('/');
      if (known?.waiting && container.controller) {
        container.addEventListener('controllerchange', () => window.location.reload(), { once: true });
        known.waiting.postMessage('activate');
        return;
      }
      const registration = await container.register('/sw.js', { scope: '/', updateViaCache: 'none' });
      let checked = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - checked < UPDATE_EVERY_MS) return;
        checked = Date.now();
        registration.update().catch(() => {});
      });
    } catch { /* Private windows and http origins have no service worker. The app works online. */ }
  })();
}
