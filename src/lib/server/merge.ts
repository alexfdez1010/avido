import type { DayLog } from '@/game/types';
import { dayKey } from '@/lib/dates';
import { validateProgressBackup, type BackupBook, type BackupGame, type ProgressBackup } from '@/lib/progress-backup';
import type { Bookmark } from '@/lib/types';

/**
 * Three-way merge of reading progress: `remote + (local - base)`.
 *
 * Everything here is pure. The three sides must share book ids, see `alignIds`. `base` is
 * the local progress the server already accounts for, so without local changes the result
 * is exactly `remote`, and merging twice gives the same as merging once.
 */
export type MergeInput = {
  /** Undefined on the first connection: each day then takes the maximum instead of the sum. */
  base?: ProgressBackup;
  local: ProgressBackup;
  remote: ProgressBackup;
  /** Book key to deletion time. Books added before their deletion are left out. */
  deleted?: Record<string, number>;
  /** The reader restored a backup, so the local side may also lower and remove. */
  replace?: boolean;
  /** XP of an achievement, to count it once when two devices unlock it on their own. */
  rewardOf?: (achievement: string) => number;
};

type Mode = { hasBase: boolean; replace: boolean };

const MAX_BOOKMARKS = 500;
const DAY_COUNTERS = ['sec', 'pages', 'xp', 'sessions', 'newBooks', 'chapters'] as const;
const DAY_FLAGS = ['early', 'late', 'goalMet'] as const;
const FLAGS = ['nightOwl', 'earlyBird', 'weekend', 'speedReader'] as const;
const TOTALS = { totalSec: 'sec', totalPages: 'pages', xp: 'xp' } as const;

export const bookKey = (book: { fileName: string; size: number }) => `${book.fileName}:${book.size}`;

/** Deep equality of JSON values, where a missing key equals `undefined`. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const key of Object.keys(x)) if (!same(x[key], y[key])) return false;
  for (const key of Object.keys(y)) if (y[key] !== undefined && x[key] === undefined) return false;
  return true;
}

export function sameProgress(a: ProgressBackup, b: ProgressBackup): boolean {
  return same(a.books, b.books) && same(a.game, b.game) && same(a.profile, b.profile);
}

/** Hides float noise such as 0.1 + 0.2 without touching meaningful digits. */
const tidy = (n: number) => Math.round(n * 1e6) / 1e6;

function counter(local: number, base: number, remote: number, { replace }: Mode): number {
  const change = replace ? local - base : Math.max(0, local - base);
  return change === 0 ? remote : Math.max(0, tidy(remote + change));
}

function best(local: number, base: number | undefined, remote: number, { replace }: Mode): number {
  if (local === base) return remote;
  if (replace && remote === base) return local;
  return Math.max(local, remote);
}

/** Value that replaces instead of adding up. */
function latest<T>(local: T, base: T, remote: T): T {
  return same(local, base) ? remote : local;
}

function earliest(local: number | undefined, base: number | undefined, remote: number | undefined, mode: Mode): number | undefined {
  if (mode.hasBase && local === base) return remote;
  if (mode.replace && remote === base) return local;
  if (local === undefined || remote === undefined) return local ?? remote;
  return Math.min(local, remote);
}

/** Entries of `remote` plus the new local ones. A removal counts only when `removes`. */
function union<T>(local: Map<string, T>, base: Map<string, T>, remote: Map<string, T>, removes: boolean, join: (l: T, r: T) => T): Map<string, T> {
  const out = new Map<string, T>();
  for (const [key, value] of remote) {
    const mine = local.get(key);
    if (mine === undefined && removes && base.has(key)) continue;
    out.set(key, mine === undefined || base.has(key) ? value : join(mine, value));
  }
  // In base but not in remote: another device removed it.
  for (const [key, value] of local) if (!remote.has(key) && !base.has(key)) out.set(key, value);
  return out;
}

const byId = <T extends { id: string }>(items: readonly T[] = []) => new Map(items.map((item) => [item.id, item]));

function mergeFlag(local: boolean | undefined, base: boolean | undefined, remote: boolean | undefined, { replace }: Mode): boolean | undefined {
  if (local && !base) return true;
  if (replace && !local && base) return undefined;
  return remote;
}

export type Place = Pick<BackupBook, 'progress' | 'location' | 'pdfPage'>;

/** Whether two positions are the same page, whatever the rounding of the percentage. */
export function samePlace(a: Place, b: Place): boolean {
  const placed = (p: Place) => !!p.location || p.pdfPage !== undefined;
  if (!placed(a) && !placed(b)) return a.progress === b.progress;
  // A book that was never opened is at its first page.
  const start = { chapter: 0, block: 0 };
  return same(a.location ?? start, b.location ?? start) && (a.pdfPage ?? 1) === (b.pdfPage ?? 1);
}


