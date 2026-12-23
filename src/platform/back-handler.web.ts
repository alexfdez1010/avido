type Handler = () => boolean | null | undefined;

/** Android's back gesture in browsers, available since Chrome 126. */
type CloseWatcherLike = { onclose: (() => void) | null; destroy(): void };
declare const CloseWatcher: { new (): CloseWatcherLike } | undefined;

const handlers: Handler[] = [];
let watcher: CloseWatcherLike | null = null;
let escapeAt = 0;

if (typeof document !== 'undefined') {
  // A watcher also reacts to Escape, which dialogs and the reader already handle themselves.
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') escapeAt = Date.now(); }, true);
}

function refresh() {
  if (typeof CloseWatcher === 'undefined') return;
  if (!handlers.length) {
    watcher?.destroy();
    watcher = null;
    return;
  }
  if (watcher) return;
  try {
    watcher = new CloseWatcher();
  } catch {
    return;
  }
  watcher.onclose = () => {
    watcher = null;
    if (Date.now() - escapeAt > 300) {
      for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]?.()) break;
    }
    // Handlers usually change what is on screen, so wait for that before watching again.
    setTimeout(refresh, 0);
  };
}

/** Replaces the BackHandler of react-native-web, which only logs an error. */
const BackHandler = {
  exitApp() {},
  addEventListener(_event: string, handler: Handler) {
    handlers.push(handler);
    refresh();
    return {
      remove() {
        const i = handlers.indexOf(handler);
        if (i >= 0) handlers.splice(i, 1);
        setTimeout(refresh, 0);
      },
    };
  },
  removeEventListener() {},
};
export default BackHandler;
