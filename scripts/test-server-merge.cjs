const assert = require('node:assert/strict');
const { test } = require('node:test');
const { merge, plain, random, emptyGame, emptySettings } = require('./lib/sync-world.cjs');
const { alignIds, keepsHistory, longestStreak, mergeProgress, renameBooks, samePlace } = merge;

const day = (patch = {}) => ({ sec: 0, pages: 0, xp: 0, sessions: 0, longest: 0, newBooks: 0, chapters: 0, quests: [], ...patch });
const book = (patch = {}) => ({ id: 'a', fileName: 'A.epub', size: 10, format: 'epub', title: 'A', addedAt: 10, progress: 0, maxProgress: 0, readSeconds: 0, ...patch });
const { mode: _mode, ...profile } = emptySettings('Reader');
const progress = ({ books = [], profile: p, ...game } = {}) => ({ exportedAt: 1, books, game: { ...emptyGame(), ...game }, profile: { ...profile, ...p } });
const run = (input) => plain(mergeProgress(input));
const reading = (days) => {
  const sum = (key) => Object.values(days).reduce((n, d) => n + d[key], 0);
  return { days, totalSec: sum('sec'), totalPages: sum('pages'), xp: sum('xp') };
};
const D1 = '2026-10-01', D2 = '2026-10-02', D3 = '2026-10-03';

test('without local changes the result is the remote side', () => {
  const base = progress({ books: [book()], ...reading({ [D1]: day({ sec: 60 }) }) });
  const remote = progress({ books: [book({ progress: 0.5, readSeconds: 90 })], ...reading({ [D1]: day({ sec: 150, frozen: true, goalMet: true }) }), freezes: 5 });
  assert.deepEqual(run({ base, local: plain(base), remote }), remote);
});

test('the same day on two devices adds up, hours included', () => {
  const base = progress(reading({ [D1]: day({ sec: 60, xp: 6, hours: { 9: 60 } }) }));
  const local = progress(reading({ [D1]: day({ sec: 100, xp: 10, longest: 40, hours: { 9: 60, 10: 40 } }) }));
  const remote = progress(reading({ [D1]: day({ sec: 90, xp: 9, longest: 30, hours: { 9: 90 } }) }));
  const { game } = run({ base, local, remote });
  assert.deepEqual([game.days[D1].sec, game.days[D1].longest, game.totalSec, game.xp], [130, 40, 130, 13]);
  assert.deepEqual(game.days[D1].hours, { 9: 90, 10: 40 });
});

test('two devices that read exactly the same amount count twice', () => {
  const side = (sec) => progress({ books: [book({ readSeconds: sec })], ...reading({ [D1]: day({ sec, xp: sec / 10, hours: { 9: sec } }) }) });
  const merged = run({ base: side(60), local: side(100), remote: side(100) });
  assert.deepEqual([merged.game.totalSec, merged.game.days[D1].sec, merged.game.days[D1].hours[9], merged.game.xp, merged.books[0].readSeconds], [140, 140, 140, 14, 140]);
});

test('a restored copy on the first connection counts once', () => {
  const history = progress({ books: [book({ readSeconds: 500 })], ...reading({ [D1]: day({ sec: 300, xp: 30 }), [D2]: day({ sec: 200, xp: 20 }) }), goalsMet: 0 });
  assert.deepEqual(run({ local: plain(history), remote: history }), history);
  const older = progress({ books: [book({ readSeconds: 300 })], ...reading({ [D1]: day({ sec: 300, xp: 30 }), [D3]: day({ sec: 50, xp: 5 }) }) });
  const merged = run({ local: older, remote: history });
  assert.equal(merged.game.totalSec, 550);
  assert.equal(merged.books[0].readSeconds, 500);
  assert.deepEqual(run({ local: older, remote: merged }), merged, 'repeating changes nothing');
});