/** The device that turned pages wins. If both did, the one that opened the book last. */
function placeFrom(local: BackupBook, base: BackupBook | undefined, remote: BackupBook): BackupBook {
  if (base) {
    const localMoved = !samePlace(local, base);
    const remoteMoved = !samePlace(remote, base);
    if (localMoved !== remoteMoved) return localMoved ? local : remote;
    if (!localMoved && local.progress === base.progress) return remote;
  }
  const difference = (local.lastOpenedAt ?? 0) - (remote.lastOpenedAt ?? 0);
  if (difference !== 0) return difference > 0 ? local : remote;
  return local.progress > remote.progress ? local : remote;
}

function mergeBookmarks(local: Bookmark[] | undefined, base: Bookmark[] | undefined, remote: Bookmark[] | undefined): Bookmark[] | undefined {
  if (!local?.length && !base?.length) return remote;
  const merged = [...union(byId(local), byId(base), byId(remote), true, (_l, r) => r).values()];
  if (!merged.length) return remote === undefined ? undefined : [];
  if (merged.length <= MAX_BOOKMARKS) return merged;
  const kept = new Set([...merged].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_BOOKMARKS));
  return merged.filter((bookmark) => kept.has(bookmark));
}

function mergeBook(local: BackupBook, base: BackupBook | undefined, remote: BackupBook, mode: Mode, tombstoned: boolean): BackupBook {
  // With a base, equal sides that both moved away from it are two readings, not one.
  if ((!mode.hasBase && same(local, remote)) || (base && same(local, base) && !tombstoned)) return remote;
  if (mode.replace && base && same(remote, base)) return local;
  const known = { ...mode, hasBase: !!base };
  const place = placeFrom(local, base, remote);
  // A book missing from an existing base is new on both devices, so both readings count.
  const add = (key: 'readSeconds' | 'readPages') => mode.hasBase
    ? counter(local[key] ?? 0, base?.[key] ?? 0, remote[key] ?? 0, mode)
    : Math.max(local[key] ?? 0, remote[key] ?? 0);
  const measure = (key: 'totalChars' | 'pdfPages') => (base && local[key] !== undefined ? latest(local[key], base[key], remote[key]) : remote[key] ?? local[key]);
  const lastOpenedAt = best(local.lastOpenedAt ?? 0, base && (base.lastOpenedAt ?? 0), remote.lastOpenedAt ?? 0, mode);
  return {
    id: remote.id,
    fileName: remote.fileName,
    size: remote.size,
    format: remote.format,
    title: base ? latest(local.title, base.title, remote.title) : remote.title,
    author: base ? latest(local.author, base.author, remote.author) : remote.author ?? local.author,
    // After a deletion the newest copy decides whether the book lives again.
    addedAt: tombstoned ? Math.max(local.addedAt, remote.addedAt) : earliest(local.addedAt, base?.addedAt, remote.addedAt, known)!,
    firstOpenedAt: earliest(local.firstOpenedAt, base?.firstOpenedAt, remote.firstOpenedAt, known),
    lastOpenedAt: lastOpenedAt || undefined,
    finishedAt: earliest(local.finishedAt, base?.finishedAt, remote.finishedAt, known),
    progress: place.progress,
    location: place.location,
    pdfPage: place.pdfPage,
    maxProgress: best(local.maxProgress, base?.maxProgress, remote.maxProgress, mode),
    pdfPages: measure('pdfPages'),
    totalChars: measure('totalChars'),
    readSeconds: add('readSeconds'),
    readPages: local.readPages === undefined && remote.readPages === undefined ? undefined : add('readPages'),
    bookmarks: mergeBookmarks(local.bookmarks, base?.bookmarks, remote.bookmarks),
  };
}

const NO_DAY: DayLog = { sec: 0, pages: 0, xp: 0, sessions: 0, longest: 0, newBooks: 0, chapters: 0, quests: [] };

const asSet = (items: readonly string[] = []) => new Map(items.map((item) => [item, item]));

