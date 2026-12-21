import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { haptic, Tap, Txt } from '@/components/kit';
import { tx } from '@/i18n';
import type { ReaderTheme } from '@/theme/palette';

type Props = {
  progress: number;
  theme: ReaderTheme;
  chapterStops?: number[];
  canPrevChapter: boolean;
  canNextChapter: boolean;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  describeProgress: (p: number) => { title: string; detail: string };
  onCommit: (p: number) => void;
};

function sampleStops(stops: number[] | undefined): number[] {
  if (!stops || stops.length <= 1) return [];
  const inner = stops.filter((s) => s > 0.02 && s < 0.98);
  if (inner.length <= 32) return inner;
  const out: number[] = [];
  const step = inner.length / 32;
  for (let i = 0; i < 32; i++) out.push(inner[Math.floor(i * step)]);
  return out;
}

export function ReaderScrubber({
  progress,
  theme,
  chapterStops,
  canPrevChapter,
  canNextChapter,
  onPrevChapter,
  onNextChapter,
  describeProgress,
  onCommit,
}: Props) {
  const [trackW, setTrackW] = useState(1);
  const [scrubPos, setScrubPos] = useState<number | null>(null);
  const widthRef = useRef(1);
  const commitRef = useRef(onCommit);

  useLayoutEffect(() => {
    commitRef.current = onCommit;
  }, [onCommit]);

  const ticks = useMemo(() => sampleStops(chapterStops), [chapterStops]);
  const display = scrubPos ?? Math.min(1, Math.max(0, progress));
  const preview = scrubPos !== null ? describeProgress(scrubPos) : null;

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.max(1, e.nativeEvent.layout.width);
    widthRef.current = w;
    setTrackW(w);
  }, []);

  const gesture = useMemo(() => {
    /* eslint-disable react-hooks/refs -- gesture callbacks run outside render */
    const ratioAt = (x: number) => Math.min(1, Math.max(0, x / Math.max(1, widthRef.current)));
    const pan = Gesture.Pan()
      .activeOffsetX([-3, 3])
      .runOnJS(true)
      .onStart((e) => setScrubPos(ratioAt(e.x)))
      .onUpdate((e) => setScrubPos(ratioAt(e.x)))
      .onEnd((e) => {
        const next = ratioAt(e.x);
        setScrubPos(null);
        haptic('select');
        commitRef.current(next);
      })
      .onFinalize(() => setScrubPos(null));

    const tap = Gesture.Tap()
      .maxDuration(260)
      .runOnJS(true)
      .onEnd((e) => {
        const next = ratioAt(e.x);
        haptic('select');
        commitRef.current(next);
      });

    return Gesture.Race(pan, tap);
    /* eslint-enable react-hooks/refs */
  }, []);

  const thumbSize = scrubPos !== null ? 20 : 14;
  const thumbLeft = Math.min(Math.max(0, trackW - thumbSize), Math.max(0, display * trackW - thumbSize / 2));

  return (
    <View style={{ position: 'relative' }}>
      {preview && (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: 48,
            alignSelf: 'center',
            maxWidth: '88%',
            backgroundColor: theme.surface ?? theme.bg,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: theme.line,
            paddingHorizontal: 14,
            paddingVertical: 8,
            alignItems: 'center',
            gap: 2,
          }}
        >
          <Txt v="label" color={theme.text} numberOfLines={1}>
            {preview.title}
          </Txt>
          <Txt v="mono" color={theme.muted} numberOfLines={1} style={{ fontSize: 11 }}>
            {preview.detail}
          </Txt>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Tap
          testID="reader-prev-chapter"
          disabled={!canPrevChapter}
          accessibilityRole="button"
          accessibilityLabel={tx('Capítulo anterior', 'Previous chapter')}
          accessibilityState={{ disabled: !canPrevChapter }}
          feedback="select"
          onPress={onPrevChapter}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: canPrevChapter ? 1 : 0.3 }}
        >
          <ChevronLeft size={20} color={theme.text} />
        </Tap>

        <GestureDetector gesture={gesture}>
          <View
            testID="reader-scrubber"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={tx('Progreso de lectura', 'Reading progress')}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(display * 100) }}
            onLayout={onLayout}
            style={{ flex: 1, minHeight: 40, justifyContent: 'center' }}
          >
            <View style={{ height: scrubPos !== null ? 6 : 4, borderRadius: 3, backgroundColor: theme.line, justifyContent: 'center' }}>
              <View style={{ height: '100%', width: `${display * 100}%`, borderRadius: 3, backgroundColor: theme.accent }} />
              {ticks.map((stop, idx) => (
                <View
                  key={`${idx}-${stop.toFixed(3)}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: `${stop * 100}%`,
                    width: 2,
                    height: scrubPos !== null ? 8 : 6,
                    marginLeft: -1,
                    borderRadius: 1,
                    backgroundColor: stop <= display ? theme.surface ?? theme.bg : theme.muted,
                    opacity: 0.45,
                  }}
                />
              ))}
            </View>
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: thumbLeft,
                width: thumbSize,
                height: thumbSize,
                borderRadius: thumbSize / 2,
                backgroundColor: theme.accent,
                borderWidth: 2,
                borderColor: theme.surface ?? theme.bg,
              }}
            />
          </View>
        </GestureDetector>

        <Tap
          testID="reader-next-chapter"
          disabled={!canNextChapter}
          accessibilityRole="button"
          accessibilityLabel={tx('Siguiente capítulo', 'Next chapter')}
          accessibilityState={{ disabled: !canNextChapter }}
          feedback="select"
          onPress={onNextChapter}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: canNextChapter ? 1 : 0.3 }}
        >
          <ChevronRight size={20} color={theme.text} />
        </Tap>
      </View>
    </View>
  );
}
