import { router, usePathname } from 'expo-router';
import React from 'react';
import { View } from 'react-native';

import { Tap, Txt } from '@/components/kit';
import { TABS, type TabName } from '@/components/tabs';
import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';
import { SIDEBAR_WIDTH } from '@/platform/layout';
import { fonts } from '@/theme/fonts';

/** Screens outside the tabs keep the tab they are opened from. */
function activeTab(pathname: string): TabName {
  if (pathname.startsWith('/achievements')) return 'trophies';
  if (pathname.startsWith('/discover')) return 'library';
  return TABS.find((tab) => tab.name !== 'index' && pathname === `/${tab.name}`)?.name ?? 'index';
}

/** Navigation of the computer layout, in place of the tab bar. */
export function Sidebar() {
  const p = usePalette();
  const active = activeTab(usePathname());
  return (
    <View
      testID="sidebar"
      role="navigation"
      accessibilityLabel={tx('Principal', 'Main')}
      style={{ width: SIDEBAR_WIDTH, paddingHorizontal: 14, paddingTop: 30, gap: 4, backgroundColor: p.surface, borderRightWidth: p.ink ? 1.5 : 0, borderRightColor: p.text }}
    >
      <Txt v="title" style={{ fontFamily: fonts.displayBlack, fontSize: 28, lineHeight: 34, paddingHorizontal: 14, marginBottom: 22 }}>
        Ávido
      </Txt>
      {TABS.map(({ name, href, label, Icon }) => {
        const on = name === active;
        const color = on ? (p.ink ? p.bg : p.ember) : p.soft;
        return (
          <Tap
            key={name}
            testID={`sidebar-${name}`}
            feedback="select"
            scale={0.99}
            accessibilityRole="link"
            {...(on ? { 'aria-current': 'page' } : null)}
            onPress={() => router.navigate(href)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 46, paddingHorizontal: 14, borderRadius: 12, backgroundColor: on ? (p.ink ? p.text : p.emberSoft) : 'transparent' }}
          >
            <Icon size={20} color={color} strokeWidth={on ? 2.3 : 1.9} />
            <Txt v="label" color={on ? (p.ink ? p.bg : p.text) : p.soft} style={{ fontSize: 15, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
              {label}
            </Txt>
          </Tap>
        );
      })}
    </View>
  );
}
