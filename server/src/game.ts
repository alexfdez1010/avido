import { createGame } from './generated/game.js';

export type DayLog = {
  sec: number; pages: number; xp: number; sessions: number; longest: number; newBooks: number; chapters: number;
  early?: boolean; late?: boolean; goalMet?: boolean; frozen?: boolean; quests: string[]; hours?: Record<string, number>;
};
export type Bookmark = { id: string; chapter: number; block: number; pdfPage?: number; progress: number; excerpt: string; createdAt: number };
export type Book = {
  id: string; fileName: string; size: number; format: 'epub' | 'pdf' | 'txt' | 'md'; title: string; author?: string; addedAt: number;
  firstOpenedAt?: number; lastOpenedAt?: number; finishedAt?: number; progress: number; maxProgress: number; readSeconds: number;
  readPages?: number; pdfPage?: number; pdfPages?: number; totalChars?: number; bookmarks?: Bookmark[];
};
export type GameState = {
  xp: number; freezes: number; bestStreak: number; goalsMet: number; questsDone: number; totalSec: number; totalPages: number; longestSession: number;
  days: Record<string, DayLog>; unlocked: Record<string, number>; finished: { id: string; title: string; at: number; days: number }[];
  flags: Record<string, boolean | undefined>;
};
export type Goals = { dailyGoalMin: number; weeklyGoalsEnabled?: boolean; weeklyGoalMin?: number[] | null };
export type Profile = Goals & { name: string; yearlyGoal: number };

export type Achievement = {
  id: string; collection: string; tier: 1 | 2 | 3 | 4; title: string; desc: string; hint?: string; xp: number; target: number;
  unit?: 'hours' | 'minutes'; metric: (context: Context) => number;
};
type Context = { readonly brand: unique symbol };
export type Range = 'week' | 'month' | 'year' | 'all';
export type RangeStats = {
  days: number; activeDays: number; sec: number; pages: number; sessions: number; longest: number; chapters: number; pagesPerDay: number; minPerDay: number;
  pagesPerHour: number | null; wordsPerMin: number | null; monthly: boolean; hours: number[]; weekdays: number[];
  buckets: { key: string; sec: number; pages: number }[];
};

/** The rules of the app, as bundled by scripts/build-game.mjs. Dates are read in the time zone of the process, which here is UTC. */
export type Game = {
  ACHIEVEMENTS: Achievement[];
  COLLECTIONS: { id: string; name: string }[];
  TIER_NAMES: Record<number, string>;
  CHARS_PER_PAGE: number;
  achievementRatio(achievement: Achievement, context: Context): number;
  nextAchievements(context: Context, unlocked: Record<string, number>, count: number): Achievement[];
  buildAchievementContext(game: GameState, books: Book[], bestStreak: number, level: number): Context;
  levelFromXp(xp: number): number;
  levelProgress(xp: number): { level: number; toNext: number; ratio: number };
  levelTitle(level: number): string;
  questsForDay(day: string, goal: number): { id: string; title: string; hint: string; target: number; xp: number; progress(day: DayLog): number }[];
  computeStreak(days: Record<string, DayLog>, today: Date): number;
  dailyGoalForDate(goals: Goals, date: Date): number;
  isWeekGoals(value: unknown): boolean;
  addDays(date: Date, days: number): Date;
  dayKey(date: Date): string;
  peakHours(hours: number[]): { from: number; to: number; share: number } | null;
  personalCharsPerMin(days: Record<string, DayLog>, today: Date): number;
  previousStats(days: Record<string, DayLog>, range: Range, today: Date): RangeStats | null;
  rangeStats(days: Record<string, DayLog>, range: Range, today: Date): RangeStats;
};

const games = new Map<string, Game>();

export function gameIn(language: 'es' | 'en'): Game {
  let game = games.get(language);
  if (!game) games.set(language, (game = createGame(language) as unknown as Game));
  return game;
}
