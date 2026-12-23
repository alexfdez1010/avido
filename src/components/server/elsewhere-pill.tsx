import { ArrowRight, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Tap, Txt } from '@/components/kit';
import { tx } from '@/i18n';
import type { Place } from '@/lib/server/merge';
import { useServer } from '@/store/server';
import type { ReaderTheme } from '@/theme/palette';

/** Offers to go where another device left the book. The page never moves on its own. */
export function ElsewherePill({ theme, progress, bottom, onGo }: { theme: ReaderTheme; progress: number; bottom: number; onGo: (place: Place) => void }) {
  const place = useServer((s) => s.elsewhere);
  const [dismissed, setDismissed] = useState<Place>();
  if (!place || place === dismissed || place.progress <= progress + 0.002) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom, alignItems: 'center', zIndex: 15 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: theme.surface ?? theme.bg, borderWidth: 1, borderColor: theme.line, paddingLeft: 16 }}>
        <Tap
          testID="reader-elsewhere"
          feedback="select"
          accessibilityRole="button"
          onPress={() => {
            useServer.getState().set({ elsewhere: undefined });
            onGo(place);
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 }}
        >
          <ArrowRight size={14} color={theme.accent} />
          <Txt v="label" color={theme.text} style={{ fontSize: 13 }}>{tx('Ir a donde lo dejaste', 'Go to where you left off')}</Txt>
        </Tap>
        <Tap
          testID="reader-elsewhere-dismiss"
          accessibilityRole="button"
          accessibilityLabel={tx('Quedarse en esta página', 'Stay on this page')}
          onPress={() => setDismissed(place)}
          style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <X size={14} color={theme.muted} />
        </Tap>
      </View>
    </View>
  );
}
