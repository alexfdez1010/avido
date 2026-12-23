import React from 'react';
import { View } from 'react-native';

import { Bar, Sheet, Txt } from '@/components/kit';
import { achievementRatio, TIER_NAMES, type Achievement, type AchievementContext } from '@/game/achievements';
import { usePalette } from '@/hooks/use-palette';
import { fmtNum, LOCALE, tx } from '@/i18n';

import { Medal, tierColor } from './medal';

/** Progress in the unit the achievement is described in, such as "32 / 50 h". */
export function progressLabel(a: Achievement, ctx: AchievementContext): string {
  const divisor = a.unit === 'hours' ? 3600 : a.unit === 'minutes' ? 60 : 1;
  const suffix = a.unit === 'hours' ? ' h' : a.unit === 'minutes' ? ' min' : '';
  const value = Math.floor(Math.min(a.metric(ctx), a.target) / divisor);
  return `${fmtNum(value)} / ${fmtNum(a.target / divisor)}${suffix}`;
}

export function achievementTitle(a: Achievement, unlocked: boolean): string {
  return a.hint && !unlocked ? tx('Secreto', 'Secret') : a.title;
}

export function AchievementSheet({ achievement: a, unlockedAt, ctx, onClose }: { achievement: Achievement | null; unlockedAt?: number; ctx: AchievementContext; onClose: () => void }) {
  const p = usePalette();
  const unlocked = !!unlockedAt;
  const hidden = !!a?.hint && !unlocked;
  return (
    <Sheet open={!!a} onClose={onClose}>
      {a ? (
        <View style={{ width: '100%', alignItems: 'center', paddingTop: 18, paddingBottom: 14 }}>
          <Medal a={a} unlocked={unlocked} size={128} />
          <Txt v="title" center style={{ marginTop: 18, fontSize: 28, lineHeight: 34 }}>
            {achievementTitle(a, unlocked)}
          </Txt>
          <Txt v="body" tone="soft" center italic={hidden} style={{ marginTop: 6, maxWidth: 300 }}>
            {hidden ? a.hint : a.desc}
          </Txt>
          {!unlocked && !hidden && (
            <View style={{ alignSelf: 'stretch', marginTop: 22, gap: 8 }}>
              <Bar value={achievementRatio(a, ctx)} color={p.gold} height={6} />
              <Txt v="mono" tone="muted" center>
                {progressLabel(a, ctx)}
              </Txt>
            </View>
          )}
          <View style={{ alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 24 }}>
            <Txt v="label" color={tierColor(p, a.tier)}>
              {TIER_NAMES[a.tier]}
            </Txt>
            {unlocked && (
              <Txt v="label" tone="muted">
                {new Date(unlockedAt).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })}
              </Txt>
            )}
            <Txt v="mono" color={p.gold}>
              +{fmtNum(a.xp)} XP
            </Txt>
          </View>
        </View>
      ) : (
        <View />
      )}
    </Sheet>
  );
}
