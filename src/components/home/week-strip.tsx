import React, { useState } from 'react';
import { View } from 'react-native';

import { Flame, Tap, Txt } from '@/components/kit';
import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';
import { addDays, dayKey, formatDurationCompact, weekdayShort } from '@/lib/dates';
import { useGame } from '@/store/game';

export function WeekStrip() {
  const p = usePalette();
  const days = useGame((s) => s.days);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const today = new Date();
  const todayStr = dayKey(today);
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const selectedLog = selectedKey ? days[selectedKey] : undefined;

  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {Array.from({ length: 7 }).map((_, i) => {
          const d = addDays(monday, i);
          const key = dayKey(d);
          const log = days[key];
          const isToday = key === todayStr;
          const future = d > today && !isToday;
          const lit = log?.goalMet;
          const selected = selectedKey === key;
          const mins = Math.floor((log?.sec ?? 0) / 60);
          const stateText = lit
            ? tx('meta cumplida', 'goal reached')
            : log?.frozen
              ? tx('protector usado', 'streak freeze')
              : `${mins} min`;

          return (
            <Tap
              key={key}
              disabled={future}
              feedback="select"
              scale={0.94}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${weekdayShort(d)} ${d.getDate()}, ${stateText}`}
              onPress={() => setSelectedKey((cur) => (cur === key ? null : key))}
              style={{ alignItems: 'center', gap: 6, flex: 1, paddingVertical: 2 }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: lit ? p.goldSoft : log?.frozen ? p.frostSoft : 'transparent',
                  borderWidth: selected || isToday ? 1.5 : lit || log?.frozen ? 0 : 1,
                  borderColor: selected ? p.text : isToday ? p.ember : future ? 'transparent' : p.line,
                  borderStyle: future ? 'dashed' : 'solid',
                }}
              >
                {lit ? (
                  <Flame size={19} />
                ) : log?.frozen ? (
                  <Txt style={{ color: p.frost, fontSize: 15 }}>❄</Txt>
                ) : (
                  <Txt v="mono" tone={future ? 'faint' : isToday ? 'text' : 'muted'}>
                    {d.getDate()}
                  </Txt>
                )}
              </View>
              <Txt v="eyebrow" style={{ fontSize: 9, letterSpacing: 1 }} tone={selected ? 'text' : isToday ? 'ember' : 'muted'}>
                {weekdayShort(d)}
              </Txt>
            </Tap>
          );
        })}
      </View>
      {selectedKey && (
        <View style={{ marginTop: 10, alignItems: 'center' }}>
          <Txt v="mono" tone="muted" style={{ fontSize: 11 }}>
            {selectedLog?.sec
              ? `${selectedKey.slice(8)}/${selectedKey.slice(5, 7)}  ${formatDurationCompact(selectedLog.sec)}${selectedLog.goalMet ? `  ${tx('meta cumplida', 'goal reached')}` : ''}`
              : `${selectedKey.slice(8)}/${selectedKey.slice(5, 7)}  ${tx('sin lectura registrada', 'no reading logged')}`}
          </Txt>
        </View>
      )}
    </View>
  );
}
