import type { ServerBook } from '../books';
import type { Book, DayLog, Game, GameState, Range, RangeStats } from '../game';
import { bookKey, type SyncDocument, ToolError } from '../library';

const NO_DAY: DayLog = { sec: 0, pages: 0, xp: 0, sessions: 0, longest: 0, newBooks: 0, chapters: 0, quests: [] };

const minutes = (seconds: number) => Math.round(seconds / 60);
const hours = (seconds: number) => Math.round(seconds / 360) / 10;
const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits;
const percent = (ratio: number) => Math.round(Math.min(1, Math.max(0, ratio)) * 100);

/**
 * Turns moments into the reader's local time. The app writes its days in local time and its rules
 * read dates in the zone of the process, UTC here, so they receive dates moved to look local.
 */
export class Clock {
  private readonly format: Intl.DateTimeFormat;

  constructor(timeZone: string) {
    const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' };
    try {
      this.format = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
    } catch {
      throw new ToolError(`There is no time zone called ${timeZone.slice(0, 60)}. Use a name such as Europe/Madrid.`);
    }
  }

  local(at: number = Date.now()): Date {
    const parts = Object.fromEntries(this.format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
    return new Date(Date.UTC(parts.year ?? 1970, (parts.month ?? 1) - 1, parts.day, parts.hour, parts.minute, parts.second));
  }

  text(at: number | undefined): string | undefined {
    return at ? this.local(at).toISOString().slice(0, 16) : undefined;
  }
}

export type View = { game: Game; clock: Clock; doc: SyncDocument };

export const statusOf = (book: Book) => (book.finishedAt ? 'finished' : book.lastOpenedAt ? 'reading' : 'new');

const pagesOf = (game: Game, book: Book) => Math.round((book.totalChars ?? 0) / game.CHARS_PER_PAGE) || book.pdfPages || undefined;

export function bookView({ game, clock, doc }: View, book: Book, files?: Map<string, ServerBook>) {
  const speed = game.personalCharsPerMin(doc.progress.game.days, clock.local());
  const left = book.totalChars && !book.finishedAt ? Math.round((book.totalChars * (1 - book.progress)) / speed) : undefined;
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    format: book.format,
    status: statusOf(book),
    progress_percent: percent(book.progress),
    pages: pagesOf(game, book),
    minutes_read: minutes(book.readSeconds),
    estimated_minutes_left: left,
    added_at: clock.text(book.addedAt),
    started_at: clock.text(book.firstOpenedAt),
    last_read_at: clock.text(book.lastOpenedAt),
    finished_at: clock.text(book.finishedAt),
    bookmarks: book.bookmarks?.length ?? 0,
    file_on_server: files ? files.has(bookKey(book)) : undefined,
  };
}

export function bookDetail(view: View, book: Book, files: Map<string, ServerBook>) {
  return {
    ...bookView(view, book, files),
    file_name: book.fileName,
    size_mb: round(book.size / 1024 / 1024, 2),
    pages_read: book.readPages === undefined ? undefined : Math.round(book.readPages),
    bookmarks: [...(book.bookmarks ?? [])].sort((a, b) => a.progress - b.progress).map((bookmark) => ({
      excerpt: bookmark.excerpt,
      position_percent: percent(bookmark.progress),
      pdf_page: bookmark.pdfPage,
      created_at: view.clock.text(bookmark.createdAt),
    })),
  };
}

const goalsOf = ({ dailyGoalMin, weeklyGoalsEnabled, weeklyGoalMin, yearlyGoal }: SyncDocument['progress']['profile']) => ({
  daily_minutes: dailyGoalMin,
  // Stored from Sunday, as JavaScript counts. Weeks are shown from Monday, as in the app.
  weekday_minutes: weeklyGoalsEnabled && weeklyGoalMin ? [...weeklyGoalMin.slice(1), weeklyGoalMin[0]] : undefined,
  yearly_books: yearlyGoal,
});
export { goalsOf };

/** The same context the app builds, with the moments of the finished books in local time. */
function achievementContext({ game, clock, doc }: View) {
  const { game: state, books } = doc.progress;
  const local: GameState = { ...state, finished: state.finished.map((entry) => ({ ...entry, at: clock.local(entry.at).getTime() })) };
  return game.buildAchievementContext(local, books, Math.max(state.bestStreak, game.computeStreak(state.days, clock.local())), game.levelFromXp(state.xp));
}

