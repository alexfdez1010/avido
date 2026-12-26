import { create } from 'zustand';
import { Platform } from 'react-native';
import { persist } from 'zustand/middleware';

import type { ReadingFontId } from '@/theme/fonts';
import type { AppMode, ReaderThemeId } from '@/theme/palette';

import { jsonStorage } from './storage';
import { isWeekGoals, type WeekGoals } from '@/lib/daily-goals';

export type ReaderPrefs = {
  font: ReadingFontId;
  size: number;
  lineHeight: number;
  margin: number;
  /** Theme of the page while `autoTheme` is off. */
  theme: ReaderThemeId;
  /** Follow the device: one theme while it is in light mode and another in dark mode. */
  autoTheme: boolean;
  lightTheme: ReaderThemeId;
  darkTheme: ReaderThemeId;
  justify: boolean;
  indent: boolean;
  volumeKeys: boolean;
  layout: ReaderLayout;
  tapZones: TapZoneMode;
  turnStyle: PageTurnStyle;
  pinchZoom: boolean;
  edgeDimmer: boolean;
  dimmer: number;
  footer: ReaderFooter;
  /** Two pages side by side when the window has room. Only on a computer. */
  spread: boolean;
  /** Longest line of text. Only on a computer: elsewhere the screen decides. */
  measure: Measure;
};

export type Measure = 'narrow' | 'normal' | 'wide';
export type ReaderLayout = 'scroll' | 'paged';
export type TapZoneMode = 'standard' | 'oneHand' | 'swipeOnly';
export type PageTurnStyle = 'slide' | 'fade' | 'none';
export type LibraryView = 'grid' | 'list';
export type LibrarySort = 'recent' | 'title' | 'author' | 'progress';

export type FooterSlot = 'none' | 'chapterLeft' | 'bookLeft' | 'percent' | 'pages' | 'chapter' | 'clock' | 'session';
export type ReaderFooter = { left: FooterSlot; right: FooterSlot; bar: boolean };

export const DEFAULT_FOOTER: ReaderFooter = { left: 'chapterLeft', right: 'percent', bar: true };

export function footerEmpty(f: ReaderFooter): boolean {
  return f.left === 'none' && f.right === 'none' && !f.bar;
}

export const FONT_SIZE_MIN = 12;
export const FONT_SIZE_MAX = 40;

const EINK_MAKERS = /onyx|boox|bigme|meebook|boyue|likebook|mudita|minimal|daylight|ratta|supernote|moaan|xplore/i;

function detectEink(): boolean {
  if (Platform.OS !== 'android') return false;
  const c = Platform.constants as { Manufacturer?: string; Brand?: string; Model?: string };
  const id = `${c.Manufacturer ?? ''} ${c.Brand ?? ''}`;
  if (EINK_MAKERS.test(id)) return true;
  return /hisense/i.test(id) && /\bA[5-9]/i.test(c.Model ?? '');
}

const EINK = detectEink();

type SettingsState = {
  onboarded: boolean;
  onboardStep: number;
  name: string;
  mode: AppMode;
  eink: boolean;
  dailyGoalMin: number;
  weeklyGoalsEnabled: boolean;
  weeklyGoalMin: WeekGoals | null;
  yearlyGoal: number;
  reminders: boolean;
  reminderHour: number;
  haptics: boolean;
  libraryView: LibraryView;
  librarySort: LibrarySort;
  reader: ReaderPrefs;
  set: (patch: Partial<Omit<SettingsState, 'set' | 'setReader'>>) => void;
  setReader: (patch: Partial<ReaderPrefs>) => void;
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      onboarded: false,
      onboardStep: 0,
      name: '',
      mode: EINK ? 'light' : 'dark',
      eink: EINK,
      dailyGoalMin: 20,
      weeklyGoalsEnabled: false,
      weeklyGoalMin: null,
      yearlyGoal: 24,
      reminders: true,
      reminderHour: 21,
      haptics: true,
      libraryView: 'grid',
      librarySort: 'recent',
      reader: {
        font: 'literata',
        size: 19,
        lineHeight: 1.62,
        margin: 24,
        theme: EINK ? 'eink' : 'night',
        autoTheme: false,
        lightTheme: 'paper',
        darkTheme: 'night',
        justify: false,
        indent: false,
        volumeKeys: false,
        layout: EINK ? 'paged' : 'scroll',
        tapZones: 'standard',
        turnStyle: EINK ? 'none' : 'slide',
        pinchZoom: true,
        edgeDimmer: true,
        dimmer: 0,
        footer: DEFAULT_FOOTER,
        spread: true,
        measure: 'normal',
      },
      set: (patch) => set(patch),
      setReader: (patch) => set((s) => ({ reader: { ...s.reader, ...patch } })),
    }),
    {
      name: 'avido.settings',
      storage: jsonStorage,
      version: 1,
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return { ...current, ...p,
          libraryView: p.libraryView === 'list' ? 'list' : 'grid',
          librarySort: p.librarySort && ['recent', 'title', 'author', 'progress'].includes(p.librarySort) ? p.librarySort : 'recent',
          weeklyGoalsEnabled: p.weeklyGoalsEnabled === true && isWeekGoals(p.weeklyGoalMin),
          weeklyGoalMin: isWeekGoals(p.weeklyGoalMin) ? p.weeklyGoalMin : null,
          reader: {
            ...current.reader,
            ...p.reader,
            tapZones: p.reader?.tapZones && ['standard', 'oneHand', 'swipeOnly'].includes(p.reader.tapZones) ? p.reader.tapZones : current.reader.tapZones,
            turnStyle: p.reader?.turnStyle && ['slide', 'fade', 'none'].includes(p.reader.turnStyle) ? p.reader.turnStyle : current.reader.turnStyle,
            pinchZoom: typeof p.reader?.pinchZoom === 'boolean' ? p.reader.pinchZoom : current.reader.pinchZoom,
            edgeDimmer: typeof p.reader?.edgeDimmer === 'boolean' ? p.reader.edgeDimmer : current.reader.edgeDimmer,
            dimmer: typeof p.reader?.dimmer === 'number' && Number.isFinite(p.reader.dimmer) ? Math.min(0.68, Math.max(0, Math.round(p.reader.dimmer * 100) / 100)) : 0,
            indent: typeof p.reader?.indent === 'boolean' ? p.reader.indent : false,
            spread: typeof p.reader?.spread === 'boolean' ? p.reader.spread : true,
            measure: p.reader?.measure && ['narrow', 'normal', 'wide'].includes(p.reader.measure) ? p.reader.measure : 'normal',
            footer: { ...current.reader.footer, ...p.reader?.footer },
          } };
      },
    }
  )
);
