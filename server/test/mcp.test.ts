import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Response } from 'miniflare';
import { createState, DAY_MS, type Server, sha256, startServer, uploadBook, utcDay, zip } from './helpers.ts';
import { call, rpc, setPassword, signIn } from './mcp-client.ts';

let server: Server;
let token: string;
const web: Record<string, (() => Response) | undefined> = {};
before(async () => {
  server = await startServer({ upstream: (url) => web[url.href]?.() ?? new Response('no', { status: 404 }) });
  await setPassword(server);
  token = (await signIn(server)).access_token;
});
after(() => server.stop());

const now = Date.now();
const idOf = (name: string, content: string | Uint8Array) => sha256(`${name}:${Buffer.byteLength(content)}`);
const day = (change: object = {}) => ({ sec: 1800, pages: 30, xp: 100, sessions: 2, longest: 1200, newBooks: 0, chapters: 1, quests: [], goalMet: true, hours: { 21: 1800 }, ...change });
const book = (fileName: string, change: object = {}) => ({
  id: sha256(`${fileName}:9`), fileName, size: 9, format: 'txt', title: fileName.replace('.txt', ''), addedAt: now - 30 * DAY_MS, progress: 0, maxProgress: 0, readSeconds: 0, ...change,
});
const document = () => ({
  format: 'avido-sync', version: 1, updatedAt: now, future: 'kept',
  progress: {
    exportedAt: now,
    books: [
      book('Niebla.txt', { author: 'Miguel de Unamuno', firstOpenedAt: now - 5 * DAY_MS, lastOpenedAt: now - 1000, progress: 0.5, maxProgress: 0.5, readSeconds: 3600, totalChars: 300_000,
        bookmarks: [{ id: 'b1', chapter: 1, block: 2, progress: 0.25, excerpt: 'Un pasaje', createdAt: now }] }),
      book('Marianela.txt', { firstOpenedAt: now - 9 * DAY_MS, lastOpenedAt: now - 3 * DAY_MS, finishedAt: now - 2 * DAY_MS, progress: 1, maxProgress: 1, readSeconds: 7200 }),
      book('Nada.txt'),
    ],
    game: {
      xp: 1000, freezes: 1, bestStreak: 2, goalsMet: 2, questsDone: 3, totalSec: 10_800, totalPages: 120, longestSession: 1500,
      days: { [utcDay(-1)]: day(), [utcDay()]: day({ sec: 600, goalMet: false, pages: 10 }), [utcDay(-2)]: day() },
      unlocked: { pages100: now - DAY_MS },
      finished: [{ id: sha256('Marianela.txt:9'), title: 'Marianela', at: now - 2 * DAY_MS, days: 7 }, { id: 'gone', title: 'Borrado', at: Date.UTC(2024, 4, 1), days: 3 }],
      flags: {},
    },
    profile: { name: 'Ana', dailyGoalMin: 20, yearlyGoal: 12, weeklyGoalsEnabled: false, weeklyGoalMin: null },
  },
  deleted: { 'Vuelve.txt:5': now + DAY_MS }, ops: { phone: 'op-1' },
});
type Doc = ReturnType<typeof document>;
const state = async () => (await (await server.request('/v1/state')).json()) as Doc;

beforeEach(async () => {
  const { objects } = await server.bucket.list();
  await server.bucket.delete(objects.map(({ key }) => key).filter((key) => !key.startsWith('auth/')));
  await createState(server, document());
});

const ask = (name: string, args?: object) => call(server, token, name, args);

test('the overview matches the screens of the app', async () => {
  const result = await ask('get_overview');
  assert.equal(result.reader, 'Ana');
  assert.equal(result.today.date, utcDay());
  assert.equal(result.today.minutes, 10);
  assert.equal(result.today.goal_met, false);
  assert.equal(result.today.quests.length, 3);
  assert.deepEqual(result.streak, { current_days: 2, best_days: 2, freezes_left: 1 });
  assert.equal(result.totals.books_finished, 2);
  assert.equal(result.totals.hours_read, 3);
  assert.deepEqual(result.library, { books: 3, reading: 1, unread: 1, finished: 1 });
  assert.equal(result.reading_now[0].title, 'Niebla');
  assert.equal(result.reading_now[0].progress_percent, 50);
  assert.ok(result.reading_now[0].estimated_minutes_left > 0);
  assert.equal(result.next_achievements.length, 3);
});

