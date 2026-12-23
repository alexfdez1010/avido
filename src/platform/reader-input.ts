export type ReaderCommand = 'contents' | 'search' | 'settings' | 'bookmark' | 'fullscreen' | 'larger' | 'smaller' | 'close';

/** Keyboard, wheel and full screen of the computer layout. Only browsers have them: see reader-input.web.ts. */
export function useReaderShortcuts(_enabled: boolean, _run: (command: ReaderCommand) => void): void {}

export function usePageWheel(_enabled: boolean, _turn: (dir: 1 | -1) => void): void {}

export function useFullscreen(_enabled: boolean): { available: boolean; full: boolean; near: boolean; toggle: () => void } {
  return { available: false, full: false, near: false, toggle: () => {} };
}
