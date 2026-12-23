import { ArrowLeft, Bookmark, ChevronLeft, ChevronRight, ListTree, Maximize, Minimize, Search, Type, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react-native';
import React from 'react';
import { View, type ViewStyle } from 'react-native';

import { Tap, Txt } from '@/components/kit';
import { tx } from '@/i18n';
import type { ReaderFooter } from '@/store/settings';
import { fonts } from '@/theme/fonts';
import type { ReaderTheme } from '@/theme/palette';

import { useFooterTexts, type FooterInput } from './reader-footer';

/** A click leaves the focus where it was, so that the space bar keeps turning pages. */
const keepFocus = { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() } as object;

/** global.css shows the hint under the button while the mouse is over it. */
const hint = (text: string, end?: boolean) => ({ dataSet: { tap: '', hint: text, ...(end ? { hintEnd: '' } : null) } }) as object;

function BarButton({ testID, Icon, label, name, shortcut, theme, on, filled, end, onPress }: { testID: string; Icon: LucideIcon; /** Visible text. */ label?: string; name: string; shortcut?: string; theme: ReaderTheme; on?: boolean; filled?: boolean; end?: boolean; onPress: () => void }) {
  const color = on ? theme.accent : theme.text;
  return (
    <Tap
      testID={testID}
      {...keepFocus}
      {...hint(shortcut ? `${name}  ${shortcut}` : name, end)}
      feedback="select"
      accessibilityRole="button"
      accessibilityLabel={name}
      {...(on === undefined ? null : { 'aria-pressed': on })}
      onPress={onPress}
      style={{ minWidth: 40, height: 40, paddingHorizontal: label ? 12 : 0, borderRadius: 10, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: on && !filled ? theme.line : 'transparent' }}
    >
      <Icon size={19} color={color} fill={on && filled ? color : 'transparent'} />
      {!!label && (
        <Txt v="label" color={color} style={{ fontSize: 14, fontFamily: fonts.uiMedium }}>
          {label}
        </Txt>
      )}
    </Tap>
  );
}

const edge = (theme: ReaderTheme, side: 'Top' | 'Bottom'): ViewStyle => (theme.id === 'eink' ? { [`border${side}Width`]: 1.5, [`border${side}Color`]: theme.text } : {});

/** In full screen the bars float over the page, and only while the mouse is near them. */
const floating = (side: 'top' | 'bottom', float: boolean, visible: boolean): ViewStyle =>
  float ? ({ position: 'absolute', left: 0, right: 0, [side]: 0, zIndex: 30, opacity: visible ? 1 : 0, pointerEvents: visible ? 'auto' : 'none' } as ViewStyle) : { zIndex: 30 };

export function DesktopTopBar({
  theme,
  title,
  subtitle,
  panel,
  pdf,
  bookmarked,
  float,
  visible,
  full,
  extra,
  onClose,
  onContents,
  onSearch,
  onSettings,
  onBookmark,
  onFullscreen,
  onZoom,
}: {
  theme: ReaderTheme;
  title: string;
  subtitle?: string;
  panel: string;
  pdf: boolean;
  bookmarked: boolean;
  float: boolean;
  visible: boolean;
  full: boolean;
  extra?: React.ReactNode;
  onClose: () => void;
  onContents: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onBookmark: () => void;
  onFullscreen?: () => void;
  onZoom: (dir: 1 | -1) => void;
}) {
  const shared = { theme };
  return (
    <View testID="reader-top-bar" role="toolbar" accessibilityLabel={tx('Lectura', 'Reading')} style={[{ height: 56, flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 12, backgroundColor: theme.surface ?? theme.bg }, edge(theme, 'Bottom'), floating('top', float, visible)]}>
      <View style={{ flexGrow: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <BarButton {...shared} testID="reader-close" Icon={ArrowLeft} name={tx('Cerrar lectura', 'Close reading')} onPress={onClose} />
        <BarButton {...shared} testID="reader-toc" Icon={ListTree} label={pdf ? tx('Marcadores', 'Bookmarks') : tx('Índice', 'Contents')} name={pdf ? tx('Marcadores', 'Bookmarks') : tx('Índice y marcadores', 'Contents and bookmarks')} shortcut="T" on={panel === 'toc' || panel === 'bookmarks'} onPress={onContents} />
        {!pdf && <BarButton {...shared} testID="reader-search" Icon={Search} name={tx('Buscar en el libro', 'Search in book')} shortcut="/" on={panel === 'search'} onPress={onSearch} />}
      </View>
      <View style={{ flexShrink: 1, minWidth: 0, alignItems: 'center' }}>
        <Txt v="label" color={theme.text} numberOfLines={1} style={{ fontSize: 14 }}>
          {title}
        </Txt>
        {!!subtitle && subtitle !== title && (
          <Txt v="caption" color={theme.muted} numberOfLines={1} style={{ fontSize: 12 }}>
            {subtitle}
          </Txt>
        )}
      </View>
      <View style={{ flexGrow: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
        {extra}
        {pdf && (
          <>
            <BarButton {...shared} testID="reader-zoom-out" Icon={ZoomOut} name={tx('Alejar', 'Zoom out')} shortcut="−" onPress={() => onZoom(-1)} />
            <BarButton {...shared} testID="reader-zoom-in" Icon={ZoomIn} name={tx('Acercar', 'Zoom in')} shortcut="+" onPress={() => onZoom(1)} />
          </>
        )}
        <BarButton {...shared} testID="reader-bookmark" Icon={Bookmark} filled on={bookmarked} name={bookmarked ? tx('Quitar marcador', 'Remove bookmark') : tx('Guardar marcador', 'Add bookmark')} shortcut="B" onPress={onBookmark} />
        {onFullscreen && <BarButton {...shared} testID="reader-fullscreen" Icon={full ? Minimize : Maximize} name={full ? tx('Salir de pantalla completa', 'Exit full screen') : tx('Pantalla completa', 'Full screen')} shortcut="F" onPress={onFullscreen} />}
        <BarButton {...shared} testID="reader-settings" Icon={Type} label={tx('Ajustes', 'Settings')} name={tx('Ajustes de lectura', 'Reading settings')} shortcut="S" end on={panel === 'settings'} onPress={onSettings} />
      </View>
    </View>
  );
}

/** The footer that the reader chose, with the progress bar turned into a control. */
export function DesktopBottomBar({ theme, prefs, input, float, visible, children }: { theme: ReaderTheme; prefs: ReaderFooter; input: FooterInput; float: boolean; visible: boolean; children: React.ReactNode }) {
  const { left, right } = useFooterTexts(prefs, input);
  return (
    <View testID="reader-bottom-bar" style={[{ height: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, backgroundColor: theme.surface ?? theme.bg }, edge(theme, 'Top'), floating('bottom', float, visible)]}>
      <Txt v="mono" color={theme.muted} numberOfLines={1} style={{ fontSize: 12, minWidth: 124, maxWidth: 280 }}>
        {left ?? ''}
      </Txt>
      <View style={{ flex: 1 }}>{prefs.bar ? children : null}</View>
      <Txt v="mono" color={theme.muted} numberOfLines={1} style={{ fontSize: 12, minWidth: 124, maxWidth: 280, textAlign: 'right' }}>
        {right ?? ''}
      </Txt>
    </View>
  );
}

/** Space that the arrows take at each side of the page. */
export const TURN_SPACE = 72;

export function PageArrows({ theme, onTurn }: { theme: ReaderTheme; onTurn: (dir: 1 | -1) => void }) {
  return ([-1, 1] as const).map((dir) => {
    const Icon = dir < 0 ? ChevronLeft : ChevronRight;
    return (
      <Tap
        key={dir}
        {...keepFocus}
        testID={dir < 0 ? 'reader-page-prev' : 'reader-page-next'}
        feedback={false}
        scale={1}
        accessibilityRole="button"
        accessibilityLabel={dir < 0 ? tx('Página anterior', 'Previous page') : tx('Página siguiente', 'Next page')}
        onPress={() => onTurn(dir)}
        style={{ position: 'absolute', top: 0, bottom: 0, width: TURN_SPACE - 8, alignItems: 'center', justifyContent: 'center', zIndex: 5, ...(dir < 0 ? { left: 0 } : { right: 0 }) }}
      >
        <Icon size={28} color={theme.muted} strokeWidth={1.75} />
      </Tap>
    );
  });
}