test('an empty device takes the history as it is', () => {
  const remote = progress({ books: [book()], ...reading({ [D1]: day({ sec: 300, xp: 30 }) }), freezes: 0 });
  const local = progress({ xp: 50, unlocked: { lib10: 5 }, days: { [D3]: day({ xp: 50 }) }, profile: { name: '' } });
  assert.deepEqual(run({ local, remote }), remote);
  assert.equal(run({ local: remote, remote: progress() }).game.totalSec, 300);
});

test('totals older than the day log survive the first connection', () => {
  assert.equal(run({ local: progress({ ...reading({ [D1]: day({ sec: 100 }) }), totalSec: 9000 }), remote: progress(reading({ [D2]: day({ sec: 10 }) })) }).game.totalSec, 9000);
});

test('a goal, quest or achievement reached on both devices counts once', () => {
  const base = progress(reading({ [D1]: day({ sec: 10, xp: 1 }) }));
  const at = new Date(2026, 9, 1, 12).getTime();
  const side = (sec, when) => progress({ ...reading({ [D1]: day({ sec, xp: 101, goalMet: true, quests: ['pages10'] }) }), goalsMet: 1, questsDone: 1, unlocked: { hour1: when } });
  const { game } = run({ base, local: side(1300, at), remote: side(1400, at + 5), rewardOf: () => 100 });
  assert.deepEqual([game.goalsMet, game.questsDone, game.days[D1].quests, game.xp, game.days[D1].xp], [1, 1, ['pages10'], 101, 101]);
  assert.deepEqual(game.unlocked, { hour1: at });
});

test('freezes never go below zero and a day read elsewhere needs none', () => {
  const base = progress({ freezes: 1 });
  const spent = (key) => progress({ freezes: 0, days: { [key]: day({ frozen: true }) } });
  assert.equal(run({ base, local: spent(D1), remote: spent(D2) }).game.freezes, 0);
  assert.equal(run({ base, local: spent(D1), remote: spent(D1) }).game.freezes, 0);
  const read = progress({ ...reading({ [D1]: day({ sec: 1200, goalMet: true }) }), goalsMet: 1, freezes: 1, bestStreak: 1 });
  for (const [local, remote] of [[spent(D1), read], [read, spent(D1)]]) {
    const { game } = run({ base, local, remote });
    assert.equal(game.freezes, 1);
    assert.equal(game.days[D1].frozen, undefined);
  }
});

test('the best streak joins days read on different devices', () => {
  const goal = () => day({ sec: 1200, goalMet: true });
  const merged = run({ base: progress(), local: progress({ ...reading({ [D1]: goal(), [D3]: goal() }), bestStreak: 1 }), remote: progress({ ...reading({ [D2]: goal() }), bestStreak: 1 }) });
  assert.equal(merged.game.bestStreak, 3);
  assert.equal(longestStreak({ '2026-03-28': goal(), '2026-03-29': day({ frozen: true }), '2026-03-30': goal(), '2026-03-31': day({ frozen: true }) }), 3);
});

test('the position comes from the device that turned pages, and otherwise from the last opened', () => {
  const at = (block, lastOpenedAt) => book({ location: { chapter: 0, block }, progress: block / 100, maxProgress: block / 100, lastOpenedAt });
  const place = (l, b, r) => run({ base: b && progress({ books: [b] }), local: progress({ books: [l] }), remote: progress({ books: [r] }) }).books[0];
  assert.equal(place(at(20, 200), at(5, 50), at(30, 100)).location.block, 20);
  assert.equal(place(at(20, 100), at(5, 50), at(30, 200)).location.block, 30);
  assert.equal(place(at(5, 300), at(5, 50), at(30, 100)).location.block, 30, 'opening a book does not undo what was read elsewhere');
  assert.equal(place(at(20, 200), undefined, at(30, 100)).location.block, 20);
  assert.equal(place(at(20, 200), at(5, 50), at(30, 100)).maxProgress, 0.3);
  assert.ok(samePlace({ location: { chapter: 0, block: 1 }, progress: 0.1 }, { location: { chapter: 0, block: 1 }, progress: 0.11 }));
});

