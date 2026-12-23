const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports = {}) {
  const exports = {};
  const source = ts.transpileModule(readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(source, { exports, Date, console, require(id) {
    assert.ok(id in imports, `Unexpected import: ${id}`);
    return imports[id];
  } });
  return exports;
}
const i18n = (es) => ({ isEs: es, tx: (a, b) => (es ? a : b) });
const insights = load('src/game/insights.ts');
const levels = load('src/game/levels.ts', { '@/i18n': i18n(true) });
const es = load('src/game/achievements.ts', { '@/i18n': i18n(true) });
const en = load('src/game/achievements.ts', { '@/i18n': i18n(false) });
const { ACHIEVEMENTS, ACHIEVEMENTS_BY_ID, COLLECTIONS, earnedAchievements, nextAchievements } = es;

const day = (patch = {}) => ({ sec: 1200, pages: 10, xp: 0, sessions: 1, longest: 600, newBooks: 0, chapters: 0, quests: [], goalMet: true, ...patch });
const history = (patch = {}) => ({ totalSec: 0, totalPages: 0, longestSession: 0, goalsMet: 0, questsDone: 0, days: {}, finished: [], flags: {}, unlocked: {}, ...patch });
const context = (patch, books = [], streak = 0, level = 1) => insights.buildAchievementContext(history(patch), books, streak, level);
const finish = (id, at, days = 10, title = id) => ({ id, title, at: at.getTime(), days });
const LEGACY = ['open1', 'lib10', 'fin1', 'fin5', 'fin12', 'fin25', 'fin50', 'streak3', 'streak7', 'streak14', 'streak30', 'streak100', 'hour1', 'hour10', 'hour50', 'hour100', 'pages100', 'pages1000', 'pages5000', 'session30', 'session60', 'goal7', 'goal30', 'quest10', 'quest50', 'level5', 'level10', 'level20', 'owl', 'lark', 'weekend', 'speed'];

test('catalogue is well formed in both languages', () => {
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  for (const list of [ACHIEVEMENTS, en.ACHIEVEMENTS]) {
    assert.equal(new Set(list.map((a) => a.title)).size, list.length, 'titles are unique');
    for (const a of list) {
      assert.ok(a.title && a.desc && a.target > 0 && a.xp > 0, a.id);
      assert.doesNotMatch(a.title, /[.]$/, a.id);
      assert.match(a.id, /^[a-zA-Z0-9][a-zA-Z0-9_~-]*$/, 'accepted by progress backups');
      assert.equal(a.collection === 'secret', !!a.hint, a.id);
    }
  }
  for (const c of COLLECTIONS) assert.ok(es.achievementsIn(c.id).length > 0, c.id);
});

test('achievements from earlier releases keep their ID', () => {
  for (const id of LEGACY) assert.ok(ACHIEVEMENTS_BY_ID[id], id);
});

test('a new reader has nothing unlocked and every metric is a finite number', () => {
  const ctx = context({});
  for (const a of ACHIEVEMENTS) assert.ok(Number.isFinite(a.metric(ctx)), a.id);
  assert.equal(earnedAchievements(ctx, {}, 0, levels.levelFromXp).length, 0);
  assert.deepEqual(Array.from(nextAchievements(ctx, {}, 3), (a) => a.id), ['level5']);
});

test('calendar facts come from local day keys', () => {
  const ctx = context({ days: {
    '2025-12-31': day(), '2026-01-01': day(), '2026-01-13': day(), '2026-04-23': day(), '2026-07-04': day(), '2026-07-05': day(),
    '2026-10-31': day(), '2026-11-02': day({ sec: 59 }),
  } });
  assert.equal(ctx.activeDays, 7, 'under a minute is not a reading day');
  assert.equal(ctx.newYearsEve, true);
  assert.equal(ctx.unluckyDay, true, '13 January 2026 was a Tuesday');
  assert.equal(ctx.weekends, 1, '4 and 5 July 2026 were a weekend');
  assert.equal(ctx.mondays, 0);
  assert.equal(ctx.seasons, 4);
  assert.equal(ACHIEVEMENTS_BY_ID.dateBook.metric(ctx), 1);
  assert.equal(ACHIEVEMENTS_BY_ID.dateValentine.metric(ctx), 0);
});

test('unlucky days need the right weekday', () => {
  assert.equal(context({ days: { '2026-03-13': day() } }).unluckyDay, true, 'Friday');
  assert.equal(context({ days: { '2026-04-13': day() } }).unluckyDay, false, 'Monday');
});

test('breaks, tenure and midnight are measured across months and daylight saving', () => {
  const ctx = context({ days: {
    '2026-03-28': day({ hours: { 23: 300 } }), '2026-03-29': day({ hours: { 0: 300 } }), '2026-04-29': day(),
  } });
  assert.equal(ctx.longestBreak, 30);
  assert.equal(ctx.tenureDays, 32);
  assert.equal(ctx.crossedMidnight, true);
  assert.equal(context({ days: { '2026-03-28': day({ hours: { 23: 300 } }), '2026-03-30': day({ hours: { 0: 300 } }) } }).crossedMidnight, false);
});

test('hours are grouped by time of day and ignore glances', () => {
  const ctx = context({ days: { '2026-05-04': day({ hours: { 5: 120, 6: 120, 14: 120, 22: 30, 23: 120 } }) } });
  assert.deepEqual([ctx.dawnDays, ctx.lunchDays, ctx.lateDays, ctx.hoursSeen, ctx.maxHoursInDay], [1, 1, 1, 4, 4]);
});

test('finished books feed variety, size and pace', () => {
  const at = new Date(2026, 4, 4, 2, 30);
  const book = (id, author, format, totalChars) => ({ id, title: id, author, format, totalChars, progress: 1, readSeconds: 0, finishedAt: 1, firstOpenedAt: 1 });
  const ctx = context({
    days: { '2026-05-04': day({ newBooks: 1 }) },
    finished: [finish('a', at, 3, 'Ébano'), finish('b', at, 400, 'El ingenioso hidalgo don Quijote de la Mancha'), finish('gone', new Date(2026, 5, 1), 8, 'Miau')],
  }, [book('a', 'Benito Pérez Galdós', 'epub', 90 * 1500), book('b', 'benito perez galdos ', 'pdf', 1200 * 1500)]);
  assert.equal(ctx.sameAuthor, 2, 'accents and case do not split an author');
  assert.equal(ctx.authors, 1);
  assert.equal(ctx.formats, 2);
  assert.equal(ctx.initials, 2);
  assert.equal(ctx.thickest, 1200);
  assert.deepEqual([ctx.bestDayFinishes, ctx.bestMonthFinishes, ctx.bestYearFinishes, ctx.fastBooks, ctx.slowest], [2, 2, 3, 1, 400]);
  assert.ok(ctx.shortBook && ctx.longTitle && ctx.shortTitle && ctx.nightFinish && ctx.relay);
});

test('steady months need 20 goal days', () => {
  const month = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-05-${String(i + 1).padStart(2, '0')}`, day()]));
  assert.equal(context({ days: month(19) }).steadyMonths, 0);
  assert.equal(context({ days: month(20) }).steadyMonths, 1);
});

test('unlocking cascades through levels and collection size once', () => {
  const ctx = context({ totalSec: 600 * 3600, totalPages: 20000 }, [], 400);
  const fresh = earnedAchievements(ctx, {}, 0, levels.levelFromXp);
  const ids = fresh.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('streak365') && ids.includes('level20') && ids.includes('trophies25'), ids.join());
  const unlocked = Object.fromEntries(ids.map((id) => [id, 1]));
  const xp = fresh.reduce((n, a) => n + a.xp, 0);
  assert.equal(earnedAchievements(ctx, unlocked, xp, levels.levelFromXp).length, 0, 'a second pass awards nothing');
});

test('the last achievement needs every other one', () => {
  const others = ACHIEVEMENTS.filter((a) => a.id !== 'trophiesAll');
  const all = Object.fromEntries(others.map((a) => [a.id, 1]));
  const { [others[0].id]: _missing, ...almost } = all;
  assert.deepEqual(Array.from(earnedAchievements(context({}), all, 0, levels.levelFromXp), (a) => a.id), ['trophiesAll']);
  assert.equal(earnedAchievements(context({}), almost, 0, levels.levelFromXp).length, 0);
});

test('suggestions are close, varied and never reveal a secret', () => {
  const next = nextAchievements(context({ totalSec: 3000, totalPages: 95, days: { '2026-05-04': day({ pages: 41 }) } }, [], 2), {}, 3);
  assert.equal(next.length, 3);
  assert.equal(new Set(next.map((a) => a.collection)).size, 3);
  assert.ok(next.every((a) => !a.hint));
  assert.equal(next[0].id, 'pages100');
});

test('long-term readers still have goals and distinct titles', () => {
  const days = {};
  for (let i = 0; i < 500; i++) days[new Date(Date.UTC(2025, 7, 1 + i)).toISOString().slice(0, 10)] = day({ quests: ['a', 'b', 'c'] });
  const ctx = context({ totalSec: 330 * 3600, totalPages: 12400, goalsMet: 480, questsDone: 1050, days }, [], 300, 133);
  const unlocked = Object.fromEntries(earnedAchievements(ctx, {}, 324000, levels.levelFromXp).map((a) => [a.id, 1]));
  assert.ok(ACHIEVEMENTS.length - Object.keys(unlocked).length >= 60);
  const titles = [1, 31, 40, 60, 90, 133, 160, 200].map(levels.levelTitle);
  assert.equal(new Set(titles).size, titles.length);
});

test('three years of history are evaluated quickly', () => {
  const days = {};
  for (let i = 0; i < 1100; i++) days[new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10)] = day({ hours: { 7: 400, 14: 400, 22: 400 } });
  const start = performance.now();
  for (let i = 0; i < 20; i++) earnedAchievements(context({ days }), {}, 0, levels.levelFromXp);
  const ms = (performance.now() - start) / 20;
  assert.ok(ms < 40, `${ms.toFixed(1)} ms per evaluation`);
});
