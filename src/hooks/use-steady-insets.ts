import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Safe margins for the text of a book, as they are with the system bars hidden.
 *
 * Android shows its bars with the reader menu and the safe margins grow. Text that followed them
 * would be laid out again and the page would change, so the menu covers it instead. The smallest
 * margins seen are the ones without bars. They start over when the width or `mode` change.
 */
export function useSteadyInsets(mode: string): { top: number; bottom: number } {
  const { top, bottom } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const key = `${width}-${mode}`;
  const [seen, setSeen] = useState({ key, top, bottom });
  let steady = seen;
  if (seen.key !== key) steady = { key, top, bottom };
  else if (top < seen.top || bottom < seen.bottom) steady = { key, top: Math.min(top, seen.top), bottom: Math.min(bottom, seen.bottom) };
  if (steady !== seen) setSeen(steady);
  return steady;
}
