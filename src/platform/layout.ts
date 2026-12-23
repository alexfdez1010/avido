import { Platform, type ViewStyle } from 'react-native';

import { useDesktop } from './desktop';

/** Widest that screens grow in a browser: a tablet held upright fills almost all of it. */
export const APP_MAX_WIDTH = 920;
/** The same on a computer, next to the sidebar. */
export const DESKTOP_MAX_WIDTH = 1240;
export const SIDEBAR_WIDTH = 224;
/** From this width on, screens have room for more columns and larger covers. */
export const WIDE = 700;
/** Lines of text longer than this are tiring to read. */
export const READING_WIDTH = 680;
/** Widths that a computer offers instead. */
export const MEASURES = { narrow: 560, normal: READING_WIDTH, wide: 840 } as const;

const column = (maxWidth: number): ViewStyle | undefined => (Platform.OS === 'web' ? { width: '100%', maxWidth, alignSelf: 'center' } : undefined);

const COLUMN = column(APP_MAX_WIDTH);
const DESKTOP_COLUMN = column(DESKTOP_MAX_WIDTH);
/** For forms, sheets and short messages, which look lost in a wide column. */
export const NARROW_COLUMN = column(640);

/** Keeps a screen in a centred column on wide browser windows. Changes nothing on native. */
export function useColumn(): ViewStyle | undefined {
  return useDesktop() ? DESKTOP_COLUMN : COLUMN;
}
