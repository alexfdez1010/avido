import { FlashList } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bar, GUTTER, Tap, Txt } from '@/components/kit';
import { AchievementSheet, achievementTitle } from '@/components/trophies/achievement-sheet';
import { Medal } from '@/components/trophies/medal';
import { ACHIEVEMENTS, achievementRatio, achievementsIn, COLLECTIONS, type Achievement, type AchievementContext } from '@/game/achievements';
import { useAchievementContext } from '@/hooks/use-achievements';
import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';
import { useDesktop } from '@/platform/desktop';
import { useColumn } from '@/platform/layout';
import { useGame } from '@/store/game';
import { fonts } from '@/theme/fonts';

type Filter = 'all' | 'unlocked' | 'upcoming';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: tx('Todos', 'All') },
  { id: 'unlocked', label: tx('Logrados', 'Unlocked') },
  { id: 'upcoming', label: tx('Próximos', 'Upcoming') },
];

function Badge({ a, unlocked, ctx, onPress }: { a: Achievement; unlocked: boolean; ctx: AchievementContext; onPress: () => void }) {
  const p = usePalette();
  const ratio = unlocked || a.hint ? 0 : achievementRatio(a, ctx);
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${achievementTitle(a, unlocked)}, ${unlocked ? tx('logrado', 'unlocked') : tx('por lograr', 'locked')}`}
      style={{ flex: 1, alignItems: 'center', paddingHorizontal: 5, paddingBottom: 22 }}
    >
      <Medal a={a} unlocked={unlocked} size={80} />
      <Txt v="label" center numberOfLines={3} tone={unlocked ? 'text' : 'muted'} style={{ marginTop: 9, fontSize: 13, lineHeight: 17 }}>
        {achievementTitle(a, unlocked)}
      </Txt>
      {ratio > 0 && (
        <View style={{ width: 56, marginTop: 7 }}>
          <Bar value={ratio} color={p.gold} height={3} />
        </View>
      )}
    </Tap>
  );
}

export default function AchievementCollection() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const desktop = useDesktop();
  const column = useColumn();
  const { collection } = useLocalSearchParams<{ collection: string }>();
  const unlocked = useGame((s) => s.unlocked);
  const ctx = useAchievementContext();
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Achievement | null>(null);
  const close = useCallback(() => setSelected(null), []);

  const info = COLLECTIONS.find((c) => c.id === collection);
  const all = useMemo(() => (info ? achievementsIn(info.id) : ACHIEVEMENTS), [info]);
  const done = all.filter((a) => unlocked[a.id]).length;
  const list = useMemo(() => {
    // A collection keeps its own order, from first steps to long-term goals.
    if (filter === 'all') return all;
    if (filter === 'unlocked') return all.filter((a) => unlocked[a.id]).sort((a, b) => unlocked[b.id] - unlocked[a.id]);
    return all.filter((a) => !unlocked[a.id]).sort((a, b) => (a.hint ? 1 : 0) - (b.hint ? 1 : 0) || achievementRatio(b, ctx) - achievementRatio(a, ctx));
  }, [all, ctx, filter, unlocked]);
  const cols = width >= 1000 ? 8 : width >= 600 ? 5 : 3;

  const header = (
    <View style={{ paddingTop: desktop ? 24 : insets.top + 8, paddingHorizontal: 5 }}>
      <Tap
        testID="achievements-back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/trophies'))}
        accessibilityRole="button"
        accessibilityLabel={tx('Volver', 'Back')}
        style={{ width: 48, height: 48, marginLeft: -12, alignItems: 'center', justifyContent: 'center' }}
      >
        <ChevronLeft size={26} color={p.text} />
      </Tap>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 14, marginTop: 4 }}>
        <Txt v="display" accessibilityRole="header" style={{ flex: 1, fontSize: 34, lineHeight: 39 }}>
          {info?.name ?? tx('Todos los logros', 'All achievements')}
        </Txt>
        <Txt v="mono" tone="muted" style={{ fontSize: 14 }}>
          {done}/{all.length}
        </Txt>
      </View>
      <View style={{ marginTop: 14 }}>
        <Bar value={done / all.length} color={p.gold} height={6} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 20, marginBottom: 26, maxWidth: desktop ? 480 : undefined }}>
        {FILTERS.map((opt) => {
          const on = filter === opt.id;
          return (
            <Tap
              key={opt.id}
              feedback="select"
              scale={0.98}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => setFilter(opt.id)}
              style={{ flex: 1, minHeight: 44, borderRadius: 22, backgroundColor: on ? p.text : p.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
            >
              <Txt v="label" numberOfLines={1} color={on ? p.bg : p.muted} style={{ fontSize: 13, fontFamily: on ? fonts.uiBold : fonts.uiMedium }}>
                {opt.label}
              </Txt>
            </Tap>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <FlashList
        key={cols}
        data={list}
        numColumns={cols}
        keyExtractor={(a) => a.id}
        extraData={unlocked}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <Txt v="body" tone="muted" center style={{ paddingVertical: 28 }}>
            {filter === 'unlocked' ? tx('Aún no has conseguido ninguno', 'None unlocked yet') : tx('Los tienes todos', 'You have them all')}
          </Txt>
        }
        contentContainerStyle={{ ...column, paddingHorizontal: (desktop ? 40 : GUTTER) - 5, paddingBottom: insets.bottom + 24 }}
        showsVerticalScrollIndicator={desktop}
        renderItem={({ item }) => <Badge a={item} unlocked={!!unlocked[item.id]} ctx={ctx} onPress={() => setSelected(item)} />}
      />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: p.bg }} />
      <AchievementSheet achievement={selected} unlockedAt={selected ? unlocked[selected.id] : undefined} ctx={ctx} onClose={close} />
    </View>
  );
}
