'use client';
import { OverlayProvider } from '@gluestack-ui/core/overlay/creator';
import { ToastProvider } from '@gluestack-ui/core/toast/creator';
import { usePathname } from 'expo-router';
import React, { useEffect, useLayoutEffect } from 'react';
import { Uniwind } from 'uniwind';

import { usePalette } from '@/hooks/use-palette';
import { useSettings } from '@/store/settings';
import { readerThemes } from '@/theme/palette';

import { script } from './script';

export type ModeType = 'light' | 'dark' | 'system';

/** Colours the browser bars and the area around the app like the screen that is open. */
function useBrowserColors() {
  const p = usePalette();
  const reading = usePathname().startsWith('/reader/');
  const readerTheme = useSettings((s) => s.reader.theme);
  const color = reading ? readerThemes[readerTheme].bg : p.bg;
  useLayoutEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
    document.documentElement.style.backgroundColor = color;
    document.body.style.backgroundColor = color;
  }, [color]);
}

export function GluestackUIProvider({ mode = 'dark', children }: { mode?: ModeType; children?: React.ReactNode }) {
  useBrowserColors();
  useLayoutEffect(() => {
    if (mode !== 'system') {
      script(mode);
      Uniwind.setTheme(mode);
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = media.matches ? 'dark' : 'light';
      script(resolved);
      Uniwind.setTheme(resolved);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [mode]);

  // The page shows the splash until the first screen is ready.
  useEffect(() => document.getElementById('splash')?.remove(), []);

  return (
    <OverlayProvider>
      <ToastProvider>{children}</ToastProvider>
    </OverlayProvider>
  );
}
