import React, { useEffect, useRef } from 'react';
import { BackHandler, Platform, type ViewStyle } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  Actionsheet,
  ActionsheetBackdrop,
  ActionsheetContent,
  ActionsheetDragIndicator,
  ActionsheetDragIndicatorWrapper,
  ActionsheetScrollView,
} from '@/components/ui/actionsheet';
import { usePalette } from '@/hooks/use-palette';
import { useDesktop } from '@/platform/desktop';
import { NARROW_COLUMN } from '@/platform/layout';

type Props = { open: boolean; onClose: () => void; children: React.ReactNode; bg?: string; fg?: string; scrim?: string; scroll?: boolean; maxHeight?: number | `${number}%` };

/** On a computer the sheet is a window in the middle of the screen. */
const DIALOG = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, margin: 'auto', height: 'fit-content', maxWidth: 520, borderRadius: 24, paddingTop: 22 } as unknown as ViewStyle;
const FADE = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } };

export function Sheet({ open, onClose, children, bg, fg, scrim, scroll, maxHeight = '85%' }: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const desktop = useDesktop();
  // Android draws the keyboard over the sheet, so the content moves above it.
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  // The native modal already closes with the back gesture. Browsers need to be told.
  useEffect(() => {
    if (Platform.OS !== 'web' || !open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => sub.remove();
  }, [open]);
  return (
    <Actionsheet isOpen={open} onClose={onClose}>
      <ActionsheetBackdrop style={{ backgroundColor: scrim ?? p.scrim }} />
      <ActionsheetContent
        {...(desktop ? FADE : null)}
        style={{
          backgroundColor: bg ?? p.surface,
          borderCurve: 'continuous',
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          borderWidth: 0,
          borderTopWidth: p.ink ? 1.5 : 0,
          borderTopColor: p.ink ? p.text : 'transparent',
          paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 0 : keyboard) + 16,
          paddingHorizontal: 22,
          maxHeight,
          alignItems: 'stretch',
          ...NARROW_COLUMN,
          ...(desktop ? { ...DIALOG, borderWidth: p.ink ? 1.5 : 0, borderColor: p.text } : null),
        }}
      >
        {!desktop && (
          <ActionsheetDragIndicatorWrapper>
            <ActionsheetDragIndicator style={{ backgroundColor: fg ?? p.faint, width: 44, height: 4 }} />
          </ActionsheetDragIndicatorWrapper>
        )}
        {scroll ? <ActionsheetScrollView showsVerticalScrollIndicator={desktop} style={{ width: '100%' }} contentContainerStyle={{ paddingBottom: 24 }}>{children}</ActionsheetScrollView> : children}
      </ActionsheetContent>
    </Actionsheet>
  );
}
