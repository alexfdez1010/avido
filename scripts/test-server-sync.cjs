const assert = require('node:assert/strict');
const { test } = require('node:test');
const { World, plain, sha, random } = require('./lib/sync-world.cjs');

const RUNS = Number(process.env.AVIDO_SYNC_RUNS ?? 2000);
const FIRST = Number(process.env.AVIDO_SYNC_SEED ?? 1);
const DAYS = ['2026-10-01', '2026-10-02', '2026-10-03'];
const doc = (world) => JSON.parse(world.server.doc);
const status = (device) => device.serverStore.getState().status;
const seconds = (device) => device.game.getState().totalSec;

/** Runs a promise to its end while the world moves on. */
async function finish(world, promise, choose) {
  let done = false;
  const result = promise.finally(() => { done = true; });
  result.catch(() => {});
  await new Promise(setImmediate);
  for (let i = 0; !done; i++) {
    assert.ok(i < 5000, 'The operation never ends');
    if (!(await world.step(choose))) await new Promise(setImmediate);
  }
  return result;
}
const sync = async (world, device) => { await finish(world, device.sync()); await world.drain(); };
const connect = async (world, device) => { await finish(world, device.connect()); await world.drain(); };

async function converge(world, choose) {
  world.network = () => 'ok';
  for (const device of world.devices) device.online = true;
  await world.drain(choose);
  for (let round = 0; round < 3; round++) for (const device of world.devices) await sync(world, device);
  const { puts } = world.server;
  for (const device of world.devices) await sync(world, device);
  assert.equal(world.server.puts, puts, 'Without changes nothing is written');
  const [first, ...others] = world.devices.map((device) => device.view());
  for (const device of world.devices) assert.equal(status(device), 'idle', `${device.name} ${device.serverStore.getState().problem}`);
  for (const other of others) assert.deepEqual(other, first);
  assert.deepEqual(doc(world).progress.game, first.game);
  return first;
}

test('simulation: three devices, failures at every step, exact totals', async (t) => {
  const tally = { runs: 0, crashes: 0, lost: 0, offline: 0, restores: 0, deletions: 0, reads: 0, conflicts: 0, histories: 0 };
  for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
    const world = new World(seed);
    const rand = random(seed * 7919);
    const choose = (n) => rand.int(n);
    // Half the runs start with history on one device.
    const withHistory = rand.chance(0.5);
    const truth = Object.fromEntries(DAYS.map((day) => [day, { sec: 0, pages: 0 }]));
    for (let i = 0; i < 3; i++) world.device({ platform: i === 0 ? 'android' : 'web' });
    const steady = world.devices[0].addBook('Steady.epub', 900, { id: 'legacy1' });
    if (withHistory) {
      world.devices[0].read(DAYS[0], 1000, 10, steady);
      tally.histories++;
    }
    for (const device of world.devices) await connect(world, device);

    try {
      const phases = 1 + rand.int(2);
      for (let phase = 0; phase < phases; phase++) {
        let restores = 1;
        let restoring = null;
        const saved = world.devices.map((device) => plain({ ...device.local.localProgress() }));
        world.network = (device, method) => {
          const roll = rand.next();
          if (roll < 0.08) { tally.offline++; return 'offline'; }
          if (roll < 0.2 && method === 'PUT') { tally.lost++; return 'lost'; }
          return 'ok';
        };
        for (let action = 0; action < 70; action++) {
          const device = rand.pick(world.devices);
          const roll = rand.next();
          if (roll < 0.26) {
            const open = Object.keys(device.library.getState().books);
            device.read(rand.pick(DAYS), 1 + rand.int(300), rand.int(5), rand.pick(open));
            tally.reads++;
          } else if (roll < 0.42) void device.sync();
          else if (roll < 0.46) device.online = !device.online;
          else if (roll < 0.51 && restoring !== device) { device.crash(); await device.ready; tally.crashes++; }
          else if (roll < 0.54) { device.addBook(`Book ${rand.int(3)}.epub`, 100); }
          else if (roll < 0.57) {
            const victim = Object.values(device.library.getState().books).find((b) => b.fileName !== 'Steady.epub');
            if (victim) { device.deleteBook(victim.id); tally.deletions++; }
          } else if (roll < 0.6) {
            const all = Object.values(device.library.getState().books);
            const book = rand.pick(all);
            const bookmarks = book?.bookmarks ?? [];
            if (book) device.library.getState().updateBook(book.id, { bookmarks: bookmarks.length && rand.chance(0.4) ? bookmarks.slice(1) : [...bookmarks, { id: world.uuid(), chapter: 0, block: 1, progress: 0.1, excerpt: 'x', createdAt: world.now() }] });
          } else if (roll < 0.62) {
            const g = device.game.getState();
            if (!g.unlocked.open1) device.game.setState({ unlocked: { ...g.unlocked, open1: world.now() } });
          } else if (roll < 0.64) device.local.setOpenBook(rand.chance(0.5) ? rand.pick(Object.keys(device.library.getState().books)) : undefined);
          else if (roll < 0.66 && restores) {
            restores--;
            tally.restores++;
            restoring = device;
            const copy = saved[world.devices.indexOf(device)];
            device.onDisk = (pairs) => {
              // The restore replaces what this device had counted, whatever the others add.
              if (!pairs.some(([key]) => key === 'avido.game') || !pairs.some(([key, raw]) => key === 'avido.sync' && JSON.parse(raw).restoreId)) return;
              device.onDisk = undefined;
              for (const day of DAYS) for (const field of ['sec', 'pages']) {
                truth[day][field] += (copy.game.days[day]?.[field] ?? 0) - (device.game.getState().days[day]?.[field] ?? 0);
              }
            };
            const done = device.import.importProgress(copy);
            await finish(world, done, choose);
            assert.equal(device.onDisk, undefined);
            restoring = null;
          } else for (let i = rand.int(12); i >= 0; i--) await world.step(choose);
        }
        const view = await converge(world, choose);
        const expected = Object.fromEntries(DAYS.map((day) => [day, { ...truth[day] }]));
        for (const device of world.devices) for (const entry of device.ledger) if (!entry.lostGame) {
          expected[entry.day].sec += entry.sec;
          expected[entry.day].pages += entry.pages;
        }
        for (const day of DAYS) {
          assert.equal(view.game.days[day]?.sec ?? 0, expected[day].sec, `seconds of ${day}`);
          assert.equal(view.game.days[day]?.pages ?? 0, expected[day].pages, `pages of ${day}`);
          if (view.game.days[day]) assert.equal(view.game.days[day].hours?.[12] ?? 0, expected[day].sec, `hours of ${day}`);
        }
        const total = (field) => DAYS.reduce((sum, day) => sum + expected[day][field], 0);
        assert.equal(view.game.totalSec, total('sec'));
        assert.equal(view.game.totalPages, total('pages'));
        if (restores && phase === 0) {
          const read = world.devices.flatMap((d) => d.ledger).filter((e) => !e.lostLibrary && (e.bookId === steady || e.bookId === sha('Steady.epub:900'))).reduce((sum, e) => sum + e.sec, 0);
          assert.equal(view.books.find((b) => b.fileName === 'Steady.epub').readSeconds, read, 'seconds of the book');
        }
      }
    } catch (error) {
      throw new Error(`Seed ${seed}: ${error.message}`, { cause: error });
    }
    tally.runs++;
    tally.conflicts += world.server.conflicts;
  }
  t.diagnostic(JSON.stringify(tally));
});

