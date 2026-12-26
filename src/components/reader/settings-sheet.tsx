import { ChevronDown, ChevronUp, Moon, Sun } from 'lucide-react-native';
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, useColorScheme, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { Sheet, Stepper, Tap, Txt } from '@/components/kit';
import { FOOTER_SLOTS, ReaderFooter } from '@/components/reader/reader-footer';
import { SidePanel } from '@/components/reader/side-panel';
import { Switch } from '@/components/ui/switch';
import { useReaderTheme } from '@/hooks/use-reader-theme';
import { LOCALE, tx } from '@/i18n';
import { DIMMER_MAX, clampDimmer, clampFontSize } from '@/lib/reader-helpers';
import {
  DEFAULT_FOOTER,
  FONT_SIZE_MAX,
  FONT_SIZE_MIN,
  footerEmpty,
  useSettings,
  type FooterSlot,
  type Measure,
  type PageTurnStyle,
  type ReaderLayout,
  type TapZoneMode,
} from '@/store/settings';
import { readingFonts, type ReadingFontId } from '@/theme/fonts';
import { readerThemes, themePair, type ReaderTheme, type ReaderThemeId } from '@/theme/palette';

function Segmented<T extends string>({
  options,
  value,
  onChange,
  fg,
  muted,
  line,
  accent,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  fg: string;
  muted: string;
  line: string;
  accent: string;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, padding: 4, borderRadius: 14, backgroundColor: line }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Tap
            key={o.id}
            onPress={() => onChange(o.id)}
            feedback="select"
            scale={0.98}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{
              flex: 1,
              minHeight: 40,
              paddingVertical: 8,
              paddingHorizontal: 8,
              borderRadius: 10,
              borderWidth: on ? 1.5 : 0,
              borderColor: on ? accent : 'transparent',
              backgroundColor: on ? 'rgba(128,128,128,0.12)' : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Txt v="label" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82} color={on ? fg : muted} style={{ fontSize: 13 }}>
              {o.label}
            </Txt>
          </Tap>
        );
      })}
    </View>
  );
}

function DimmerSlider({
  dimmer,
  onChange,
  fg,
  muted,
  line,
  accent,
}: {
  dimmer: number;
  onChange: (v: number) => void;
  fg: string;
  muted: string;
  line: string;
  accent: string;
}) {
  const [width, setWidth] = useState(1);
  const wRef = useRef(1);
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const brightness = Math.round((1 - dimmer / DIMMER_MAX) * 68 + 32);
  const ratio = Math.min(1, Math.max(0, 1 - dimmer / DIMMER_MAX));

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.max(1, e.nativeEvent.layout.width);
    wRef.current = w;
    setWidth(w);
  }, []);

  const gesture = useMemo(() => {
    /* eslint-disable react-hooks/refs -- gesture callbacks run outside render */
    const setAt = (x: number) => {
      const bright = Math.min(1, Math.max(0, x / Math.max(1, wRef.current)));
      onChangeRef.current(clampDimmer((1 - bright) * DIMMER_MAX));
    };
    const pan = Gesture.Pan()
      .activeOffsetX([-8, 8])
      .failOffsetY([-12, 12])
      .runOnJS(true)
      .onUpdate((e) => setAt(e.x))
      .onEnd((e) => setAt(e.x));
    const tap = Gesture.Tap()
      .maxDuration(260)
      .runOnJS(true)
      .onEnd((e) => setAt(e.x));
    return Gesture.Race(pan, tap);
    /* eslint-enable react-hooks/refs */
  }, []);

  const thumbSize = 18;
  const thumbLeft = Math.min(Math.max(0, width - thumbSize), Math.max(0, ratio * width - thumbSize / 2));

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
      <Sun size={18} color={muted} />
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={tx('Brillo en lectura', 'Reading brightness')}
          accessibilityValue={{ min: 32, max: 100, now: brightness }}
          onLayout={onLayout}
          style={{ flex: 1, minHeight: 40, justifyContent: 'center' }}
        >
          <View style={{ height: 5, borderRadius: 3, backgroundColor: line }}>
            <View style={{ height: 5, width: `${ratio * 100}%`, borderRadius: 3, backgroundColor: accent }} />
          </View>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: thumbLeft,
              width: thumbSize,
              height: thumbSize,
              borderRadius: thumbSize / 2,
              backgroundColor: accent,
            }}
          />
        </View>
      </GestureDetector>
      <Txt v="mono" color={fg} style={{ width: 42, textAlign: 'right', fontSize: 12 }}>
        {brightness}%
      </Txt>
    </View>
  );
}

