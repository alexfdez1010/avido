import { useSyncExternalStore } from 'react';

/**
 * A computer: a wide window used with a mouse or trackpad. Tablets are as wide when held sideways,
 * but their main pointer is a finger, so they keep the tab bar and the sheets.
 */
const query = typeof matchMedia === 'undefined' ? undefined : matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)');

const matches = () => query?.matches ?? false;

function subscribe(onChange: () => void) {
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, matches, () => false);
}