const D = DAYS[0];
async function pair(options = {}) {
  const world = new World(7);
  const a = world.device(options.a);
  const b = world.device(options.b);
  const id = a.addBook('A.epub', 100);
  await connect(world, a);
  await connect(world, b);
  return { world, a, b, id };
}

test('a new device lists the library, its progress and which books it can download', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 100, 2, id);
  await sync(world, a); await sync(world, b);
  const book = b.library.getState().books[id];
  assert.deepEqual([book.remote, book.missing, book.uri, book.readSeconds], [true, false, '', 100]);
  assert.equal(a.library.getState().books[id].uri, `content://device0/A.epub`);
  world.server.files.clear();
  await finish(world, b.engine.refreshFromServer()); await world.drain();
  assert.deepEqual([b.library.getState().books[id].remote, b.library.getState().books[id].missing], [false, true], 'found nowhere');
});

test('the same time read on two offline devices adds up', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 229, 3, id);
  b.read(D, 229, 3, id);
  await sync(world, a); await sync(world, b); await sync(world, a);
  for (const device of [a, b]) assert.deepEqual([seconds(device), device.game.getState().days[D].pages, device.library.getState().books[id].readSeconds], [458, 6, 458]);
});

test('the write that never got an answer is recognised, also after a crash', async () => {
  for (const crash of [false, true]) {
    const { world, a, b, id } = await pair();
    a.read(D, 100, 1, id);
    world.network = (_d, method) => (method === 'PUT' ? 'lost' : 'ok');
    // The first try uses an old version of the document, so it is the second one that lands.
    await sync(world, a); await sync(world, a);
    assert.equal(status(a), 'offline');
    assert.equal(doc(world).progress.game.totalSec, 100);
    world.network = () => 'ok';
    if (crash) { a.crash(); await a.ready; }
    a.read(D, 10, 0, id);
    b.read(D, 5, 0, id);
    await sync(world, b); await sync(world, a); await sync(world, b);
    assert.deepEqual([seconds(a), seconds(b)], [115, 115]);
  }
});