function SlotPicker({
  label,
  value,
  onChange,
  fg,
  muted,
  line,
  accent,
  fixedLayout,
}: {
  label: string;
  value: FooterSlot;
  onChange: (v: FooterSlot) => void;
  fg: string;
  muted: string;
  line: string;
  accent: string;
  fixedLayout?: boolean;
}) {
  return (
    <View style={{ marginTop: 12 }}>
      <Txt v="caption" color={muted}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {FOOTER_SLOTS.filter((o) => !fixedLayout || (o.id !== 'chapter' && o.id !== 'chapterLeft')).map((o) => {
          const on = o.id === value;
          return (
            <Tap
              key={o.id}
              onPress={() => onChange(o.id)}
              feedback="select"
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 22, borderWidth: 1.5, borderColor: on ? accent : 'transparent', backgroundColor: on ? 'transparent' : line }}
            >
              <Txt v="label" color={on ? fg : muted} style={{ fontSize: 13 }}>
                {o.label}
              </Txt>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const PREVIEW = { progress: 0.42, chapterLeftMin: 12, bookLeftMin: 254, page: 128, pages: 304, chapterTitle: tx('La casa del árbol', 'The tree house'), sessionSec: 1104 };

const TAP_ZONE_HINT: Record<TapZoneMode, string> = {
  standard: tx('Izquierda atrás, centro menú, derecha adelante', 'Left back, center menu, right next'),
  oneHand: tx('Izquierda arriba atrás, resto laterales adelante', 'Top left back, remaining edges next'),
  swipeOnly: tx('Solo deslizar para pasar página, tocar abre el menú', 'Swipe only to turn pages, tap opens menu'),
};

const SHORTCUTS: [string, string][] = [
  ['←  →', tx('Pasar página', 'Turn page')],
  ['T', tx('Índice', 'Contents')],
  ['/', tx('Buscar', 'Search')],
  ['B', tx('Marcador', 'Bookmark')],
  ['S', tx('Ajustes', 'Settings')],
  ['F', tx('Pantalla completa', 'Full screen')],
  ['Esc', tx('Cerrar panel', 'Close panel')],
];

function Shortcuts({ fg, muted, line, fixedLayout }: { fg: string; muted: string; line: string; fixedLayout: boolean }) {
  const rows: [string, string][] = [...SHORTCUTS, ['+  −', fixedLayout ? 'Zoom' : tx('Tamaño de letra', 'Text size')]];
  return (
    <View style={{ marginTop: 24, gap: 8 }}>
      <Txt v="eyebrow" color={muted} style={{ marginBottom: 4 }}>
        {tx('Atajos de teclado', 'Keyboard shortcuts')}
      </Txt>
      {rows.filter(([keys]) => !fixedLayout || keys !== '/').map(([keys, label]) => (
        <View key={keys} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Txt v="label" color={fg} style={{ fontSize: 14 }}>
            {label}
          </Txt>
          <View style={{ minWidth: 30, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: line, alignItems: 'center' }}>
            <Txt v="mono" color={fg} style={{ fontSize: 12 }}>
              {keys}
            </Txt>
          </View>
        </View>
      ))}
    </View>
  );
}

const MODES = [
  { id: 'light', key: 'lightTheme', Icon: Sun, label: tx('Claro', 'Light') },
  { id: 'dark', key: 'darkTheme', Icon: Moon, label: tx('Oscuro', 'Dark') },
] as const;

function ThemeSettings({ t, docked }: { t: ReaderTheme; docked: boolean }) {
  const r = useSettings((s) => s.reader);
  const setReader = useSettings((s) => s.setReader);
  const device = useColorScheme() === 'light' ? 'lightTheme' : 'darkTheme';
  // Starts with the theme on screen, and goes back to it when the device changes.
  const [picked, setPicked] = useState<{ device: typeof device; key: typeof device } | null>(null);
  const editing = picked?.device === device ? picked.key : device;
  const target = r.autoTheme ? editing : 'theme';
  const autoLabel = tx('Cambiar con el dispositivo', 'Match the device');

  return (
    <>
      <Txt v="eyebrow" color={t.muted} style={{ marginTop: 18 }}>
        {tx('Tema', 'Theme')}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
        <Txt v="label" color={t.text} style={{ flex: 1, paddingRight: 10 }}>
          {autoLabel}
        </Txt>
        <Switch
          testID="reader-theme-auto"
          accessibilityLabel={autoLabel}
          value={r.autoTheme}
          onValueChange={(autoTheme) => setReader(autoTheme ? { autoTheme, ...themePair(r) } : { autoTheme, theme: t.id })}
          trackColor={{ false: t.line, true: t.accent }}
          thumbColor="#fff"
        />
      </View>
      {r.autoTheme && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 6 }}>
          {MODES.map(({ id, key, Icon, label }) => {
            const th = readerThemes[r[key]];
            const on = key === editing;
            return (
              <Tap
                testID={`reader-theme-mode-${id}`}
                key={id}
                onPress={() => setPicked({ device, key })}
                feedback="select"
                scale={0.98}
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${th.label}`}
                accessibilityState={{ selected: on }}
                style={{ flex: 1, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: th.bg, borderWidth: 2, borderColor: on ? t.accent : t.line }}
              >
                <Icon size={18} color={th.text} />
                <View style={{ flex: 1 }}>
                  <Txt v="label" numberOfLines={1} color={th.text} style={{ fontSize: 13.5 }}>
                    {label}
                  </Txt>
                  <Txt v="caption" numberOfLines={1} color={th.muted} style={{ fontSize: 11.5 }}>
                    {th.label}
                  </Txt>
                </View>
              </Tap>
            );
          })}
        </View>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
        {(Object.keys(readerThemes) as ReaderThemeId[]).map((id) => {
          const th = readerThemes[id];
          const on = id === r[target];
          return (
            <Tap testID={`reader-theme-${id}`} key={id} onPress={() => setReader({ [target]: id })} feedback="select" accessibilityRole="button" accessibilityState={{ selected: on }} style={{ width: docked ? '30%' : '31.5%', alignItems: 'center', gap: 4 }}>
              <View style={{ width: '100%', minHeight: 44, paddingVertical: 8, borderRadius: 14, backgroundColor: th.bg, borderWidth: 2, borderColor: on ? th.accent : t.line, alignItems: 'center', justifyContent: 'center' }}>
                <Txt style={{ fontFamily: 'Fraunces_600SemiBold', fontSize: 18, color: th.text }}>Aa</Txt>
              </View>
              <Txt v="caption" numberOfLines={1} color={on ? t.text : t.muted} style={{ fontSize: 11.5 }}>
                {th.label}
              </Txt>
            </Tap>
          );
        })}
      </View>
    </>
  );
}

export function ReaderSettingsSheet({ open, onClose, fixedLayout = false, docked = false }: { open: boolean; onClose: () => void; fixedLayout?: boolean; /** Shown next to the text instead of over it. */ docked?: boolean }) {
  const r = useSettings((s) => s.reader);
  const eink = useSettings((s) => s.eink);
  const setReader = useSettings((s) => s.setReader);
  const [footerOpen, setFooterOpen] = useState(false);
  const t = useReaderTheme();
  const isEink = eink || t.id === 'eink';
  const defaultFooter = fixedLayout ? { ...DEFAULT_FOOTER, left: 'pages' as const } : DEFAULT_FOOTER;
  const scrim = t.statusBar === 'dark' ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.22)';

  const body = (
      <View style={{ width: '100%', paddingTop: 4 }}>
        {!fixedLayout && (
          <>
            <Txt v="eyebrow" color={t.muted}>
              {tx('Tamaño de letra', 'Text size')}
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
              <Tap
                onPress={() => setReader({ size: clampFontSize(r.size - 1, FONT_SIZE_MIN, FONT_SIZE_MAX) })}
                feedback="select"
                accessibilityRole="button"
                accessibilityLabel={tx('Reducir letra', 'Smaller text')}
                style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: t.line, alignItems: 'center', justifyContent: 'center' }}
              >
                <Txt style={{ fontFamily: readingFonts[r.font].regular, fontSize: 16, color: t.text }}>A</Txt>
              </Tap>
              <View style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10 }}>
                <Txt numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ fontFamily: readingFonts[r.font].regular, fontSize: Math.min(r.size, 28), lineHeight: Math.min(r.size, 28) * 1.18, color: t.text }}>
                  Aa
                </Txt>
                <Txt v="mono" color={t.muted} style={{ fontSize: 12 }}>
                  {r.size} pt
                </Txt>
              </View>
              <Tap
                onPress={() => setReader({ size: clampFontSize(r.size + 1, FONT_SIZE_MIN, FONT_SIZE_MAX) })}
                feedback="select"
                accessibilityRole="button"
                accessibilityLabel={tx('Aumentar letra', 'Larger text')}
                style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: t.line, alignItems: 'center', justifyContent: 'center' }}
              >
                <Txt style={{ fontFamily: readingFonts[r.font].regular, fontSize: 24, color: t.text }}>A</Txt>
              </Tap>
            </View>
          </>
        )}

        {!isEink && (
          <>
            <Txt v="eyebrow" color={t.muted} style={{ marginTop: fixedLayout ? 0 : 18 }}>
              {tx('Brillo en lectura', 'Reading brightness')}
            </Txt>
            <DimmerSlider
              dimmer={r.dimmer}
              onChange={(dimmer) => setReader({ dimmer })}
              fg={t.text}
              muted={t.muted}
              line={t.line}
              accent={t.accent}
            />
          </>
        )}

        <ThemeSettings t={t} docked={docked} />

        {!fixedLayout && (
          <>
            <Txt v="eyebrow" color={t.muted} style={{ marginTop: 18 }}>
              {tx('Tipografía', 'Typeface')}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {(Object.keys(readingFonts) as ReadingFontId[]).map((id) => {
                const f = readingFonts[id];
                const on = id === r.font;
                return (
                  <Tap
                    key={id}
                    onPress={() => setReader({ font: id })}
                    feedback="select"
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={{ width: '48.5%', minHeight: 48, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1.5, borderColor: on ? t.accent : 'transparent', backgroundColor: on ? 'transparent' : t.line, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Txt numberOfLines={1} style={{ fontFamily: f.regular, fontSize: 17, color: t.text }}>
                      {f.label}
                    </Txt>
                  </Tap>
                );
              })}
            </View>

            <Txt v="eyebrow" color={t.muted} style={{ marginTop: 18 }}>
              {tx('Lectura', 'Reading')}
            </Txt>
            <Segmented<ReaderLayout>
              value={r.layout}
              onChange={(layout) => setReader({ layout })}
              fg={t.text}
              muted={t.muted}
              line={t.line}
              accent={t.accent}
              options={[
                { id: 'paged', label: tx('Páginas', 'Pages') },
                { id: 'scroll', label: tx('Desplazamiento', 'Scroll') },
              ]}
            />
            {r.layout === 'paged' && !isEink && (
              <>
                <Txt v="caption" color={t.muted} style={{ marginTop: 12 }}>
                  {tx('Transición', 'Transition')}
                </Txt>
                <Segmented<PageTurnStyle>
                  value={r.turnStyle}
                  onChange={(turnStyle) => setReader({ turnStyle })}
                  fg={t.text}
                  muted={t.muted}
                  line={t.line}
                  accent={t.accent}
                  options={[
                    { id: 'slide', label: tx('Deslizar', 'Slide') },
                    { id: 'fade', label: tx('Fundido', 'Fade') },
                    { id: 'none', label: tx('Instantáneo', 'Instant') },
                  ]}
                />
              </>
            )}

            {docked && r.layout === 'paged' && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, marginTop: 6 }}>
                <Txt v="label" color={t.text} style={{ flex: 1, paddingRight: 10 }}>
                  {tx('Dos páginas si caben', 'Two pages when they fit')}
                </Txt>
                <Switch testID="reader-spread" accessibilityLabel={tx('Dos páginas si caben', 'Two pages when they fit')} value={r.spread} onValueChange={(spread) => setReader({ spread })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
              </View>
            )}
            {docked && (
              <>
                <Txt v="caption" color={t.muted} style={{ marginTop: 12 }}>
                  {tx('Ancho del texto', 'Text width')}
                </Txt>
                <Segmented<Measure>
                  value={r.measure}
                  onChange={(measure) => setReader({ measure })}
                  fg={t.text}
                  muted={t.muted}
                  line={t.line}
                  accent={t.accent}
                  options={[
                    { id: 'narrow', label: tx('Estrecho', 'Narrow') },
                    { id: 'normal', label: 'Normal' },
                    { id: 'wide', label: tx('Ancho', 'Wide') },
                  ]}
                />
              </>
            )}

            {!docked && (
              <>
                <Txt v="eyebrow" color={t.muted} style={{ marginTop: 20 }}>
                  {tx('Gestos', 'Gestures')}
                </Txt>
                <Txt v="caption" color={t.muted} style={{ marginTop: 8 }}>
                  {tx('Zonas táctiles', 'Tap zones')}
                </Txt>
                <Segmented<TapZoneMode>
                  value={r.tapZones}
                  onChange={(tapZones) => setReader({ tapZones })}
                  fg={t.text}
                  muted={t.muted}
                  line={t.line}
                  accent={t.accent}
                  options={[
                    { id: 'standard', label: tx('Clásico', 'Standard') },
                    { id: 'oneHand', label: tx('Una mano', 'One hand') },
                    { id: 'swipeOnly', label: tx('Solo deslizar', 'Swipe only') },
                  ]}
                />
                <Txt v="caption" color={t.muted} style={{ marginTop: 6, fontSize: 11.5 }}>
                  {TAP_ZONE_HINT[r.tapZones]}
                </Txt>
                <View style={{ marginTop: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                    <Txt v="label" color={t.text} style={{ flex: 1, paddingRight: 10 }}>
                      {tx('Pellizcar para tamaño de letra', 'Pinch to resize text')}
                    </Txt>
                    <Switch value={r.pinchZoom} onValueChange={(pinchZoom) => setReader({ pinchZoom })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
                  </View>
                  {r.layout === 'paged' && !isEink && !(Platform.OS === 'android' && r.volumeKeys) && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                      <Txt v="label" color={t.text} style={{ flex: 1, paddingRight: 10 }}>
                        {tx('Brillo en borde izquierdo', 'Left-edge brightness drag')}
                      </Txt>
                      <Switch value={r.edgeDimmer} onValueChange={(edgeDimmer) => setReader({ edgeDimmer })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
                    </View>
                  )}
                  {Platform.OS === 'android' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                      <Txt v="label" color={t.text} style={{ flex: 1, paddingRight: 10 }}>
                        {tx('Pasar página con el volumen', 'Turn pages with volume keys')}
                      </Txt>
                      <Switch value={r.volumeKeys} onValueChange={(volumeKeys) => setReader({ volumeKeys })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
                    </View>
                  )}
                </View>
              </>
            )}
          </>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 }}>
          <Txt v="eyebrow" color={t.muted}>
            {tx('Pie de página', 'Footer')}
          </Txt>
          <Tap
            testID="reader-footer-clear"
            onPress={() => setReader({ footer: footerEmpty(r.footer) ? defaultFooter : { left: 'none', right: 'none', bar: false } })}
            feedback="select"
            accessibilityRole="button"
            style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}
          >
            <Txt v="label" color={t.accent} style={{ fontSize: 13.5 }}>
              {footerEmpty(r.footer) ? tx('Restaurar', 'Restore') : tx('Vaciar', 'Clear all')}
            </Txt>
          </Tap>
        </View>
        <Tap
          onPress={() => setFooterOpen((cur) => !cur)}
          feedback="select"
          accessibilityRole="button"
          accessibilityState={{ expanded: footerOpen }}
          accessibilityLabel={tx('Personalizar pie de página', 'Customize footer')}
          style={{ marginTop: 6, minHeight: 48, borderRadius: 14, overflow: 'hidden', backgroundColor: t.line, flexDirection: 'row', alignItems: 'center', paddingRight: 12 }}
        >
          <View style={{ flex: 1, height: 48, justifyContent: 'center' }}>
            {footerEmpty(r.footer) ? (
              <Txt v="caption" color={t.muted} style={{ paddingHorizontal: 14 }}>
                {tx('Solo texto, toca para editar', 'Just the text, tap to edit')}
              </Txt>
            ) : (
              <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, top: 0 }}>
                <ReaderFooter prefs={r.footer} input={fixedLayout ? { ...PREVIEW, chapterLeftMin: null, chapterTitle: undefined } : PREVIEW} theme={{ ...t, bg: 'transparent' }} margin={14} bottomInset={10} />
              </View>
            )}
          </View>
          {footerOpen ? <ChevronUp size={18} color={t.muted} /> : <ChevronDown size={18} color={t.muted} />}
        </Tap>
        {footerOpen && (
          <View style={{ paddingTop: 2 }}>
            <SlotPicker fixedLayout={fixedLayout} label={tx('Izquierda', 'Left')} value={r.footer.left} onChange={(left) => setReader({ footer: { ...r.footer, left } })} fg={t.text} muted={t.muted} line={t.line} accent={t.accent} />
            <SlotPicker fixedLayout={fixedLayout} label={tx('Derecha', 'Right')} value={r.footer.right} onChange={(right) => setReader({ footer: { ...r.footer, right } })} fg={t.text} muted={t.muted} line={t.line} accent={t.accent} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, marginTop: 4 }}>
              <Txt v="label" color={t.text}>
                {tx('Barra de progreso', 'Progress bar')}
              </Txt>
              <Switch value={r.footer.bar} onValueChange={(bar) => setReader({ footer: { ...r.footer, bar } })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
            </View>
          </View>
        )}

        {!fixedLayout && (
          <View style={{ marginTop: 18, gap: 6 }}>
            <Txt v="eyebrow" color={t.muted} style={{ marginBottom: 4 }}>
              {tx('Ajustes finos', 'Fine-tuning')}
            </Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 4 }}>
              <Txt v="label" color={t.text}>
                {tx('Interlineado', 'Line height')}
              </Txt>
              <Stepper
                value={r.lineHeight}
                min={1.2}
                max={2.2}
                step={0.08}
                display={r.lineHeight.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                label={tx('interlineado', 'line height')}
                fg={t.text}
                btnBg={t.line}
                onChange={(v) => setReader({ lineHeight: Math.round(v * 100) / 100 })}
              />
            </View>
            {!docked && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 4 }}>
                <Txt v="label" color={t.text}>
                  {tx('Márgenes', 'Margins')}
                </Txt>
                <Stepper
                  value={r.margin}
                  min={12}
                  max={48}
                  step={4}
                  display={`${r.margin} dp`}
                  label={tx('márgenes', 'margins')}
                  fg={t.text}
                  btnBg={t.line}
                  onChange={(v) => setReader({ margin: Math.round(v) })}
                />
              </View>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
              <Txt v="label" color={t.text}>
                {tx('Sangría editorial', 'First-line indent')}
              </Txt>
              <Switch value={r.indent} onValueChange={(indent) => setReader({ indent })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
              <Txt v="label" color={t.text}>
                {tx('Justificar texto', 'Justify text')}
              </Txt>
              <Switch value={r.justify} onValueChange={(justify) => setReader({ justify })} trackColor={{ false: t.line, true: t.accent }} thumbColor="#fff" />
            </View>
          </View>
        )}
        {docked && <Shortcuts fg={t.text} muted={t.muted} line={t.line} fixedLayout={fixedLayout} />}
      </View>
  );

  if (docked) return open ? <SidePanel testID="reader-settings-panel" title={tx('Ajustes de lectura', 'Reading settings')} theme={t} side="right" scroll onClose={onClose}>{body}</SidePanel> : null;
  return (
    <Sheet open={open} onClose={onClose} bg={t.bg} fg={t.muted} scrim={scrim} maxHeight="58%" scroll>
      {body}
    </Sheet>
  );
}
