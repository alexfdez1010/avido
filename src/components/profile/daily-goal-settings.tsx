import { CalendarDays, ChevronDown, ChevronUp, Timer } from 'lucide-react-native';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Stepper, Tap, Txt } from '@/components/kit';
import { Switch } from '@/components/ui/switch';
import { usePalette } from '@/hooks/use-palette';
import { tx } from '@/i18n';
import { dailyGoalForDate, uniformWeekGoal, type WeekGoals } from '@/lib/daily-goals';
import { scheduleReminders } from '@/lib/notifications';
import { useSettings } from '@/store/settings';

export function DailyGoalSettings() {
  const p = usePalette();
  const s = useSettings();
  const [expanded, setExpanded] = useState(false);
  const today = new Date().getDay();
  const names = [tx('Domingo', 'Sunday'), tx('Lunes', 'Monday'), tx('Martes', 'Tuesday'), tx('Miércoles', 'Wednesday'), tx('Jueves', 'Thursday'), tx('Viernes', 'Friday'), tx('Sábado', 'Saturday')];
  const update = (patch: Parameters<typeof s.set>[0]) => {
    s.set(patch);
    setTimeout(scheduleReminders, 0);
  };

  return (
    <View style={{ paddingTop: 12, paddingBottom: 16, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 }}>
          <Timer size={20} color={p.ember} />
          <Txt v="label">{s.weeklyGoalsEnabled ? tx('Meta de hoy', "Today's goal") : tx('Meta diaria', 'Daily goal')}</Txt>
        </View>
        {s.weeklyGoalsEnabled ? (
          <Txt v="mono" tone="ember" testID="daily-goal-today">{dailyGoalForDate(s)} min</Txt>
        ) : (
          <Stepper
            id="daily-goal"
            value={s.dailyGoalMin}
            min={5}
            max={180}
            step={5}
            display={`${s.dailyGoalMin} min`}
            label={tx('minutos de meta diaria', 'minutes for daily goal')}
            onChange={(dailyGoalMin) => update({ dailyGoalMin })}
          />
        )}
      </View>
      <Tap testID="weekly-goals-expand" accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
        <CalendarDays size={18} color={p.soft} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="caption" tone="soft">{tx('Objetivos por día', 'Goals by weekday')}</Txt>
          <Txt v="caption" tone="muted">{s.weeklyGoalsEnabled ? tx('Plan semanal activo', 'Weekly plan active') : tx('Opción avanzada', 'Advanced option')}</Txt>
        </View>
        {expanded ? <ChevronUp size={18} color={p.soft} /> : <ChevronDown size={18} color={p.soft} />}
      </Tap>
      {expanded && (
        <View testID="weekly-goals-editor" style={{ gap: 12, paddingTop: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Txt v="label" style={{ flex: 1 }}>{tx('Una meta para cada día', 'A goal for each day')}</Txt>
            <Switch testID="weekly-goals-toggle" accessibilityLabel={tx('Una meta para cada día', 'A goal for each day')} value={s.weeklyGoalsEnabled} onValueChange={(weeklyGoalsEnabled) => update({ weeklyGoalsEnabled, weeklyGoalMin: s.weeklyGoalMin ?? uniformWeekGoal(s.dailyGoalMin) })} trackColor={{ false: p.line, true: p.ember }} thumbColor="#fff" />
          </View>
          {s.weeklyGoalsEnabled && (
            <View style={{ gap: 4 }}>
              {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                const value = (s.weeklyGoalMin ?? uniformWeekGoal(s.dailyGoalMin))[day];
                return (
                  <View key={day} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4, minHeight: 60, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 14, backgroundColor: day === today ? p.emberSoft : 'transparent' }}>
                    <View style={{ flexShrink: 1, gap: 2 }}>
                      <Txt v="label" tone={day === today ? 'ember' : 'text'}>{names[day]}</Txt>
                      {day === today && <Txt v="caption" tone="soft">{tx('Hoy', 'Today')}</Txt>}
                    </View>
                    <Stepper
                      id={`weekday-goal-${day}`}
                      value={value}
                      min={5}
                      max={180}
                      step={5}
                      display={`${value} min`}
                      label={tx(`minutos de ${names[day]}`, `minutes for ${names[day]}`)}
                      onChange={(v) => {
                        const weeklyGoalMin = [...(s.weeklyGoalMin ?? uniformWeekGoal(s.dailyGoalMin))] as WeekGoals;
                        weeklyGoalMin[day] = v;
                        update({ weeklyGoalMin });
                      }}
                    />
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
    </View>
  );
}
