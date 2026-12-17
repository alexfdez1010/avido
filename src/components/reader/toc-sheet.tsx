import React, { useEffect, useRef } from 'react';
import { FlatList, View } from 'react-native';

import { Sheet, Tap, Txt } from '@/components/kit';
import type { Chapter } from '@/lib/types';
import type { ReaderTheme } from '@/theme/palette';
import { plural, tx } from '@/i18n';

export function TocSheet({ open, onClose, chapters, current, theme, onPick }: { open: boolean; onClose: () => void; chapters: Chapter[]; current: number; theme: ReaderTheme; onPick: (i: number) => void }) {
  const listRef = useRef<FlatList<Chapter>>(null);

  useEffect(() => {
    if (!open || !chapters.length) return;
    const target = Math.max(0, Math.min(chapters.length - 1, current - 2));
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index: target, animated: false });
    }, 60);
    return () => clearTimeout(timer);
  }, [open, current, chapters.length]);

  return (
    <Sheet open={open} onClose={onClose} bg={theme.bg} fg={theme.muted} scroll={false} maxHeight="80%">
      <Txt v="eyebrow" color={theme.muted} style={{ marginTop: 8, marginBottom: 10 }}>
        {tx('Índice', 'Contents')}  {chapters.length} {plural(chapters.length, ['capítulo', 'capítulos'], ['chapter', 'chapters'])}
      </Txt>
      <FlatList
        ref={listRef}
        data={chapters}
        keyExtractor={(_, i) => String(i)}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 16 }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          listRef.current?.scrollToOffset({ offset: Math.max(0, index * (averageItemLength || 52)), animated: false });
        }}
        renderItem={({ item: c, index: i }) => {
          const on = i === current;
          return (
            <Tap
              feedback="select"
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onPick(i)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 12,
                paddingHorizontal: 10,
                borderRadius: 12,
                backgroundColor: on ? theme.line : 'transparent',
                gap: 12,
              }}
            >
              <Txt v="mono" color={on ? theme.accent : theme.muted} numberOfLines={1} style={{ minWidth: 34 }}>
                {String(i + 1).padStart(2, '0')}
              </Txt>
              <View style={{ flex: 1 }}>
                <Txt v="label" color={on ? theme.accent : theme.text} numberOfLines={2} style={{ fontSize: 15 }}>
                  {c.title}
                </Txt>
              </View>
              <Txt v="caption" color={theme.muted}>
                {Math.max(1, Math.round(c.chars / 1500))} {tx('pág', 'pp')}
              </Txt>
            </Tap>
          );
        }}
      />
    </Sheet>
  );
}
