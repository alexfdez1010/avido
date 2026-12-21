import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { haptic, Txt } from '@/components/kit';
import { usePalette } from '@/hooks/use-palette';
import { LOCALE, tx } from '@/i18n';
import { dailyGoalForDate } from '@/lib/daily-goals';
import { addDays, dayKey, formatDurationCompact, monthShort } from '@/lib/dates';
import { useGame } from '@/store/game';
import { useSettings } from '@/store/settings';

export function Heatmap({ weeks = 17 }: { weeks?: number }) {
  const p = usePalette();
  const days = useGame((s) => s.days);
  const settings = useSettings();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const today = new Date();
  const todayKey = dayKey(today);
  const lastMonday = addDays(today, -((today.getDay() + 6) % 7));
  const start = addDays(lastMonday, -(weeks - 1) * 7);
  const cols = Array.from({ length: weeks }).map((_, w) => Array.from({ length: 7 }).map((__, d) => addDays(start, w * 7 + d)));
  const shade = (sec: number, date = today) => {
    if (sec <= 0) return p.raised;
    const r = sec / (dailyGoalForDate(settings, date) * 60);
    if (r < 0.34) return p.heat[0];
    if (r < 0.67) return p.heat[1];
    if (r < 1) return p.heat[2];
    return p.ember;
  };
  const selectedLog = selectedKey ? days[selectedKey] : undefined;
  const selectedLabel = selectedKey
    ? (() => {
        const [y, m, d] = selectedKey.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const dateStr = dt.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' });
        if (selectedLog?.sec) {
          return `${dateStr}   ${formatDurationCompact(selectedLog.sec)}${selectedLog.goalMet ? `   ${tx('meta cumplida', 'goal reached')}` : ''}`;
        }
        return `${dateStr}   ${tx('sin lectura', 'no reading')}`;
      })()
    : null;

  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {cols.map((col, i) => (
          <View key={i} style={{ flex: 1, minWidth: 0, gap: 4 }}>
            {col.map((d) => {
              const key = dayKey(d);
              const log = days[key];
              const future = d > today && key !== todayKey;
              const isSelected = selectedKey === key;
              return (
                <Pressable
                  key={key}
                  disabled={future}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={key}
                  onPress={() => {
                    haptic('select');
                    setSelectedKey((cur) => (cur === key ? null : key));
                  }}
                  style={{ width: '100%', aspectRatio: 1 }}
                >
                  <View
                    style={{
                      flex: 1,
                      borderRadius: 4,
                      backgroundColor: future ? 'transparent' : log?.frozen && !log.goalMet ? p.frostSoft : log?.goalMet ? p.ember : shade(log?.sec ?? 0, d),
                      borderWidth: isSelected ? 2 : key === todayKey ? 1.5 : 0,
                      borderColor: isSelected ? (p.ink ? p.text : p.ember) : p.text,
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
        <Txt v="mono" tone="muted" style={{ fontSize: 10 }}>
          {monthShort(start)}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Txt v="mono" tone="muted" style={{ fontSize: 10 }}>
            {tx('menos', 'less')}
          </Txt>
          {[0, 0.2, 0.5, 0.8, 1.2].map((r) => (
            <View key={r} style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: shade(r * dailyGoalForDate(settings) * 60) }} />
          ))}
          <Txt v="mono" tone="muted" style={{ fontSize: 10 }}>
            {tx('meta', 'goal')}
          </Txt>
        </View>
        <Txt v="mono" tone="muted" style={{ fontSize: 10 }}>
          {tx('hoy', 'today')}
        </Txt>
      </View>
      {selectedLabel && (
        <View style={{ marginTop: 8, alignItems: 'center' }}>
          <Txt v="mono" tone="ember" style={{ fontSize: 11 }}>
            {selectedLabel}
          </Txt>
        </View>
      )}
    </View>
  );
}
