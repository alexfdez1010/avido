import { X } from 'lucide-react-native';
import React from 'react';
import { ScrollView, View } from 'react-native';

import { Tap, Txt } from '@/components/kit';
import { tx } from '@/i18n';
import type { ReaderTheme } from '@/theme/palette';

export const PANEL_WIDTH = 328;

/** Colours of what goes inside a panel, whose background is the surface of the page. */
export const panelTheme = (t: ReaderTheme): ReaderTheme => ({ ...t, bg: t.surface ?? t.bg, surface: t.bg });

/** On a computer, the sheets of the reader stay next to the text, which is never covered. */
export function SidePanel({ testID, title, theme, side, scroll, onClose, children }: { testID: string; title: string; theme: ReaderTheme; side: 'left' | 'right'; scroll?: boolean; onClose: () => void; children: React.ReactNode }) {
  const eink = theme.id === 'eink';
  return (
    <View
      testID={testID}
      role="complementary"
      accessibilityLabel={title}
      style={{ width: PANEL_WIDTH, backgroundColor: theme.surface ?? theme.bg, borderLeftWidth: eink && side === 'right' ? 1.5 : 0, borderRightWidth: eink && side === 'left' ? 1.5 : 0, borderColor: theme.text }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 10, paddingTop: 10, paddingBottom: 6 }}>
        <Txt v="headline" color={theme.text}>
          {title}
        </Txt>
        <Tap onPress={onClose} accessibilityRole="button" accessibilityLabel={tx('Cerrar panel', 'Close panel')} style={{ width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' }}>
          <X size={18} color={theme.muted} />
        </Tap>
      </View>
      {scroll ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28 }}>
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: 16 }}>{children}</View>
      )}
    </View>
  );
}
