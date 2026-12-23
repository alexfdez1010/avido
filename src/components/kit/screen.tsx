import React from 'react';
import { ScrollView, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePalette } from '@/hooks/use-palette';
import { useDesktop } from '@/platform/desktop';
import { useColumn } from '@/platform/layout';

import { Txt } from './txt';

export const TAB_BAR_HEIGHT = 68;
export const TAB_BAR_SPACE = TAB_BAR_HEIGHT + 8;
export const GUTTER = 20;

/** Margins of a main screen: under the clock and above the tab bar, or next to the sidebar on a computer. */
export function useScreenInsets() {
  const insets = useSafeAreaInsets();
  return useDesktop()
    ? { top: 36, bottom: 48, gutter: 40 }
    : { top: insets.top + 18, bottom: insets.bottom + TAB_BAR_SPACE + 24, gutter: GUTTER };
}

export function Screen({ children, scroll = true, pad, ...rest }: ScrollViewProps & { scroll?: boolean; pad?: number }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const column = useColumn();
  const desktop = useDesktop();
  const { top, bottom, gutter } = useScreenInsets();
  if (!scroll)
    return (
      <View
        style={{
          ...column,
          flex: 1,
          backgroundColor: p.bg,
          paddingTop: insets.top,
          paddingHorizontal: pad ?? gutter,
        }}
      >
        {children}
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <ScrollView
        {...rest}
        style={{ flex: 1, backgroundColor: p.bg }}
        contentContainerStyle={{
          ...column,
          paddingTop: top,
          paddingHorizontal: pad ?? gutter,
          paddingBottom: bottom,
        }}
        showsVerticalScrollIndicator={desktop}
      >
        {children}
      </ScrollView>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: insets.top,
          backgroundColor: p.bg,
          opacity: 1,
        }}
      />
    </View>
  );
}

/** Two columns on a computer. Elsewhere, one after the other. */
export function Columns({ main, side, ratio = 1 }: { main: React.ReactNode; side: React.ReactNode; ratio?: number }) {
  if (!useDesktop())
    return (
      <>
        {main}
        {side}
      </>
    );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 32 }}>
      <View style={{ flex: ratio, minWidth: 0 }}>{main}</View>
      <View style={{ flex: 1, minWidth: 0 }}>{side}</View>
    </View>
  );
}

export function PageHeader({ eyebrow, title, right, children }: { eyebrow?: React.ReactNode; title: React.ReactNode; right?: React.ReactNode; children?: React.ReactNode }) {
  const heading = typeof title === 'string' ? <Txt v="display">{title}</Txt> : title;
  return (
    <View style={{ paddingBottom: 16 }}>
      {eyebrow ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 }}>
            {typeof eyebrow === 'string' ? (
              <Txt v="eyebrow" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                {eyebrow}
              </Txt>
            ) : (
              <View style={{ flex: 1 }}>{eyebrow}</View>
            )}
            {right}
          </View>
          <View style={{ marginTop: 6 }}>{heading}</View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 12, rowGap: 8 }}>
          <View style={{ flexShrink: 1, flexGrow: 1 }}>{heading}</View>
          {right}
        </View>
      )}
      {children}
    </View>
  );
}

export function Card({ children, style, tint, flat }: { children: React.ReactNode; style?: object; tint?: string; flat?: boolean }) {
  const p = usePalette();
  return (
    <View
      style={[
        {
          backgroundColor: flat ? 'transparent' : tint ?? p.surface,
          borderRadius: 16,
          borderCurve: 'continuous',
          borderWidth: p.ink ? 1.5 : 0,
          borderColor: p.ink ? p.text : 'transparent',
          padding: 18,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Divider({ inset = 0, style }: { inset?: number; style?: object }) {
  return <View style={[{ height: 8, marginLeft: inset }, style]} />;
}

export function SectionTitle({ children, right, first }: { children: React.ReactNode; right?: React.ReactNode; first?: boolean }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginTop: first ? 22 : 36,
        marginBottom: 14,
        minHeight: 24,
      }}
    >
      {typeof children === 'string' ? (
        <Txt v="headline" style={{ flex: 1 }}>
          {children}
        </Txt>
      ) : (
        children
      )}
      {right}
    </View>
  );
}

export function Stat({ value, label, accent }: { value: string; label: string; accent?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Txt v="numeral" color={accent} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.68} maxFontSizeMultiplier={1.2} style={{ fontSize: 23, lineHeight: 28 }}>
        {value}
      </Txt>
      <Txt v="eyebrow" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} maxFontSizeMultiplier={1.15} style={{ fontSize: 9.5 }}>
        {label}
      </Txt>
    </View>
  );
}

export function StatRow({ items }: { items: { value: string; label: string; accent?: string; weight?: number }[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {items.map((it) => (
        <View key={it.label} style={{ flex: it.weight ?? 1, minWidth: 0, flexDirection: 'row' }}>
          <Stat {...it} />
        </View>
      ))}
    </View>
  );
}
