import { Platform, type ViewStyle } from 'react-native';

/** Widest that screens grow in a browser: a tablet held upright fills almost all of it. */
export const APP_MAX_WIDTH = 920;
/** From this width on, screens have room for more columns and larger covers. */
export const WIDE = 700;
/** Lines of text longer than this are tiring to read. */
export const READING_WIDTH = 680;

const column = (maxWidth: number): ViewStyle | undefined => (Platform.OS === 'web' ? { width: '100%', maxWidth, alignSelf: 'center' } : undefined);

/** Keeps a screen in a centred column on wide browser windows. Changes nothing on native. */
export const COLUMN = column(APP_MAX_WIDTH);
/** The same for forms, sheets and short messages, which look lost in a wide column. */
export const NARROW_COLUMN = column(640);