function mergeDay(local: DayLog | undefined, base: DayLog | undefined, remote: DayLog | undefined, mode: Mode): DayLog | undefined {
  if (same(local, base) && mode.hasBase) return remote;
  if (!local && !mode.replace) return remote;
  if (mode.replace && same(remote, base)) return local;
  if (!remote && !base) return local;
  const l = local ?? NO_DAY;
  const b = base ?? NO_DAY;
  const r = remote ?? NO_DAY;
  const out: DayLog = { ...r };
  for (const key of DAY_COUNTERS) out[key] = mode.hasBase ? counter(l[key], b[key], r[key], mode) : Math.max(l[key], r[key]);
  out.longest = best(l.longest, mode.hasBase ? b.longest : undefined, r.longest, mode);
  out.quests = [...union(asSet(l.quests), asSet(b.quests), asSet(r.quests), mode.replace, (_l, q) => q).keys()];
  for (const key of DAY_FLAGS) out[key] = mergeFlag(l[key], b[key], r[key], mode);
  // Another device read that day, so it needed no freeze. See `refunds`.
  out.frozen = out.goalMet ? undefined : mergeFlag(l.frozen, b.frozen, r.frozen, mode);
  if (!mode.hasBase) {
    // Hours must keep adding up to `sec`, so they come whole from one side.
    out.hours = l.sec > r.sec ? l.hours : r.hours;
  } else if (l.hours || r.hours) {
    const hours: Record<string, number> = {};
    for (const hour of new Set([...Object.keys(r.hours ?? {}), ...Object.keys(l.hours ?? {})])) {
      const seconds = counter(l.hours?.[hour] ?? 0, b.hours?.[hour] ?? 0, r.hours?.[hour] ?? 0, mode);
      if (seconds > 0) hours[hour] = seconds;
    }
    out.hours = hours;
  }
  const empty = DAY_COUNTERS.every((key) => !out[key]) && !out.quests.length && !out.goalMet && !out.frozen;
  return empty && !local ? undefined : out;
}

const DAY_MS = 86_400_000;

/** Longest run of kept days that ends in a reached goal, as the app counts its best streak. */
export function longestStreak(days: Record<string, DayLog>): number {
  let longest = 0;
  let run = 0;
  let previous = NaN;
  for (const key of Object.keys(days).sort()) {
    const day = days[key];
    if (!day.goalMet && !day.frozen) continue;
    const time = Date.parse(key);
    run = time - previous === DAY_MS ? run + 1 : 1;
    previous = time;
    if (day.goalMet) longest = Math.max(longest, run);
  }
  return longest;
}

const lastActiveDay = (game: BackupGame) => Object.keys(game.days).filter((key) => game.days[key].sec > 0).sort().pop() ?? '';

export function isBlankGame(game: BackupGame): boolean {
  return !game.finished.length && !game.totalSec && !game.totalPages && Object.values(game.days).every((day) => !day.sec && !day.pages);
}

/** Takes out of the local side the XP of achievements that the remote side also gained. */
function withoutRepeatedRewards(local: BackupGame, base: BackupGame | undefined, remote: BackupGame, rewardOf: (id: string) => number): BackupGame {
  let { xp } = local;
  const days = { ...local.days };
  for (const [id, at] of Object.entries(local.unlocked)) {
    if (remote.unlocked[id] === undefined || base?.unlocked[id] !== undefined) continue;
    const key = dayKey(new Date(at));
    const gained = Math.max(0, (days[key]?.xp ?? 0) - (base?.days[key]?.xp ?? 0));
    const repeated = Math.min(rewardOf(id), gained, Math.max(0, xp - (base?.xp ?? 0)));
    if (!(repeated > 0)) continue;
    xp = tidy(xp - repeated);
    days[key] = { ...days[key], xp: tidy(days[key].xp - repeated) };
  }
  return { ...local, xp, days };
}

