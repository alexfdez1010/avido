import type { Book } from '@/lib/types';

import type { DayLog } from './types';

/** Everything an achievement can look at. Derived from saved history, so past reading counts too. */
export type AchievementContext = {
  totalSec: number;
  totalPages: number;
  finished: number;
  bestStreak: number;
  longestSession: number;
  librarySize: number;
  goalsMet: number;
  questsDone: number;
  level: number;
  booksOpened: number;
  nightOwl: boolean;
  earlyBird: boolean;
  weekend: boolean;
  speedReader: boolean;
  /** Achievements already unlocked. */
  unlocked: number;

  activeDays: number;
  maxDaySec: number;
  maxDayPages: number;
  chapters: number;
  perfectDays: number;
  steadyMonths: number;
  freezesUsed: number;
  longestBreak: number;
  tenureDays: number;
  dawnDays: number;
  lunchDays: number;
  lateDays: number;
  hoursSeen: number;
  maxHoursInDay: number;
  weekends: number;
  mondays: number;
  crossedMidnight: boolean;
  /** Local "MM-DD" dates with reading. */
  dates: ReadonlySet<string>;
  unluckyDay: boolean;
  seasons: number;
  newYearsEve: boolean;
  page42: boolean;

  thickest: number;
  shortBook: boolean;
  slowest: number;
  fastBooks: number;
  bestDayFinishes: number;
  bestMonthFinishes: number;
  bestYearFinishes: number;
  authors: number;
  sameAuthor: number;
  formats: number;
  initials: number;
  longTitle: boolean;
  shortTitle: boolean;
  nightFinish: boolean;
  relay: boolean;

  bookmarks: number;
  openBooks: number;
  longestBookSec: number;
};

export type HistoryInput = {
  totalSec: number;
  totalPages: number;
  longestSession: number;
  goalsMet: number;
  questsDone: number;
  days: Record<string, DayLog>;
  finished: { id: string; title: string; at: number; days: number }[];
  flags: { nightOwl?: boolean; earlyBird?: boolean; weekend?: boolean; speedReader?: boolean };
  unlocked: Record<string, number>;
};

type BookInput = Pick<
  Book,
  'id' | 'title' | 'author' | 'format' | 'missing' | 'firstOpenedAt' | 'finishedAt' | 'progress' | 'totalChars' | 'pdfPages' | 'readSeconds' | 'bookmarks'
>;

const DAY_MS = 86400000;
/** A day counts as read from one minute on. */
const READ_SEC = 60;
/** Goal days that make a month steady. */
const STEADY_MONTH_DAYS = 20;

const max = (values: Iterable<number>) => {
  let m = 0;
  for (const v of values) if (v > m) m = v;
  return m;
};
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
const pad = (n: number) => String(n).padStart(2, '0');
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Day number that ignores time zones and daylight saving, for calendar arithmetic. */
const dayNumber = (key: string) => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / DAY_MS;

function readDays(days: Record<string, DayLog>) {
  const keys = Object.keys(days).filter((k) => days[k].sec >= READ_SEC).sort();
  const dates = new Set<string>();
  const seasons = new Set<number>();
  const hours = new Set<string>();
  const goalMonths = new Map<string, number>();
  const numbers = new Set<number>();
  let maxDaySec = 0, maxDayPages = 0, dawnDays = 0, lunchDays = 0, lateDays = 0, maxHoursInDay = 0;
  let weekends = 0, mondays = 0, longestBreak = 0, previous = 0;
  let crossedMidnight = false, unluckyDay = false, newYearsEve = false, page42 = false, lateYesterday = false;

  for (const key of keys) {
    const log = days[key];
    const n = dayNumber(key);
    // 1970-01-01 was a Thursday.
    const weekday = (n + 4) % 7;
    const date = key.slice(5);
    const month = +key.slice(5, 7);
    numbers.add(n);
    dates.add(date);
    seasons.add(Math.floor((month % 12) / 3));
    if (log.sec > maxDaySec) maxDaySec = log.sec;
    if (log.pages > maxDayPages) maxDayPages = log.pages;
    if (Math.floor(log.pages) === 42) page42 = true;
    // Unlucky in Spain on Tuesdays and in English-speaking countries on Fridays.
    if (date.endsWith('13') && (weekday === 2 || weekday === 5)) unluckyDay = true;
    if (date === '01-01' && numbers.has(n - 1)) newYearsEve = true;
    if (weekday === 1) mondays++;
    if (weekday === 0 && numbers.has(n - 1)) weekends++;
    if (previous) longestBreak = Math.max(longestBreak, n - previous - 1);

    const read = Object.entries(log.hours ?? {}).filter(([, sec]) => sec >= READ_SEC).map(([h]) => h);
    for (const h of read) hours.add(h);
    if (read.length > maxHoursInDay) maxHoursInDay = read.length;
    if (read.some((h) => +h >= 4 && +h < 7)) dawnDays++;
    if (read.some((h) => +h >= 13 && +h < 16)) lunchDays++;
    if (read.some((h) => +h >= 22)) lateDays++;
    if (lateYesterday && previous === n - 1 && read.includes('0')) crossedMidnight = true;
    lateYesterday = read.includes('23');
    previous = n;
  }

  let chapters = 0, perfectDays = 0, freezesUsed = 0;
  for (const [key, log] of Object.entries(days)) {
    chapters += log.chapters;
    if (log.quests.length >= 3) perfectDays++;
    if (log.frozen) freezesUsed++;
    if (log.goalMet) bump(goalMonths, key.slice(0, 7));
  }

  return {
    activeDays: keys.length,
    tenureDays: keys.length ? dayNumber(keys[keys.length - 1]) - dayNumber(keys[0]) : 0,
    steadyMonths: [...goalMonths.values()].filter((n) => n >= STEADY_MONTH_DAYS).length,
    hoursSeen: hours.size,
    seasons: seasons.size,
    maxDaySec, maxDayPages, dawnDays, lunchDays, lateDays, maxHoursInDay, weekends, mondays, longestBreak,
    crossedMidnight, unluckyDay, newYearsEve, page42, dates, chapters, perfectDays, freezesUsed,
  };
}

