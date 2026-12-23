import { useMemo } from 'react';

import { achievementContext, useGame } from '@/store/game';
import { useLibrary } from '@/store/library';

export function useAchievementContext() {
  const game = useGame();
  const books = useLibrary((s) => s.books);
  return useMemo(() => achievementContext(game, books), [game, books]);
}