function mergeGame(input: MergeInput, mode: Mode): BackupGame {
  const { remote: { game: r }, base } = input;
  const b = base?.game;
  // Equal sides that both moved away from the base are two readings, not one.
  if (same(input.local.game, b ?? r)) return r;
  if (mode.replace && b && same(r, b)) return input.local.game;
  if (!mode.hasBase && isBlankGame(input.local.game) && !isBlankGame(r)) return r;
  const l = withoutRepeatedRewards(input.local.game, b, r, input.rewardOf ?? (() => 0));

  const days: Record<string, DayLog> = {};
  const keys = new Set([...Object.keys(r.days), ...Object.keys(l.days)]);
  let bothGoals = 0;
  let bothQuests = 0;
  let refunds = 0;
  const grown = { sec: 0, pages: 0, xp: 0, goals: 0, quests: 0 };
  for (const key of [...keys].sort()) {
    const [ld, bd, rd] = [l.days[key], b?.days[key], r.days[key]];
    const day = mergeDay(ld, bd, rd, mode);
    if (!day) continue;
    days[key] = day;
    // The same goal or quest reached on two devices is still one.
    if (ld?.goalMet && rd?.goalMet && !bd?.goalMet) bothGoals++;
    bothQuests += (ld?.quests ?? []).filter((id) => rd?.quests.includes(id) && !bd?.quests.includes(id)).length;
    // A freeze spent on a day that another device had read, or spent on both.
    if (ld?.frozen && !bd?.frozen && (rd?.goalMet || rd?.frozen)) refunds++;
    else if (rd?.frozen && !bd?.frozen && ld?.goalMet && !bd?.goalMet) refunds++;
    for (const field of ['sec', 'pages', 'xp'] as const) grown[field] += day[field] - (rd?.[field] ?? 0);
    grown.goals += (day.goalMet ? 1 : 0) - (rd?.goalMet ? 1 : 0);
    grown.quests += day.quests.length - (rd?.quests.length ?? 0);
  }

  const out: BackupGame = { ...r, days };
  for (const total of ['totalSec', 'totalPages', 'xp'] as const) {
    out[total] = b ? counter(l[total], b[total], r[total], mode) : Math.max(l[total], tidy(r[total] + grown[TOTALS[total]]));
  }
  out.goalsMet = b ? Math.max(mode.replace ? 0 : r.goalsMet, counter(l.goalsMet, b.goalsMet, r.goalsMet, mode) - bothGoals) : Math.max(l.goalsMet, r.goalsMet + grown.goals);
  out.questsDone = b ? Math.max(mode.replace ? 0 : r.questsDone, counter(l.questsDone, b.questsDone, r.questsDone, mode) - bothQuests) : Math.max(l.questsDone, r.questsDone + grown.quests);
  out.longestSession = best(l.longestSession, b?.longestSession, r.longestSession, mode);
  out.bestStreak = Math.max(best(l.bestStreak, b?.bestStreak, r.bestStreak, mode), longestStreak(days));

  if (b) {
    const cap = Math.max(3, r.freezes, l.freezes);
    out.freezes = Math.min(cap, Math.max(0, r.freezes + l.freezes - b.freezes + refunds));
  } else {
    const [mine, theirs] = [lastActiveDay(l), lastActiveDay(r)];
    out.freezes = mine === theirs ? Math.max(l.freezes, r.freezes) : mine > theirs ? l.freezes : r.freezes;
  }

  out.unlocked = Object.fromEntries(union(
    new Map(Object.entries(l.unlocked)), new Map(Object.entries(b?.unlocked ?? {})), new Map(Object.entries(r.unlocked)), mode.replace, Math.min
  ));
  out.finished = [...union(byId(l.finished), byId(b?.finished), byId(r.finished), mode.replace, (mine, theirs) => (mine.at < theirs.at ? mine : theirs)).values()];
  out.flags = {};
  for (const key of FLAGS) {
    const flag = mergeFlag(l.flags[key], b?.flags[key], r.flags[key], mode);
    if (flag !== undefined) out.flags[key] = flag;
  }
  const reconciled = [l.lastReconciled, r.lastReconciled].filter((key): key is string => !!key).sort();
  out.lastReconciled = b && l.lastReconciled === b.lastReconciled ? r.lastReconciled : reconciled.pop();
  return out;
}

function mergeProfile({ base, local: { profile: l }, remote: { profile: r } }: MergeInput): ProgressBackup['profile'] {
  if (!base) return r.name ? r : { ...r, name: l.name };
  const b = base.profile;
  const weekly = (p: ProgressBackup['profile']) => ({ weeklyGoalsEnabled: p.weeklyGoalsEnabled ?? false, weeklyGoalMin: p.weeklyGoalMin ?? null });
  return {
    name: latest(l.name, b.name, r.name),
    dailyGoalMin: latest(l.dailyGoalMin, b.dailyGoalMin, r.dailyGoalMin),
    yearlyGoal: latest(l.yearlyGoal, b.yearlyGoal, r.yearlyGoal),
    // Both fields travel together, because an active plan needs its goals.
    ...latest(weekly(l), weekly(b), weekly(r)),
  };
}