function finishedBooks(input: HistoryInput, books: Map<string, BookInput>) {
  const byDay = new Map<string, number>();
  const byMonth = new Map<string, number>();
  const byYear = new Map<string, number>();
  const byAuthor = new Map<string, number>();
  const formats = new Set<string>();
  const initials = new Set<string>();
  let thickest = 0, slowest = 0, fastBooks = 0;
  let shortBook = false, longTitle = false, shortTitle = false, nightFinish = false, relay = false;

  for (const f of input.finished) {
    const at = new Date(f.at);
    const year = String(at.getFullYear());
    const month = `${year}-${pad(at.getMonth() + 1)}`;
    const day = `${month}-${pad(at.getDate())}`;
    bump(byDay, day);
    bump(byMonth, month);
    bump(byYear, year);
    if (at.getHours() < 5) nightFinish = true;
    if ((input.days[day]?.newBooks ?? 0) > 0) relay = true;
    if (f.days > slowest) slowest = f.days;
    if (f.days < 7) fastBooks++;

    const title = f.title.trim();
    if (title.length >= 40) longTitle = true;
    if (title.length > 0 && title.length <= 4) shortTitle = true;
    const initial = normalize(title).replace(/^[^a-z0-9]+/, '')[0];
    if (initial && initial >= 'a' && initial <= 'z') initials.add(initial);

    const book = books.get(f.id);
    if (!book) continue;
    formats.add(book.format);
    if (book.author?.trim()) bump(byAuthor, normalize(book.author));
    const pages = Math.round((book.totalChars ?? 0) / 1500) || book.pdfPages || 0;
    if (pages > thickest) thickest = pages;
    if (pages > 0 && pages <= 100) shortBook = true;
  }

  return {
    bestDayFinishes: max(byDay.values()),
    bestMonthFinishes: max(byMonth.values()),
    bestYearFinishes: max(byYear.values()),
    authors: byAuthor.size,
    sameAuthor: max(byAuthor.values()),
    formats: formats.size,
    initials: initials.size,
    thickest, slowest, fastBooks, shortBook, longTitle, shortTitle, nightFinish, relay,
  };
}

export function buildAchievementContext(input: HistoryInput, books: BookInput[], bestStreak: number, level: number): AchievementContext {
  return {
    totalSec: input.totalSec,
    totalPages: input.totalPages,
    finished: input.finished.length,
    bestStreak,
    longestSession: input.longestSession,
    librarySize: books.filter((b) => !b.missing).length,
    goalsMet: input.goalsMet,
    questsDone: input.questsDone,
    level,
    booksOpened: books.filter((b) => b.firstOpenedAt).length,
    nightOwl: !!input.flags.nightOwl,
    earlyBird: !!input.flags.earlyBird,
    weekend: !!input.flags.weekend,
    speedReader: !!input.flags.speedReader,
    unlocked: Object.keys(input.unlocked).length,
    ...readDays(input.days),
    ...finishedBooks(input, new Map(books.map((b) => [b.id, b]))),
    bookmarks: books.reduce((n, b) => n + (b.bookmarks?.length ?? 0), 0),
    openBooks: books.filter((b) => !b.missing && !b.finishedAt && b.firstOpenedAt && b.progress > 0).length,
    longestBookSec: max(books.map((b) => b.readSeconds)),
  };
}