function finishedIn({ clock, doc }: View, year: number) {
  return doc.progress.game.finished.filter((entry) => clock.local(entry.at).getUTCFullYear() === year);
}

export function overview(view: View) {
  const { game, clock, doc } = view;
  const { books, game: state, profile } = doc.progress;
  const now = clock.local();
  const day = game.dayKey(now);
  const today = state.days[day] ?? NO_DAY;
  const goal = game.dailyGoalForDate(profile, now);
  const level = game.levelProgress(state.xp);
  const year = now.getUTCFullYear();
  const yearDays = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  const dayOfYear = Math.floor((now.getTime() - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
  const finished = finishedIn(view, year).length;
  const count = (status: string) => books.filter((book) => statusOf(book) === status).length;
  const context = achievementContext(view);
  return {
    reader: profile.name || undefined,
    today: {
      date: day,
      minutes: minutes(today.sec),
      goal_minutes: goal,
      goal_met: !!today.goalMet,
      pages: Math.floor(today.pages),
      sessions: today.sessions,
      xp: Math.round(today.xp),
      quests: game.questsForDay(day, goal).map((quest) => ({
        title: quest.title,
        progress: Math.min(quest.target, quest.progress(today)),
        target: quest.target,
        done: today.quests.includes(quest.id),
        xp: quest.xp,
      })),
    },
    streak: { current_days: game.computeStreak(state.days, now), best_days: state.bestStreak, freezes_left: state.freezes },
    level: { level: level.level, title: game.levelTitle(level.level), xp: Math.round(state.xp), xp_to_next_level: Math.ceil(level.toNext) },
    year: { year, books_finished: finished, goal_books: profile.yearlyGoal, expected_by_now: round((profile.yearlyGoal * dayOfYear) / yearDays) },
    totals: {
      hours_read: hours(state.totalSec),
      pages_read: Math.round(state.totalPages),
      books_finished: state.finished.length,
      daily_goals_met: state.goalsMet,
      quests_done: state.questsDone,
      longest_session_minutes: minutes(state.longestSession),
      achievements_unlocked: Object.keys(state.unlocked).length,
      achievements_total: game.ACHIEVEMENTS.length,
    },
    library: { books: books.length, reading: count('reading'), unread: count('new'), finished: count('finished') },
    reading_now: books.filter((book) => statusOf(book) === 'reading').sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)).slice(0, 5).map((book) => bookView(view, book)),
    next_achievements: game.nextAchievements(context, state.unlocked, 3).map((achievement) => ({
      title: achievement.title, description: achievement.desc, progress_percent: percent(game.achievementRatio(achievement, context)),
    })),
    goals: goalsOf(profile),
    last_synced_at: clock.text(doc.updatedAt),
  };
}

export function finishedBooks(view: View, year: number | undefined) {
  const { clock, doc, game } = view;
  const books = new Map(doc.progress.books.map((book) => [book.id, book]));
  const all = [...doc.progress.game.finished].sort((a, b) => b.at - a.at);
  const perYear: Record<string, number> = {};
  for (const entry of all) {
    const key = String(clock.local(entry.at).getUTCFullYear());
    perYear[key] = (perYear[key] ?? 0) + 1;
  }
  const shown = year === undefined ? all : finishedIn(view, year).sort((a, b) => b.at - a.at);
  return {
    count: shown.length,
    per_year: perYear,
    yearly_goal: doc.progress.profile.yearlyGoal,
    books: shown.map((entry) => {
      // A finished book stays in the history after its file is deleted.
      const book = books.get(entry.id);
      return {
        id: book?.id,
        title: entry.title,
        author: book?.author,
        finished_at: clock.text(entry.at),
        days_to_finish: entry.days,
        pages: book && pagesOf(game, book),
        minutes_read: book && minutes(book.readSeconds),
        in_library: !!book,
      };
    }),
  };
}

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const summary = (stats: RangeStats) => ({
  days: stats.days,
  days_with_reading: stats.activeDays,
  hours_read: hours(stats.sec),
  pages_read: Math.round(stats.pages),
  sessions: stats.sessions,
  chapters_finished: stats.chapters,
  longest_session_minutes: minutes(stats.longest),
  minutes_per_day: round(stats.minPerDay),
  pages_per_day: round(stats.pagesPerDay),
  pages_per_hour: stats.pagesPerHour === null ? undefined : round(stats.pagesPerHour),
  words_per_minute: stats.wordsPerMin === null ? undefined : Math.round(stats.wordsPerMin),
});

