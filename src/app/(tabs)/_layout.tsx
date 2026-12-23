import { Redirect, Tabs } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_HEIGHT, Tap, Txt } from '@/components/kit';
import { TABS } from '@/components/tabs';
import { usePalette } from '@/hooks/use-palette';
import { useDesktop } from '@/platform/desktop';
import { useColumn } from '@/platform/layout';
import { useSettings } from '@/store/settings';
import { fonts } from '@/theme/fonts';

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

function TabBar({ state, navigation }: TabBarProps) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const column = useColumn();
  // The sidebar of the root layout takes its place.
  if (useDesktop()) return null;
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingBottom: insets.bottom,
        backgroundColor: p.surface,
      }}
    >
      <View style={{ ...column, flexDirection: 'row', height: TAB_BAR_HEIGHT, paddingHorizontal: 8 }}>
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const tab = TABS.find((t) => t.name === route.name);
          if (!tab) return null;
          const { Icon, label } = tab;
          return (
            <Tap
              key={route.key}
              feedback="select"
              scale={1}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={label}
              onPress={() => {
                const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !e.defaultPrevented) navigation.navigate(route.name);
              }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 }}
            >
              <View
                style={{
                  width: 56,
                  height: 32,
                  borderRadius: 16,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {focused && (
                  <View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      bottom: 0,
                      borderRadius: 16,
                      backgroundColor: p.ink ? p.text : p.emberSoft,
                    }}
                  />
                )}
                <Icon size={21} color={focused ? (p.ink ? p.bg : p.ember) : p.muted} strokeWidth={focused ? 2.3 : 1.9} />
              </View>
              <Txt
                v="caption"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
                maxFontSizeMultiplier={1}
                style={{ fontSize: 11.5, lineHeight: 15, fontFamily: focused ? fonts.uiBold : fonts.uiMedium, paddingHorizontal: 2, textAlign: 'center' }}
                color={focused ? p.text : p.muted}
              >
                {label}
              </Txt>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const onboarded = useSettings((s) => s.onboarded);
  const p = usePalette();
  if (!onboarded) return <Redirect href="/onboarding" />;
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: p.bg }, animation: 'none' }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="stats" />
      <Tabs.Screen name="trophies" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
