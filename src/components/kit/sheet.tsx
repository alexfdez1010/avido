import React from 'react';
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

type Props = { open: boolean; onClose: () => void; children: React.ReactNode; bg?: string; fg?: string; scrim?: string; scroll?: boolean; maxHeight?: number | `${number}%` };

export function Sheet({ open, onClose, children, bg, fg, scrim, scroll, maxHeight = '85%' }: Props) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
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
          paddingBottom: insets.bottom + 16,
          paddingHorizontal: 22,
          maxHeight,
          alignItems: 'stretch',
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
