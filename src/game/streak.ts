import { addDays, dayKey } from '@/lib/dates';

import type { DayLog } from './types';

export function computeStreak(days: Record<string, DayLog>, today = new Date()): number {
  let d = today;
  const t = days[dayKey(d)];
  if (!(t?.goalMet || t?.frozen)) d = addDays(d, -1);
  let n = 0;
  for (;;) {
    const log = days[dayKey(d)];
    if (!(log?.goalMet || log?.frozen)) break;
    n++;
    d = addDays(d, -1);
  }
  return n;
}