test('a crash after any number of steps neither loses nor repeats', async () => {
  for (let steps = 0; steps < 14; steps++) {
    const { world, a, b, id } = await pair();
    b.read(D, 1000, 0, id);
    await sync(world, b);
    a.read(D, 100, 0, id);
    for (let i = 0; i < 2; i++) await world.step(); // the reading itself reaches the disk
    void a.sync();
    await new Promise(setImmediate);
    for (let i = 0; i < steps; i++) await world.step();
    a.crash(); await a.ready;
    await converge(world);
    assert.deepEqual([seconds(a), seconds(b)], [1100, 1100], `after ${steps} steps`);
  }
});

test('reading goes on while a sync is on its way', async () => {
  const { world, a, b, id } = await pair();
  b.read(D, 1000, 0, id); await sync(world, b);
  a.read(D, 1, 0, id);
  const running = a.sync();
  for (let i = 0; i < 12; i++) { a.read(D, 1, 0, id); await world.step(); }
  await finish(world, running);
  await converge(world);
  assert.equal(seconds(a), 1013);
});

test('a server that was emptied gets everything back and one rolled back loses nothing', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 100, 0, id); await sync(world, a); await sync(world, b);
  const old = world.server.doc;
  a.read(D, 50, 0, id); await sync(world, a); await sync(world, b);
  world.server.doc = undefined;
  a.read(D, 5, 0, id);
  await converge(world);
  assert.deepEqual([seconds(a), seconds(b)], [155, 155]);
  world.server.doc = old; world.server.etag = '"old"';
  await converge(world);
  assert.deepEqual([seconds(a), seconds(b)], [155, 155]);
});

test('damaged or newer documents and wrong tokens stop the sync and change nothing', async () => {
  const { world, a, id } = await pair();
  a.read(D, 100, 0, id); await sync(world, a);
  const good = JSON.parse(world.server.doc);
  for (const [bad, problem] of [
    [{ ...good, version: 2 }, 'newer_version'],
    [{ ...good, progress: { ...good.progress, game: { ...good.progress.game, xp: -1 } } }, 'bad_document'],
    [{}, 'bad_document'], ['not json', 'bad_document'],
  ]) {
    world.server.doc = typeof bad === 'string' ? bad : JSON.stringify(bad);
    world.server.etag = `"${problem}${Math.random()}"`;
    const before = world.server.doc;
    a.read(D, 1, 0, id);
    await sync(world, a); await sync(world, a);
    assert.deepEqual([status(a), a.serverStore.getState().problem], ['error', problem]);
    assert.equal(world.server.doc, before);
  }
  a.tokens.value = 'avido_wrong';
  await sync(world, a);
  assert.equal(status(a), 'unauthorized');
  a.tokens.value = undefined; // for instance, the keystore was reset
  await sync(world, a);
  assert.equal(status(a), 'unauthorized');
  assert.equal(seconds(a), 104);
  world.server.doc = JSON.stringify(good); world.server.etag = '"good"';
  await connect(world, a);
  assert.deepEqual([status(a), seconds(a), doc(world).progress.game.totalSec], ['idle', 104, 104]);
});

test('lost local storage takes the history back instead of deleting it', async () => {
  const { world, a, id } = await pair();
  a.read(D, 100, 0, id); await sync(world, a);
  a.disk.delete('avido.game'); a.crash(); await a.ready;
  assert.equal(seconds(a), 0);
  await sync(world, a);
  assert.deepEqual([seconds(a), doc(world).progress.game.totalSec], [100, 100]);
});

test('a full disk never makes the next sync count twice', async () => {
  const { world, a, b, id } = await pair();
  b.read(D, 1000, 0, id); await sync(world, b);
  a.read(D, 100, 0, id); await world.drain();
  a.diskFull = true;
  await sync(world, a);
  assert.equal(status(a), 'error');
  a.diskFull = false;
  await converge(world);
  assert.deepEqual([seconds(a), seconds(b)], [1100, 1100]);
});

test('a restore replaces the progress on every device', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 100, 0, id); await sync(world, a);
  const copy = plain(a.local.localProgress());
  a.read(D, 500, 0, id);
  a.game.setState({ unlocked: { hour1: 5 } });
  await converge(world);
  b.read(D, 7, 0, id);
  await finish(world, a.import.importProgress(copy));
  await converge(world);
  assert.deepEqual([seconds(a), seconds(b), doc(world).progress.game.unlocked], [107, 107, {}]);
});