export function mergeProgress(input: MergeInput): ProgressBackup {
  const { base, local, remote, deleted = {} } = input;
  const mode: Mode = { hasBase: !!base, replace: !!input.replace && !!base };
  const locals = byId(local.books);
  const bases = byId(base?.books);
  const tombstones = new Map(Object.entries(deleted));
  const books: BackupBook[] = [];
  const add = (book: BackupBook) => {
    if (book.addedAt > (tombstones.get(bookKey(book)) ?? -1)) books.push(book);
  };
  const baseKeys = new Map<string, BackupBook | null>();
  for (const book of base?.books ?? []) baseKeys.set(bookKey(book), baseKeys.has(bookKey(book)) ? null : book);
  const baseOf = (book: BackupBook) => {
    const exact = bases.get(book.id);
    return exact && bookKey(exact) === bookKey(book) ? exact : baseKeys.get(bookKey(book)) ?? undefined;
  };
  for (const theirs of remote.books) {
    const mine = locals.get(theirs.id);
    add(mine ? mergeBook(mine, baseOf(mine), theirs, mode, tombstones.has(bookKey(theirs))) : theirs);
  }
  const remoteIds = new Set(remote.books.map((book) => book.id));
  for (const mine of local.books) if (!remoteIds.has(mine.id)) add(mine);
  return validateProgressBackup({ exportedAt: remote.exportedAt, books, game: mergeGame(input, mode), profile: mergeProfile(input) });
}

/** Device id to document id, for every book and finished entry of a device. */
export type IdMap = Record<string, string>;

/**
 * Matches the books of a device with those of the document. Ids can differ because old
 * versions used another hash, so files with the same name and size are the same book.
 */
export function alignIds(local: ProgressBackup, remote: ProgressBackup, known: IdMap = {}): IdMap {
  const ids = new Map<string, string>();
  const hint = new Map(Object.entries(known));
  const remoteBooks = byId(remote.books);
  const taken = new Set<string>();
  const assign = (id: string, target: string) => { ids.set(id, target); taken.add(target); };
  const matches = (book: BackupBook, target: string | undefined) => {
    const theirs = target === undefined ? undefined : remoteBooks.get(target);
    return !!theirs && !taken.has(theirs.id) && bookKey(theirs) === bookKey(book);
  };
  for (const book of local.books) if (matches(book, hint.get(book.id))) assign(book.id, hint.get(book.id)!);
  for (const book of local.books) if (!ids.has(book.id) && matches(book, book.id)) assign(book.id, book.id);

  const order = (a: BackupBook, b: BackupBook) => a.addedAt - b.addedAt || (a.id < b.id ? -1 : 1);
  const free = new Map<string, BackupBook[]>();
  for (const book of [...remote.books].sort(order)) {
    if (!taken.has(book.id)) free.set(bookKey(book), [...(free.get(bookKey(book)) ?? []), book]);
  }
  for (const book of [...local.books].sort(order)) {
    if (ids.has(book.id)) continue;
    const match = free.get(bookKey(book))?.shift();
    if (match) assign(book.id, match.id);
  }
  for (const book of local.books) {
    if (ids.has(book.id)) continue;
    let target = hint.get(book.id) ?? book.id;
    while (remoteBooks.has(target) || taken.has(target)) target += '~';
    assign(book.id, target);
  }
  // Books finished and then deleted leave an entry without a book.
  for (const entry of local.game.finished) {
    if (ids.has(entry.id)) continue;
    const twin = remote.game.finished.find((other) => other.at === entry.at && other.title === entry.title);
    ids.set(entry.id, hint.get(entry.id) ?? twin?.id ?? entry.id);
  }
  return Object.fromEntries(ids);
}

export function renameBooks(progress: ProgressBackup, ids: IdMap): ProgressBackup {
  const map = new Map(Object.entries(ids));
  const to = (id: string) => map.get(id) ?? id;
  return {
    ...progress,
    books: progress.books.map((book) => ({ ...book, id: to(book.id) })),
    game: { ...progress.game, finished: progress.game.finished.map((entry) => ({ ...entry, id: to(entry.id) })) },
  };
}

export function mergeDeleted(...sides: Record<string, number>[]): Record<string, number> {
  const out = new Map<string, number>();
  for (const side of sides) for (const [key, at] of Object.entries(side)) out.set(key, Math.max(at, out.get(key) ?? 0));
  return Object.fromEntries(out);
}

/** Whether `next` keeps everything in `previous`: a last check before replacing it. */
export function keepsHistory(previous: ProgressBackup, next: ProgressBackup): boolean {
  const [a, b] = [previous.game, next.game];
  const totals = ['xp', 'totalSec', 'totalPages', 'goalsMet', 'questsDone', 'longestSession', 'bestStreak'] as const;
  const finished = new Set(b.finished.map((entry) => entry.id));
  const holds = (after: number, before: number) => after >= before - 1e-5;
  return totals.every((key) => holds(b[key], a[key]))
    && Object.entries(a.days).every(([key, day]) => b.days[key] && DAY_COUNTERS.every((field) => holds(b.days[key][field], day[field])))
    && Object.keys(a.unlocked).every((id) => b.unlocked[id] !== undefined)
    && a.finished.every((entry) => finished.has(entry.id));
}
