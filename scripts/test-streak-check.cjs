const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, dates, i18n } = require('./lib/sync-world.cjs');

const goals = load('src/lib/daily-goals.ts', {});
const types = load('src/game/types.ts', {});
const streak = load('src/game/streak.ts', { '@/lib/dates': dates });
const levels = load('src/game/levels.ts', { '@/i18n': i18n });

const day = (ago) => dates.dayKey(dates.addDays(new Date(), -ago));
const read = { ...types.emptyDay(), sec: 1500, goalMet: true };

/** The real game store, on a device that read up to two days ago. `sync` plays the server. */
function setup({ url = 'https://books.example.org', sync = async () => {}, wait = () => new Promise(() => {}) } = {}) {
  const store = (state) => {
    const listeners = new Set();
    return {
      getState: () => state,
      setState: (patch) => { const before = state; state = { ...state, ...patch }; listeners.forEach((listener) => listener(state, before)); },
      subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    };
  };
  const { useGame } = load('src/store/game.ts', {
    zustand: require('zustand'), 'zustand/middleware': { persist: (create) => create },
    '@/game/achievements': {}, '@/game/insights': {}, '@/game/quests': {}, '@/game/levels': levels, '@/game/streak': streak, '@/game/types': types,
    '@/lib/dates': dates, '@/lib/daily-goals': goals, './library': {}, './settings': {}, './storage': {}, '@/i18n': i18n,
  });
  useGame.setState({ days: { [day(2)]: read, [day(3)]: read }, freezes: 1 });
  const useServer = store({ url, lastSyncAt: 1 });
  const world = {
    game: useGame.getState,
    kinds: () => useGame.getState().queue.map((c) => c.kind),
    /** What a sync does when another device read yesterday. */
    readElsewhere: () => useGame.setState((s) => ({ days: { ...s.days, [day(1)]: read }, freezes: 1 })),
    synced: () => useServer.setState({ lastSyncAt: useServer.getState().lastSyncAt + 1 }),
  };
  const check = load('src/lib/streak-check.ts', {
    '@/lib/server': { syncNow: () => sync(world) }, '@/store/game': { useGame }, '@/store/server': { useServer }, './dates': dates,
  }, { setTimeout: (done) => void wait().then(done) });
  check.onLateSync();
  return { ...world, check: check.checkStreak };
}

test('days read on another device need no freeze', async () => {
  const app = setup({ sync: async (world) => { world.readElsewhere(); world.synced(); } });
  await app.check();
  assert.deepEqual(app.kinds(), []);
  assert.equal(app.game().freezes, 1);
  assert.equal(app.game().days[day(1)].frozen, undefined);
});

test('a day missed on every device spends one freeze and says so once', async () => {
  const app = setup({ sync: async (world) => world.synced() });
  await app.check();
  await app.check();
  assert.deepEqual(app.kinds(), ['freeze']);
  assert.equal(app.game().freezes, 0);
});

test('without a server nothing waits', async () => {
  const app = setup({ url: null, sync: () => assert.fail('There is no server') });
  await app.check();
  assert.deepEqual(app.kinds(), ['freeze']);
});

for (const [name, options] of [['offline', {}], ['slow', { sync: () => new Promise(() => {}), wait: async () => {} }]]) {
  test(`${name}: the streak is kept in silence until the server answers`, async () => {
    const missed = setup(options);
    await missed.check();
    assert.equal(missed.game().days[day(1)].frozen, true);
    assert.deepEqual(missed.kinds(), []);
    missed.synced();
    missed.synced();
    assert.deepEqual(missed.kinds(), ['freeze']);

    const elsewhere = setup(options);
    await elsewhere.check();
    elsewhere.readElsewhere();
    elsewhere.synced();
    assert.deepEqual(elsewhere.kinds(), []);
  });
}