test('a deletion reaches the server and the web, but not the originals in an Android folder', async () => {
  const { world, a, b, id } = await pair({ b: { platform: 'android' } });
  const web = world.device();
  await connect(world, web);
  b.library.getState().updateBook(id, { uri: 'content://device1/A.epub', remote: false });
  assert.equal(world.server.files.size, 1);
  a.deleteBook(id);
  await sync(world, a);
  await sync(world, b); await sync(world, web);
  assert.equal(world.server.files.size, 0);
  assert.equal(b.library.getState().books[id].uri, 'content://device1/A.epub');
  assert.equal(web.library.getState().books[id], undefined);
  await sync(world, b);
  assert.equal(world.server.files.size, 0, 'it is not sent again');
  a.addBook('A.epub', 100);
  await sync(world, a); await sync(world, b);
  assert.equal(world.server.files.size, 1);
  assert.equal(doc(world).progress.books.length, 1);
});

test('the page never moves under the reader, and closing the book adopts the other place', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 10, 0, id); await converge(world);
  const block = (device) => device.library.getState().books[id].location.block;
  b.local.setOpenBook(id);
  a.read(D, 10, 0, id); a.read(D, 10, 0, id);
  await sync(world, a); await sync(world, b);
  assert.deepEqual([block(a), block(b)], [3, 1]);
  assert.equal(b.serverStore.getState().elsewhere.location.block, 3);
  assert.equal(seconds(b), 30, 'the numbers do change at once');
  await sync(world, b); await sync(world, a);
  assert.equal(block(a), 3, 'an open book does not send the reader back');
  b.crash(); await b.ready; await world.drain();
  assert.equal(block(b), 3);
  b.local.setOpenBook(id);
  a.read(D, 10, 0, id); await sync(world, a); await sync(world, b);
  b.read(D, 10, 0, id);
  await converge(world);
  assert.deepEqual([block(a), block(b)], [4, 4]);
});

test('disconnecting keeps the data and hides what was only on the server', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 100, 0, id); await sync(world, a); await sync(world, b);
  await finish(world, b.engine.disconnectServer()); await world.drain();
  assert.deepEqual([seconds(b), b.library.getState().books[id].missing, b.tokens.value, status(b)], [100, true, undefined, 'off']);
  await connect(world, b);
  assert.deepEqual([seconds(b), b.library.getState().books[id].remote], [100, true]);
});

test('the token is never stored, sent in a document or exported', async () => {
  const { world, a, b, id } = await pair();
  a.read(D, 100, 0, id);
  await converge(world);
  for (const device of [a, b]) {
    for (const [key, value] of device.disk) assert.ok(!value.includes('avido_secret'), key);
    for (const store of [device.serverStore, device.library, device.game, device.settings]) assert.ok(!JSON.stringify(store.getState()).includes('avido_secret'));
    assert.ok(!JSON.stringify(device.local.localProgress()).includes('avido_secret'));
  }
  assert.ok(world.server.history.every((body) => !body.includes('avido_secret')));
});

test('changes made by the MCP server reach the devices and lose no reading', async () => {
  const world = new World();
  const web = world.device();
  const other = world.device();
  const kept = web.addBook('Kept.epub', 10);
  const gone = web.addBook('Gone.epub', 20);
  const revived = web.addBook('Revived.epub', 30);
  await connect(world, web);
  await connect(world, other);
  web.deleteBook(revived);
  await sync(world, web);
  await sync(world, other);
  web.read(DAYS[0], 100, 1, kept);

  // Same steps as server/src/library.ts: the document changes and `ops` stays.
  const change = doc(world);
  const add = (fileName, size) => {
    const id = sha(`${fileName}:${size}`);
    const addedAt = Math.max(world.now(), (change.deleted[`${fileName}:${size}`] ?? 0) + 1);
    change.progress.books.push({ id, fileName, size, format: 'epub', title: `Title of ${fileName}`, addedAt, progress: 0, maxProgress: 0, readSeconds: 0 });
    world.server.files.set(id, { id, fileName, size, uploadedAt: addedAt });
    return id;
  };
  const added = add('Added.epub', 40);
  add('Revived.epub', 30);
  change.progress.books = change.progress.books.filter((book) => book.fileName !== 'Gone.epub');
  change.deleted['Gone.epub:20'] = world.now();
  world.server.files.delete(gone);
  change.progress.profile.yearlyGoal = 50;
  world.server.doc = JSON.stringify(change);
  world.server.etag = `"v${++world.server.version}"`;

  for (const device of world.devices) device.engine.invalidateFiles();
  await converge(world);
  for (const device of world.devices) {
    const { books } = device.library.getState();
    assert.deepEqual(Object.values(books).map((book) => book.fileName).sort(), ['Added.epub', 'Kept.epub', 'Revived.epub']);
    assert.equal(books[added].title, 'Title of Added.epub');
    assert.equal(books[added].remote, true);
    assert.equal(device.settings.getState().yearlyGoal, 50);
    assert.equal(seconds(device), 100);
  }
  assert.ok(world.server.files.has(sha('Revived.epub:30')), 'the file of a book added again stays');
  assert.ok(!world.server.files.has(gone));
});