test('lists, filters and describes books', async () => {
  await uploadBook(server, 'Suelto.txt', 'solo aquí');
  const all = await ask('list_books');
  assert.deepEqual(all.books.map(({ title }: { title: string }) => title), ['Niebla', 'Marianela', 'Nada', 'Suelto']);
  assert.deepEqual((await ask('list_books', { status: 'finished' })).books.map(({ title }: { title: string }) => title), ['Marianela']);
  assert.equal((await ask('list_books', { search: 'UNAMÚNO' })).total, 1);
  assert.equal((await ask('list_books', { limit: 1, offset: 1 })).books[0].title, 'Marianela');
  const detail = await ask('get_book', { book_id: all.books[0].id });
  assert.equal(detail.bookmarks[0].excerpt, 'Un pasaje');
  assert.equal(detail.file_on_server, false);
  assert.match((await ask('get_book', { book_id: 'nope' })).error, /no book/);
});

test('finished books, statistics, history and achievements', async () => {
  const finished = await ask('get_finished_books');
  assert.equal(finished.count, 2);
  assert.deepEqual(finished.books.map((entry: { title: string; in_library: boolean }) => [entry.title, entry.in_library]), [['Marianela', true], ['Borrado', false]]);
  assert.equal((await ask('get_finished_books', { year: 2024 })).count, 1);

  const week = await ask('get_reading_stats', { range: 'week' });
  assert.equal(week.days_with_reading, 3);
  assert.equal(week.pages_read, 70);
  assert.equal(week.per_day.length, 7);
  assert.deepEqual(week.minutes_by_hour, { 21: 90 });
  assert.ok(week.previous_period);
  assert.ok((await ask('get_reading_stats', { range: 'year' })).months.length >= 12);

  assert.deepEqual((await ask('get_reading_history', { from: utcDay(-1) })).days.map(({ minutes }: { minutes: number }) => minutes), [30, 10]);
  assert.match((await ask('get_reading_history', { from: '2026-02-31' })).error, /not a date/);
  assert.match((await ask('get_reading_history', { from: '2020-01-01' })).error, /366/);

  const unlocked = await ask('get_achievements', { filter: 'unlocked' });
  assert.equal(unlocked.achievements.length, 1);
  assert.equal(unlocked.achievements[0].title, 'Base camp');
  const locked = (await ask('get_achievements', { filter: 'locked', collection: 'secret' })).achievements;
  assert.ok(locked.length > 5);
  assert.ok(locked.every((entry: { title?: string; secret_hint?: string }) => !entry.title && entry.secret_hint), 'secrets stay secret');
});

test('days follow the time zone of the reader', async () => {
  const [first, second] = [await ask('get_overview', { time_zone: 'Pacific/Kiritimati' }), await ask('get_overview', { time_zone: 'Pacific/Pago_Pago' })];
  assert.notEqual(first.today.date, second.today.date);
  assert.match((await ask('get_overview', { time_zone: 'Mars/Base' })).error, /time zone/);
});

const epub = (title: string) => zip({
  'META-INF/container.xml': '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>',
  'book.opf': `<package xmlns:dc="x"><metadata><dc:title id="t">${title}</dc:title><dc:creator>Ana &amp; Luis</dc:creator></metadata></package>`,
});

test('a downloaded book reaches the library of the devices with its title', async () => {
  const content = epub('La &#233;poca');
  web['https://books.example/get?id=1'] = () => new Response(null, { status: 302, headers: { Location: 'https://cdn.example/files/mi%20libro.epub' } });
  web['https://cdn.example/files/mi%20libro.epub'] = () => new Response(content, { headers: { 'Content-Length': String(content.length) } });
  const { book: added } = await ask('add_book_from_url', { url: 'https://books.example/get?id=1' });
  assert.deepEqual(added, { id: idOf('mi libro.epub', content), title: 'La época', author: 'Ana & Luis', file_name: 'mi libro.epub' });
  const doc = await state();
  const saved = doc.progress.books.at(-1);
  assert.equal(saved?.title, 'La época');
  assert.equal(saved?.id, added.id);
  assert.equal(doc.future, 'kept');
  assert.deepEqual(doc.ops, { phone: 'op-1' });
  assert.equal(doc.progress.books.length, 4);

  assert.match((await ask('add_book_from_url', { url: 'https://books.example/get?id=1' })).result, /already/);
  assert.equal((await state()).progress.books.length, 4);
});

