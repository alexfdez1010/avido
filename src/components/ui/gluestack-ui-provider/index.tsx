import React, { useEffect } from 'react';
import { Appearance, View, ViewProps } from 'react-native';
import { OverlayProvider } from '@gluestack-ui/core/overlay/creator';
import { ToastProvider } from '@gluestack-ui/core/toast/creator';
import { Uniwind } from 'uniwind';

import { useSettings } from '@/store/settings';

export type ModeType = 'light' | 'dark' | 'system';

export function GluestackUIProvider({
  mode = 'dark',
  ...props
}: {
  mode?: ModeType;
  children?: React.ReactNode;
  style?: ViewProps['style'];
}) {
  const followDevice = useSettings((s) => s.reader.autoTheme);
  useEffect(() => {
    if (mode === 'system') {
      Uniwind.setTheme('system');
    } else {
      Uniwind.setTheme(mode);
      // That call also imposes the mode on the system, which then no longer tells what the device uses.
      if (followDevice) Appearance.setColorScheme('unspecified');
    }
  }, [mode, followDevice]);

  return (
    <View style={[{ flex: 1, height: '100%', width: '100%' }, props.style]}>
      <OverlayProvider>
        <ToastProvider>{props.children}</ToastProvider>
      </OverlayProvider>
    </View>
  );
}
