// @ts-expect-error -- react-native-web has no types
import useWindowDimensions from 'react-native-web/dist/exports/useWindowDimensions';
import type { ScaledSize } from 'react-native';

import { useDesktop } from './desktop';
import { APP_MAX_WIDTH, DESKTOP_MAX_WIDTH, SIDEBAR_WIDTH } from './layout';

/** On wide screens the app is a centred column, and this is the width that screens may count on. */
export default function useAppDimensions() {
  const window: ScaledSize = useWindowDimensions();
  const desktop = useDesktop();
  return { ...window, width: desktop ? Math.min(window.width - SIDEBAR_WIDTH, DESKTOP_MAX_WIDTH) : Math.min(window.width, APP_MAX_WIDTH) };
}