test('refuses downloads that are not books or lead somewhere private', async () => {
  web['https://books.example/page.epub'] = () => new Response('<!doctype html><p>Sign in', { headers: { 'Content-Type': 'text/html' } });
  web['https://books.example/page'] = () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
  web['https://books.example/in'] = () => new Response(null, { status: 302, headers: { Location: 'https://169.254.169.254/x.epub' } });
  assert.match((await ask('add_book_from_url', { url: 'https://books.example/page.epub' })).error, /not a valid/);
  assert.match((await ask('add_book_from_url', { url: 'https://books.example/page' })).error, /does not look like/);
  for (const url of ['https://books.example/in', 'http://books.example/a.epub', 'https://localhost/a.epub', 'https://10.0.0.1/a.epub', 'https://[::1]/a.epub', 'https://books.example:81/a.epub', 'https://u:p@books.example/a.epub', 'https://nas.local/a.epub']) {
    assert.match((await ask('add_book_from_url', { url })).error, /Only public/, url);
  }
  assert.equal((await server.bucket.list({ prefix: 'books/' })).objects.length, 0);
});

test('adds texts and small files, and brings back a deleted book', async () => {
  const { book: note } = await ask('add_text_as_book', { title: 'Ideas: 1/2', author: 'Ana', text: '# Uno\nHola' });
  assert.equal(note.file_name, 'Ana - Ideas 1 2.md');
  assert.equal(note.title, 'Ideas: 1/2');
  assert.match((await ask('add_book_file', { file_name: 'a.pdf', content_base64: 'aG9sYQ==' })).error, /not a valid/);
  assert.match((await ask('add_book_file', { file_name: 'a.txt', content_base64: '%%%%' })).error, /base64/);

  await ask('add_book_file', { file_name: 'Vuelve.txt', content_base64: Buffer.from('hola!').toString('base64') });
  const doc = await state();
  const again = doc.progress.books.find(({ fileName }) => fileName === 'Vuelve.txt');
  assert.ok(again && again.addedAt > doc.deleted['Vuelve.txt:5'], 'newer than its deletion, or the devices would drop it');
});

test('finds and adds free books', async () => {
  const content = epub('Whatever');
  web['https://www.gutenberg.org/ebooks/search.opds/?sort_order=downloads&query=quijote%20l.es'] = () => new Response(
    '<feed><link rel="next" href="x"/><entry><title>Sort</title><id>x</id></entry><entry><id>https://www.gutenberg.org/ebooks/2000.opds</id><title>Don Quijote (Spanish)</title><content type="text">Miguel de Cervantes</content></entry></feed>');
  web['https://www.gutenberg.org/ebooks/2000.opds'] = () => new Response('<feed><title>Don Quijote by Miguel de Cervantes</title></feed>');
  web['https://www.gutenberg.org/ebooks/2000.epub3.images'] = () => new Response(content);
  assert.deepEqual(await ask('search_free_books', { query: 'quijote', language: 'es' }), { books: [{ gutenberg_id: 2000, title: 'Don Quijote', author: 'Miguel de Cervantes' }], more_pages: true });
  const { book: added } = await ask('add_free_book', { gutenberg_id: 2000 });
  assert.equal(added.file_name, 'Miguel de Cervantes - Don Quijote.epub');
  assert.match((await ask('add_free_book', { gutenberg_id: 5 })).error, /Gutenberg/);
});

test('deletes a book everywhere and keeps its history', async () => {
  await uploadBook(server, 'Marianela.txt', '123456789');
  const id = sha256('Marianela.txt:9');
  assert.equal((await ask('delete_book', { book_id: id })).title, 'Marianela');
  const doc = await state();
  assert.ok((doc.deleted as Record<string, number>)['Marianela.txt:9']);
  assert.equal(doc.progress.books.length, 2);
  assert.equal(doc.progress.game.finished.length, 2);
  assert.equal(await server.bucket.head(`books/${id}`), null);
  assert.match((await ask('delete_book', { book_id: id })).error, /no book/);
});

