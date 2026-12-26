import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, usePathname } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated';
import { SafeAreaListener } from 'react-native-safe-area-context';
import { Uniwind } from 'uniwind';

import { CelebrationHost } from '@/components/celebration';
import { Sidebar } from '@/components/sidebar';
import { GluestackUIProvider } from '@/components/ui/gluestack-ui-provider';
import { useAppFonts } from '@/hooks/use-app-fonts';
import { usePalette } from '@/hooks/use-palette';
import { scanLibrary } from '@/lib/library';
import { scheduleReminders } from '@/lib/notifications';
import { loadSyncState, SERVER_REQUIRED, startAutoSync } from '@/lib/server';
import { checkStreak, onLateSync } from '@/lib/streak-check';
import { useDesktop } from '@/platform/desktop';
import { booksDirectoryUri, platformReady } from '@/platform/ready';
import { useGame } from '@/store/game';
import { useLibrary } from '@/store/library';
import { useServer } from '@/store/server';
import { useSettings } from '@/store/settings';
import '@/global.css';

SplashScreen.preventAutoHideAsync().catch(() => {});

function useHydrated() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const stores = [useSettings, useLibrary, useGame, useServer];
    let platform = false;
    const check = () => {
      if (platform && stores.every((s) => s.persist.hasHydrated())) setReady(true);
    };
    const unsubs = stores.map((s) => s.persist.onFinishHydration(check));
    // A failed read of the sync state only means merging as on the first connection.
    platformReady()
      .then(() => loadSyncState().catch(console.warn))
      .then(() => {
        platform = true;
        check();
      })
      .catch(console.error);
    return () => unsubs.forEach((u) => u());
  }, []);
  return ready;
}

export default function RootLayout() {
  const hydrated = useHydrated();
  const fontsReady = useAppFonts();
  const ready = hydrated && fontsReady;
  const p = usePalette();
  const mode = p.mode;

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(p.bg).catch(() => {});
  }, [p.bg]);

  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync().catch(() => {});
    const fixedFolder = booksDirectoryUri();
    if (fixedFolder && useLibrary.getState().folderUri !== fixedFolder) useLibrary.getState().setFolder(fixedFolder);
    if (useLibrary.getState().folderUri) scanLibrary().catch(console.warn);
    const stopSync = startAutoSync();
    const stopLateSync = onLateSync();
    void checkStreak().then(() => {
      useGame.getState().evaluate();
      scheduleReminders();
    });
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void checkStreak();
        if (useLibrary.getState().folderUri) scanLibrary().catch(console.warn);
      } else if (st === 'background') {
        scheduleReminders();
      }
    });
    return () => {
      sub.remove();
      stopLateSync();
      stopSync?.();
    };
  }, [ready]);

  const connected = useServer((s) => !!s.url);
  const pathname = usePathname();
  const mustConnect = ready && SERVER_REQUIRED && !connected && pathname !== '/onboarding';
  useEffect(() => {
    if (mustConnect) router.replace('/onboarding');
  }, [mustConnect]);

  const onboarded = useSettings((s) => s.onboarded);
  const sidebar = useDesktop() && onboarded && !/^\/(onboarding|reader)/.test(pathname);

  if (!ready) return null;

  const navTheme = mode === 'dark' ? DarkTheme : DefaultTheme;

  return (
    <SafeAreaListener onChange={({ insets }) => Uniwind.updateInsets(insets)}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: p.bg }}>
        <ReducedMotionConfig mode={p.ink ? ReduceMotion.Always : ReduceMotion.System} />
        <KeyboardProvider>
        <GluestackUIProvider mode={mode}>
          <ThemeProvider value={{ ...navTheme, colors: { ...navTheme.colors, background: p.bg, card: p.bg, text: p.text, border: p.line, primary: p.ember } }}>
            <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
            <NavigationBar hidden={false} />
            <View style={{ flex: 1, flexDirection: 'row' }}>
              {sidebar && <Sidebar />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.bg }, animation: p.ink ? 'none' : 'fade' }}>
                  <Stack.Screen name="(tabs)" />
                  <Stack.Screen name="onboarding" options={{ animation: p.ink ? 'none' : 'fade', gestureEnabled: false }} />
                  <Stack.Screen name="discover" options={{ animation: p.ink ? 'none' : 'fade' }} />
                  <Stack.Screen name="reader/[id]" options={{ animation: p.ink ? 'none' : 'fade' }} />
                </Stack>
              </View>
            </View>
            <CelebrationHost />
          </ThemeProvider>
        </GluestackUIProvider>
        </KeyboardProvider>
      </GestureHandlerRootView>
    </SafeAreaListener>
  );
}