test('books match by file when the ids differ, and finished entries follow', () => {
  const remote = progress({ books: [book({ id: 'sha' })], finished: [{ id: 'gone', title: 'G', at: 3, days: 1 }] });
  const local = progress({ books: [book({ id: 'legacy' })], finished: [{ id: 'legacy', title: 'A', at: 9, days: 2 }, { id: 'old', title: 'G', at: 3, days: 1 }] });
  const ids = alignIds(local, remote);
  assert.deepEqual(plain(ids), { legacy: 'sha', old: 'gone' });
  const merged = run({ local: renameBooks(local, ids), remote });
  assert.equal(merged.books.length, 1);
  assert.deepEqual(merged.game.finished.map((f) => f.id), ['gone', 'sha']);
  const clash = alignIds(progress({ books: [book({ id: 'sha', fileName: 'Other.epub' })] }), remote);
  assert.equal(clash.sha, 'sha~');
});

test('two copies of the same file keep separate ids', () => {
  const twins = progress({ books: [book({ id: 'one' }), book({ id: 'two' })] });
  const ids = alignIds(twins, progress({ books: [book({ id: 'two' })] }), {});
  assert.deepEqual(plain(ids), { two: 'two', one: 'one' });
});

test('removed bookmarks stay removed and new ones join, up to the limit', () => {
  const mark = (id, createdAt = 1) => ({ id, chapter: 0, block: 0, progress: 0, excerpt: 'x', createdAt });
  const of = (...marks) => progress({ books: [book({ bookmarks: marks })] });
  const ids = (l, b, r) => run({ base: b, local: l, remote: r }).books[0].bookmarks.map((m) => m.id);
  assert.deepEqual(ids(of(mark('b'), mark('c')), of(mark('a'), mark('b')), of(mark('a'), mark('b'), mark('d'))), ['b', 'd', 'c']);
  assert.deepEqual(ids(of(mark('a'), mark('b')), of(mark('a'), mark('b')), of(mark('b'))), ['b']);
  assert.deepEqual(ids(of(mark('a')), undefined, of(mark('b'))), ['b', 'a']);
  const many = (prefix) => of(...Array.from({ length: 300 }, (_, i) => mark(`${prefix}${i}`, i)));
  assert.equal(ids(many('l'), of(), many('r')).length, 500);
});

test('a deletion wins until the book is added again', () => {
  const base = progress({ books: [book()] });
  const deleted = { 'A.epub:10': 50 };
  assert.equal(run({ base, local: progress(), remote: base, deleted }).books.length, 0);
  assert.equal(run({ base, local: progress({ books: [book({ readSeconds: 5 })] }), remote: progress(), deleted }).books.length, 0);
  assert.equal(run({ base, local: progress({ books: [book({ addedAt: 60 })] }), remote: progress(), deleted }).books.length, 1);
  assert.equal(run({ base, local: base, remote: progress({ books: [book({ addedAt: 60 })] }), deleted }).books[0].addedAt, 60);
  assert.equal(run({ base, local: progress(), remote: base }).books.length, 1, 'a missing entry alone deletes nothing');
});

test('profile values change only where the reader changed them', () => {
  const base = progress({ profile: { name: 'A', dailyGoalMin: 20 } });
  const merged = run({ base, local: progress({ profile: { name: 'B', dailyGoalMin: 20 } }), remote: progress({ profile: { name: 'A', dailyGoalMin: 45, yearlyGoal: 50 } }) });
  assert.deepEqual([merged.profile.name, merged.profile.dailyGoalMin, merged.profile.yearlyGoal], ['B', 45, 50]);
});

