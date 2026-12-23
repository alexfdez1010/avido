import { router } from 'expo-router';

/** Leaves the current screen. The web version also works after a reload, with nothing to go back to. */
export function goBack() {
  router.back();
}
