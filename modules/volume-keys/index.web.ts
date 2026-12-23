const FORWARD = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ']);
const BACK = new Set(['ArrowLeft', 'ArrowUp', 'PageUp']);

/** Browsers cannot see the volume keys. The keyboard turns pages through the same callback. */
export function captureVolumeKeys(onKey: (dir: 1 | -1) => void): () => void {
  const listener = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    // Fields, sliders and focused buttons keep their own keys.
    if (target?.closest('input, textarea, select, dialog, [role="dialog"], [role="slider"]')) return;
    if (event.key === ' ' && target?.closest('button, a, [role="button"], [role="tab"]')) return;
    const dir = FORWARD.has(event.key) ? (event.key === ' ' && event.shiftKey ? -1 : 1) : BACK.has(event.key) ? -1 : 0;
    if (!dir) return;
    event.preventDefault();
    onKey(dir);
  };
  window.addEventListener('keydown', listener);
  return () => window.removeEventListener('keydown', listener);
}