test('changes only the goals given', async () => {
  assert.deepEqual((await ask('set_goals', { yearly_books: 30 })).goals, { daily_minutes: 20, yearly_books: 30 });
  assert.deepEqual((await ask('set_goals', { weekday_minutes: [10, 20, 30, 40, 50, 60, 70] })).goals.weekday_minutes, [10, 20, 30, 40, 50, 60, 70]);
  assert.deepEqual((await state()).progress.profile.weeklyGoalMin, [70, 10, 20, 30, 40, 50, 60], 'stored from Sunday');
  assert.equal((await ask('set_goals', { daily_minutes: 45 })).goals.weekday_minutes, undefined);
  assert.match((await ask('set_goals', {})).error, /at least one/);
  assert.match((await ask('set_goals', { daily_minutes: 4 })).error, /from 5 to 180/);
  assert.match((await ask('set_goals', { extra: 1 })).error, /no argument/);
  assert.ok(await server.bucket.head(`history/${utcDay()}.json`), 'the day has its copy');
});

test('several changes at once are all kept', async () => {
  await Promise.all(['uno', 'dos', 'tres'].map((text) => ask('add_text_as_book', { title: text, text })));
  assert.equal((await state()).progress.books.length, 6);
});

test('never writes over a document it does not understand, and works without one', async () => {
  await server.bucket.put('state.json', JSON.stringify({ ...document(), version: 2 }));
  assert.match((await ask('set_goals', { yearly_books: 5 })).error, /newer version/);
  assert.equal((await state()).version, 2);
  await server.bucket.delete('state.json');
  assert.match((await ask('get_overview')).error, /no reading progress/);
  await ask('add_text_as_book', { title: 'Solo', text: 'hola' });
  assert.equal((await ask('list_books')).books[0].title, 'Solo');
});

const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
const read = async (response: Awaited<ReturnType<typeof rpc>>) => (await response.json()) as { id: unknown; result?: Record<string, unknown>; error?: { code: number; data?: unknown } };

test('talks to clients that begin with initialize', async () => {
  const init = await rpc(server, token, { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(init.headers.get('Mcp-Session-Id'), null);
  assert.equal((await read(init)).result?.protocolVersion, '2025-06-18');
  assert.equal((await rpc(server, token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  const { result } = await read(await rpc(server, token, { jsonrpc: '2.0', id: 'x', method: 'tools/list' }, { 'MCP-Protocol-Version': '2025-06-18' }));
  const tools = result?.tools as { name: string; inputSchema: { type: string }; run?: unknown }[];
  assert.equal(tools.length, 15);
  assert.ok(tools.every(({ inputSchema, run }) => inputSchema.type === 'object' && run === undefined));
  assert.equal(result?.resultType, undefined);
});

test('talks to clients of the current version and checks their headers', async () => {
  const modern = (method: string, params: object, headers: Record<string, string> = {}) =>
    rpc(server, token, { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } }, { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...headers });
  const discover = (await read(await modern('server/discover', {}))).result;
  assert.equal(discover?.resultType, 'complete');
  assert.ok((discover?.supportedVersions as string[]).includes('2026-07-28'));
  assert.equal((await read(await modern('tools/list', {}))).result?.cacheScope, 'public');
  const called = await read(await modern('tools/call', { name: 'get_overview', arguments: {} }, { 'Mcp-Name': 'get_overview' }));
  assert.equal(called.result?.resultType, 'complete');

  const wrong = await modern('tools/call', { name: 'get_overview' }, { 'Mcp-Name': 'delete_book' });
  assert.equal(wrong.status, 400);
  assert.equal((await read(wrong)).error?.code, -32020);
  const unknown = await modern('nope', {});
  assert.equal(unknown.status, 404);
  assert.equal((await read(unknown)).error?.code, -32601);
  const future = await rpc(server, token, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } });
  assert.equal(future.status, 400);
  assert.equal((await read(future)).error?.code, -32022);
});

test('refuses what is not a valid request', async () => {
  assert.equal((await read(await rpc(server, token, []))).error?.code, -32600);
  assert.equal((await read(await rpc(server, token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'constructor' } }))).error?.code, -32602);
  assert.equal((await rpc(server, token, { jsonrpc: '2.0', id: 1, method: 'ping' }, { Origin: 'http://evil.example' })).status, 403);
  for (const method of ['GET', 'DELETE']) {
    assert.equal((await server.request('/mcp', { method, headers: { Authorization: `Bearer ${token}` } })).status, 405);
  }
});