test('only an explicit restore lowers or removes', () => {
  const base = progress({ ...reading({ [D1]: day({ sec: 100 }), [D2]: day({ sec: 100 }) }), unlocked: { open1: 1 }, finished: [{ id: 'a', title: 'A', at: 1, days: 1 }] });
  const copy = progress(reading({ [D1]: day({ sec: 40 }) }));
  const remote = progress({ ...plain(base).game, ...reading({ [D1]: day({ sec: 130 }), [D2]: day({ sec: 100 }) }) });
  const kept = run({ base, local: copy, remote });
  assert.deepEqual(kept, remote);
  const restored = run({ base, local: copy, remote, replace: true });
  assert.equal(restored.game.days[D1].sec, 70);
  assert.equal(restored.game.days[D2], undefined);
  assert.deepEqual([restored.game.totalSec, restored.game.unlocked, restored.game.finished], [70, {}, []]);
  assert.equal(keepsHistory(remote, restored), false);
  assert.equal(keepsHistory(remote, kept), true);
  for (const change of [(g) => g.xp--, (g) => delete g.days[D2], (g) => delete g.unlocked.open1, (g) => g.finished.pop(), (g) => g.days[D1].sec--]) {
    const worse = plain(remote);
    worse.game.xp += 1;
    const before = plain(worse);
    change(worse.game);
    assert.equal(keepsHistory(before, worse), false);
  }
});

test('random changes: nothing lost, nothing twice, repeating is stable', () => {
  const rand = random(42);
  for (let i = 0; i < 5000; i++) {
    const days = [D1, D2, D3];
    const grow = (from) => {
      const next = plain(from);
      for (let n = rand.int(4); n > 0; n--) {
        const key = rand.pick(days);
        const d = (next.game.days[key] ??= day());
        const [sec, pages] = [rand.int(500), rand.int(8) / 4];
        d.sec += sec; d.pages += pages; d.xp += sec / 10; d.longest = Math.max(d.longest, sec);
        next.game.totalSec += sec; next.game.totalPages += pages; next.game.xp += sec / 10;
        if (rand.chance(0.3) && !d.goalMet) { d.goalMet = true; next.game.goalsMet++; }
        if (rand.chance(0.3) && !d.quests.includes('chapter')) { d.quests.push('chapter'); next.game.questsDone++; }
      }
      if (rand.chance(0.3)) next.game.unlocked[rand.pick(['open1', 'lib10', 'fin1'])] ??= 1 + rand.int(9);
      if (rand.chance(0.2) && next.game.freezes > 0) next.game.freezes--;
      for (const b of next.books) if (rand.chance(0.5)) Object.assign(b, { readSeconds: b.readSeconds + rand.int(99), lastOpenedAt: rand.int(999), progress: rand.next(), location: { chapter: 0, block: rand.int(50) } });
      return next;
    };
    const base = grow(progress({ books: [book()] }));
    const [local, remote] = [grow(base), grow(base)];
    const merged = run({ base, local, remote });
    for (const key of days) {
      const at = (side, field) => side.game.days[key]?.[field] ?? 0;
      for (const field of ['sec', 'pages']) assert.equal(at(merged, field), at(remote, field) + at(local, field) - at(base, field));
    }
    const { game } = merged;
    const all = Object.values(game.days);
    assert.equal(game.totalSec, all.reduce((n, d) => n + d.sec, 0));
    assert.equal(game.goalsMet, all.filter((d) => d.goalMet).length);
    assert.equal(game.questsDone, all.reduce((n, d) => n + d.quests.length, 0));
    assert.ok(game.freezes >= 0);
    assert.ok(keepsHistory(remote, merged) && keepsHistory(local, merged));
    assert.deepEqual(run({ base: merged, local: merged, remote: merged }), merged);
    const mirrored = run({ base, local: remote, remote: local });
    assert.deepEqual([mirrored.game.totalSec, mirrored.game.freezes, mirrored.books[0].readSeconds], [game.totalSec, game.freezes, merged.books[0].readSeconds]);
    const first = run({ local, remote });
    assert.deepEqual(run({ local, remote: first }), first);
  }
});
