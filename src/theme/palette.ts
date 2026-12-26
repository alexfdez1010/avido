import { tx } from '@/i18n';

export type AppMode = 'dark' | 'light';
export type Palette = {
  mode: AppMode;
  bg: string;
  surface: string;
  raised: string;
  line: string;
  text: string;
  soft: string;
  muted: string;
  faint: string;
  ember: string;
  emberSoft: string;
  gold: string;
  goldSoft: string;
  mint: string;
  mintSoft: string;
  violet: string;
  onEmber: string;
  scrim: string;
  ink: boolean;
  frost: string;
  frostSoft: string;
  heat: [string, string, string];
};

export const palettes: Record<AppMode, Palette> = {
  dark: {
    mode: 'dark',
    bg: '#0F0D0A',
    surface: '#181511',
    raised: '#231F19',
    line: '#2B2620',
    text: '#F3EDE2',
    soft: '#CFC7B9',
    muted: '#A69C8D',
    faint: '#57514A',
    ember: '#3DD68C',
    emberSoft: 'rgba(61,214,140,0.13)',
    gold: '#F2B544',
    goldSoft: 'rgba(242,181,68,0.14)',
    mint: '#3DD68C',
    mintSoft: 'rgba(61,214,140,0.13)',
    violet: '#A99BFF',
    onEmber: '#06140C',
    scrim: 'rgba(8,7,5,0.72)',
    ink: false,
    frost: '#8FD3FF',
    frostSoft: 'rgba(143,211,255,0.14)',
    heat: ['rgba(61,214,140,0.25)', 'rgba(61,214,140,0.48)', 'rgba(61,214,140,0.72)'],
  },
  light: {
    mode: 'light',
    bg: '#F3EDE2',
    surface: '#FBF7EF',
    raised: '#EAE3D6',
    line: '#DDD3C1',
    text: '#1B1916',
    soft: '#4A443C',
    muted: '#706759',
    faint: '#B5AC9C',
    ember: '#147243',
    emberSoft: 'rgba(20,114,67,0.11)',
    gold: '#8C5B00',
    goldSoft: 'rgba(140,91,0,0.12)',
    mint: '#147243',
    mintSoft: 'rgba(20,114,67,0.11)',
    violet: '#6A58E0',
    onEmber: '#F4FFF8',
    scrim: 'rgba(27,25,22,0.45)',
    ink: false,
    frost: '#2E86C1',
    frostSoft: 'rgba(46,134,193,0.12)',
    heat: ['rgba(20,114,67,0.24)', 'rgba(20,114,67,0.48)', 'rgba(20,114,67,0.72)'],
  },
};

export const einkPalette: Palette = {
  mode: 'light',
  bg: '#FFFFFF',
  surface: '#EDEDED',
  raised: '#D4D4D4',
  line: '#B0B0B0',
  text: '#000000',
  soft: '#1E1E1E',
  muted: '#3C3C3C',
  faint: '#707070',
  ember: '#000000',
  emberSoft: '#D4D4D4',
  gold: '#000000',
  goldSoft: '#D4D4D4',
  mint: '#000000',
  mintSoft: '#D4D4D4',
  violet: '#000000',
  onEmber: '#FFFFFF',
  scrim: 'rgba(255,255,255,0.8)',
  ink: true,
  frost: '#000000',
  frostSoft: '#D4D4D4',
  heat: ['#C8C8C8', '#8C8C8C', '#4A4A4A'],
};

export type ReaderThemeId = 'paper' | 'sepia' | 'dusk' | 'night' | 'oled' | 'eink';

export type ReaderTheme = {
  id: ReaderThemeId;
  label: string;
  bg: string;
  surface?: string;
  text: string;
  muted: string;
  line: string;
  accent: string;
  statusBar: 'light' | 'dark';
};

export const readerThemes: Record<ReaderThemeId, ReaderTheme> = {
  paper: { id: 'paper', label: tx('Papel', 'Paper'), bg: '#F7F3EA', surface: '#EFE9DC', text: '#1F1C18', muted: '#6B6357', line: '#E4DCCD', accent: '#147243', statusBar: 'dark' },
  sepia: { id: 'sepia', label: 'Sepia', bg: '#EFE2C8', surface: '#E6D6B7', text: '#3A2E20', muted: '#6E5D45', line: '#DCCBA9', accent: '#4E7A3A', statusBar: 'dark' },
  dusk: { id: 'dusk', label: tx('Ocaso', 'Dusk'), bg: '#2A2521', surface: '#221E1A', text: '#E6DDCF', muted: '#A39787', line: '#3B342E', accent: '#6FD39B', statusBar: 'light' },
  night: { id: 'night', label: tx('Noche', 'Night'), bg: '#14120F', surface: '#1C1915', text: '#CFC6B8', muted: '#948C7C', line: '#26221D', accent: '#3DD68C', statusBar: 'light' },
  eink: { id: 'eink', label: 'E-ink', bg: '#FFFFFF', surface: '#FFFFFF', text: '#000000', muted: '#333333', line: '#BDBDBD', accent: '#000000', statusBar: 'dark' },
  oled: { id: 'oled', label: tx('Tinta', 'Ink'), bg: '#000000', surface: '#11100E', text: '#B9B2A6', muted: '#827B70', line: '#1A1815', accent: '#2FBF78', statusBar: 'light' },
};

type ThemeChoice = { theme: ReaderThemeId; autoTheme: boolean; lightTheme: ReaderThemeId; darkTheme: ReaderThemeId };

/** Theme of the page for the mode the device is in. */
export function readerThemeFor(choice: ThemeChoice, device: string | null | undefined): ReaderTheme {
  if (!choice.autoTheme) return readerThemes[choice.theme];
  return readerThemes[device === 'light' ? choice.lightTheme : choice.darkTheme];
}

/** The pair to start with when the page begins to follow the device: it keeps the theme in use. */
export function themePair({ theme, lightTheme, darkTheme }: ThemeChoice): Pick<ThemeChoice, 'lightTheme' | 'darkTheme'> {
  return readerThemes[theme].statusBar === 'dark' ? { lightTheme: theme, darkTheme } : { lightTheme, darkTheme: theme };
}