export function readingStats({ game, clock, doc }: View, range: Range) {
  const { days } = doc.progress.game;
  const now = clock.local();
  const stats = game.rangeStats(days, range, now);
  const previous = game.previousStats(days, range, now);
  const peak = game.peakHours(stats.hours);
  return {
    range,
    ...summary(stats),
    previous_period: previous ? summary(previous) : undefined,
    [stats.monthly ? 'months' : 'per_day']: stats.buckets.map(({ key, sec, pages }) => ({ [stats.monthly ? 'month' : 'date']: key, minutes: minutes(sec), pages: Math.round(pages) })),
    minutes_by_weekday: Object.fromEntries(WEEKDAYS.map((name, index) => [name, minutes(stats.weekdays[index] ?? 0)])),
    minutes_by_hour: Object.fromEntries(stats.hours.flatMap((seconds, hour) => (minutes(seconds) ? [[hour, minutes(seconds)]] : []))),
    favourite_hours: peak ? { from: peak.from, to: peak.to, share_percent: percent(peak.share) } : undefined,
  };
}

const MAX_HISTORY_DAYS = 366;

export function readingHistory({ game, clock, doc }: View, from: string | undefined, to: string | undefined) {
  const parse = (key: string) => {
    const date = new Date(`${key}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== key) throw new ToolError(`${key} is not a date.`);
    return date;
  };
  const end = to ? parse(to) : clock.local();
  const start = from ? parse(from) : game.addDays(end, -29);
  const [first, last] = [game.dayKey(start), game.dayKey(end)];
  if (first > last) throw new ToolError('from must not be after to.');
  if ((Date.parse(last) - Date.parse(first)) / 86_400_000 >= MAX_HISTORY_DAYS) throw new ToolError(`Ask for at most ${MAX_HISTORY_DAYS} days at a time.`);
  const found = Object.entries(doc.progress.game.days).filter(([key]) => key >= first && key <= last).sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    from: first,
    to: last,
    note: 'Days without activity are left out.',
    days: found.map(([date, log]) => ({
      date,
      minutes: minutes(log.sec),
      pages: Math.round(log.pages),
      sessions: log.sessions,
      chapters_finished: log.chapters,
      books_started: log.newBooks,
      longest_session_minutes: minutes(log.longest),
      xp: Math.round(log.xp),
      quests_done: log.quests.length,
      goal_met: !!log.goalMet,
      streak_freeze_used: log.frozen || undefined,
    })),
  };
}

export type AchievementFilter = 'all' | 'unlocked' | 'locked' | 'next';

export function achievements(view: View, filter: AchievementFilter, collection: string | undefined) {
  const { game, clock, doc } = view;
  const { unlocked } = doc.progress.game;
  const context = achievementContext(view);
  const list = filter === 'next'
    ? game.nextAchievements(context, unlocked, 10)
    : game.ACHIEVEMENTS.filter(({ id }) => filter === 'all' || (unlocked[id] !== undefined) === (filter === 'unlocked'));
  const shown = list.filter((achievement) => !collection || achievement.collection === collection);
  if (filter === 'unlocked') shown.sort((a, b) => (unlocked[b.id] ?? 0) - (unlocked[a.id] ?? 0));
  const names = new Map(game.COLLECTIONS.map(({ id, name }) => [id, name]));
  return {
    unlocked: Object.keys(unlocked).length,
    total: game.ACHIEVEMENTS.length,
    collections: game.COLLECTIONS.map(({ id, name }) => {
      const members = game.ACHIEVEMENTS.filter((achievement) => achievement.collection === id);
      return { id, name, unlocked: members.filter((member) => unlocked[member.id] !== undefined).length, total: members.length };
    }),
    achievements: shown.map((achievement) => {
      const at = unlocked[achievement.id];
      // The app keeps a secret until it is unlocked, and so does this.
      const secret = !!achievement.hint && at === undefined;
      return {
        title: secret ? undefined : achievement.title,
        description: secret ? undefined : achievement.desc,
        secret_hint: secret ? achievement.hint : undefined,
        collection: names.get(achievement.collection),
        rarity: game.TIER_NAMES[achievement.tier],
        xp: achievement.xp,
        unlocked_at: clock.text(at),
        progress_percent: at === undefined && !secret ? percent(game.achievementRatio(achievement, context)) : undefined,
      };
    }),
  };
}
