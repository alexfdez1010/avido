import React from 'react';
import { View } from 'react-native';

import { Bar, Tap, Txt } from '@/components/kit';
import { achievementRatio, type Achievement, type AchievementContext } from '@/game/achievements';
import { usePalette } from '@/hooks/use-palette';

import { progressLabel } from './achievement-sheet';
import { Medal } from './medal';

export function NextRow({ a, ctx, onPress }: { a: Achievement; ctx: AchievementContext; onPress: () => void }) {
  const p = usePalette();
  return (
    <Tap onPress={onPress} scale={0.99} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 }}>
      <Medal a={a} unlocked={false} size={52} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt v="label" numberOfLines={1} style={{ fontSize: 15 }}>
          {a.title}
        </Txt>
        <Txt v="caption" tone="muted" numberOfLines={2} style={{ marginTop: 1 }}>
          {a.desc}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 7 }}>
          <View style={{ flex: 1 }}>
            <Bar value={achievementRatio(a, ctx)} color={p.gold} height={4} />
          </View>
          <Txt v="mono" tone="muted" style={{ fontSize: 11 }}>
            {progressLabel(a, ctx)}
          </Txt>
        </View>
      </View>
    </Tap>
  );
}
