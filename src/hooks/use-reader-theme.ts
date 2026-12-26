import { useColorScheme } from 'react-native';

import { useSettings } from '@/store/settings';
import { readerThemeFor, type ReaderTheme } from '@/theme/palette';

/** Theme of the page. It changes with the device when the reader asks for it. */
export function useReaderTheme(): ReaderTheme {
  const device = useColorScheme();
  return useSettings((s) => readerThemeFor(s.reader, device));
}
