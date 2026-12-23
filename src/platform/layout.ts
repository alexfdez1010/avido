import { Platform, type ViewStyle } from 'react-native';

/** Widest that screens grow in a browser. */
export const APP_MAX_WIDTH = 720;

/** Keeps a screen in a centred column on wide browser windows. Changes nothing on native. */
export const COLUMN: ViewStyle | undefined =
  Platform.OS === 'web' ? { width: '100%', maxWidth: APP_MAX_WIDTH, alignSelf: 'center' } : undefined;
