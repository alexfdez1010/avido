import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { ReaderCommand } from './reader-input';

export type { ReaderCommand };

const KEYS: Record<string, ReaderCommand> = {
  t: 'contents',
  '/': 'search',
  s: 'settings',
  b: 'bookmark',
  f: 'fullscreen',
  '+': 'larger',
  '=': 'larger',
  '-': 'smaller',
  Escape: 'close',
};

function useLatest<T>(value: T) {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** Turning pages has its own listener, in modules/volume-keys. */
export function useReaderShortcuts(enabled: boolean, run: (command: ReaderCommand) => void): void {
  const latest = useLatest(run);
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('dialog, [role="dialog"]')) return;
      const modified = event.ctrlKey || event.metaKey;
      // Only part of the book is on the page, so the search of the browser would miss most of it.
      const command = modified ? (event.key.toLowerCase() === 'f' && !event.shiftKey ? 'search' : undefined) : KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!command || (event.repeat && command !== 'larger' && command !== 'smaller')) return;
      if (!modified && command !== 'close' && target?.closest('input, textarea, select')) return;
      event.preventDefault();
      latest.current(command);
    };
    // Text fields stop the event on its way up, so this listens on its way down.
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [enabled, latest]);
}

const PAUSE_MS = 150;
const REPEAT_MS = 450;
const MIN_DELTA = 24;

/** One page for each movement of the wheel or the trackpad, however long its inertia lasts. */
export function usePageWheel(enabled: boolean, turn: (dir: 1 | -1) => void): void {
  const latest = useLatest(turn);
  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    let turned = 0;
    let sum = 0;
    const listener = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !(event.target as HTMLElement | null)?.closest('[data-testid="reader-area"]')) return;
      const unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 400 : 1;
      const delta = (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit;
      const now = event.timeStamp;
      if (now - last > PAUSE_MS) {
        sum = 0;
        turned = 0;
      }
      last = now;
      sum += delta;
      // A wheel that keeps spinning sends full steps, while inertia fades away.
      const again = turned > 0 && now - turned > REPEAT_MS && Math.abs(delta) >= 100;
      if ((turned > 0 && !again) || Math.abs(sum) < MIN_DELTA) return;
      turned = now;
      latest.current(delta > 0 ? 1 : -1);
    };
    window.addEventListener('wheel', listener, { passive: true });
    return () => window.removeEventListener('wheel', listener);
  }, [enabled, latest]);
}

const EDGE = 72;
const isFull = () => !!document.fullscreenElement;
function watchFull(onChange: () => void) {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

/** `near` says whether the pointer is at the top or the bottom, where the bars wait in full screen. */
export function useFullscreen(enabled: boolean) {
  const full = useSyncExternalStore(watchFull, isFull, () => false) && enabled;
  const [near, setNear] = useState(false);

  useEffect(() => {
    if (!full) return;
    const move = (event: MouseEvent) => setNear(event.clientY < EDGE || event.clientY > window.innerHeight - EDGE);
    window.addEventListener('mousemove', move);
    return () => {
      window.removeEventListener('mousemove', move);
      setNear(false);
    };
  }, [full]);

  // The rest of the app has no button to leave it.
  useEffect(() => () => {
    if (isFull()) document.exitFullscreen().catch(() => {});
  }, []);

  const toggle = useCallback(() => {
    (isFull() ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  }, []);
  return { available: enabled && document.fullscreenEnabled, full, near, toggle };
}
