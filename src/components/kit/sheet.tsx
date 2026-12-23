import React, { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';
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
import { NARROW_COLUMN } from '@/platform/layout';

type Props = { open: boolean; onClose: () => void; children: React.ReactNode; bg?: string; fg?: string; scrim?: string; scroll?: boolean; maxHeight?: number | `${number}%` };

export function Sheet({ open, onClose, children, bg, fg, scrim, scroll, maxHeight = '85%' }: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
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
        }}
      >
        <ActionsheetDragIndicatorWrapper>
          <ActionsheetDragIndicator style={{ backgroundColor: fg ?? p.faint, width: 44, height: 4 }} />
        </ActionsheetDragIndicatorWrapper>
        {scroll ? <ActionsheetScrollView showsVerticalScrollIndicator={false} style={{ width: '100%' }} contentContainerStyle={{ paddingBottom: 24 }}>{children}</ActionsheetScrollView> : children}
      </ActionsheetContent>
    </Actionsheet>
  );
}
