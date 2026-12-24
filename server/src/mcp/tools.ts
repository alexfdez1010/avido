import { addBook, addDownload, type Added, safeName } from '../add';
import { allBooks, bookId, removeBookFiles, type ServerBook } from '../books';
import { downloadFreeBook, findFreeBook, searchCatalog } from '../catalog';
import { cleanFileName, download } from '../download';
import type { Env } from '../env';
import { type Book, gameIn } from '../game';
import { ApiError } from '../http';
import { bookKey, changeLibrary, readLibrary, ToolError } from '../library';
import { notify } from '../live';
import { type Access, authStore, UPLOAD_MS } from '../oauth/store';
import { UPLOAD_PATH } from '../uploads';
import { type Input, type InputSchema, type Property } from './schema';
import { type AchievementFilter, achievements, bookDetail, bookView, Clock, finishedBooks, goalsOf, overview, readingHistory, readingStats, statusOf, type View } from './views';

export type ToolContext = { env: Env; ctx: ExecutionContext; origin: string; access: Access };

type Tool = {
  title: string;
  description: string;
  inputSchema: InputSchema;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: boolean };
  run(input: Input, context: ToolContext): Promise<object>;
};

const READ = { readOnlyHint: true, openWorldHint: false };
const ADD = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const TIME_ZONE: Property = { type: 'string', maxLength: 60, description: 'IANA time zone of the reader, such as Europe/Madrid. By default, the one they had when they connected.' };
const BOOK_ID: Property = { type: 'string', minLength: 1, maxLength: 128, description: 'The id of the book, from list_books.' };
const TITLE: Property = { type: 'string', maxLength: 300, description: 'Title to show. By default, the one inside the file or its name.' };
const AUTHOR: Property = { type: 'string', maxLength: 300, description: 'Author to show. By default, the one inside the file.' };
const DAY = '^\\d{4}-\\d{2}-\\d{2}$';

const object = (properties: Record<string, Property>, ...required: string[]): InputSchema =>
  ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });

async function viewOf({ env, access }: ToolContext, input: Input): Promise<View> {
  const library = await readLibrary(env);
  if (!library) throw new ToolError('There is no reading progress yet. It appears after the reader connects a device in Ávido, under You.');
  return { doc: library.doc, game: gameIn(access.language), clock: new Clock((input.time_zone as string | undefined) ?? access.timeZone) };
}

const filesOf = async (env: Env) => new Map((await Array.fromAsync(allBooks(env.BUCKET))).map((file) => [bookKey(file), file]));

const plain = (text = '') => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const ORDER: Record<string, (a: Book, b: Book) => number> = {
  recent: (a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt,
  added: (a, b) => b.addedAt - a.addedAt,
  title: (a, b) => a.title.localeCompare(b.title),
  author: (a, b) => (a.author ?? '\uffff').localeCompare(b.author ?? '\uffff') || a.title.localeCompare(b.title),
  progress: (a, b) => b.progress - a.progress,
};

/** Files that no device has listed yet, for instance when none has synced. */
const looseFile = ({ id, fileName, size, uploadedAt }: ServerBook) =>
  ({ id, title: fileName.replace(/\.[^.]+$/, ''), status: 'new', file_name: fileName, size_mb: Math.round((size / 1024 / 1024) * 100) / 100, added_at: new Date(uploadedAt).toISOString(), file_on_server: true });

const added = ({ id, title, author, fileName, alreadyThere }: Added) =>
  ({ result: alreadyThere ? 'It was already in the library.' : 'Added to the library of every device.', book: { id, title, author, file_name: fileName } });

export const TOOLS: Record<string, Tool> = {
  get_overview: {
    title: 'Reading overview',
    description: "The reader's current situation, as on the home screen of the app: today's reading, goal and quests, streak, level, books finished this year against the goal, totals, books being read and the closest achievements. Start here for general questions.",
    inputSchema: object({ time_zone: TIME_ZONE }),
    annotations: READ,
    run: async (input, context) => overview(await viewOf(context, input)),
  },
  list_books: {
    title: 'List books',
    description: 'Books in the library with their status, progress, reading time and estimated time left. Filter by status or by text in the title or author.',
    inputSchema: object({
      status: { type: 'string', enum: ['all', 'reading', 'new', 'finished'], default: 'all', description: 'new means never opened.' },
      search: { type: 'string', maxLength: 200, description: 'Text in the title, author or file name. Ignores case and accents.' },
      sort: { type: 'string', enum: Object.keys(ORDER), default: 'recent', description: 'recent puts the last opened first.' },
      limit: { type: 'integer', minimum: 1, maximum: 200, default: 50, description: 'How many books to return.' },
      offset: { type: 'integer', minimum: 0, maximum: 100_000, default: 0, description: 'How many books to skip, to see more.' },
      time_zone: TIME_ZONE,
    }),
    annotations: READ,
    async run(input, context) {
      const files = await filesOf(context.env);
      const wanted = plain((input.search as string | undefined)?.trim());
      const matches = (...texts: (string | undefined)[]) => !wanted || texts.some((text) => plain(text).includes(wanted));
      const [offset, limit] = [input.offset as number, input.limit as number];
      const hasProgress = !!(await context.env.BUCKET.head('state.json'));
      const view = hasProgress ? await viewOf(context, input) : undefined;
      const books = view?.doc.progress.books ?? [];
      const known = new Set(books.map(bookKey));
      const listed = books
        .filter((book) => (input.status === 'all' || statusOf(book) === input.status) && matches(book.title, book.author, book.fileName))
        .sort(ORDER[input.sort as string])
        .map((book) => view && bookView(view, book, files));
      const loose = input.status === 'all' || input.status === 'new'
        ? [...files.values()].filter((file) => !known.has(bookKey(file)) && view?.doc.deleted[bookKey(file)] === undefined && matches(file.fileName)).map(looseFile)
        : [];
      const all = [...listed, ...loose];
      return { total: all.length, offset, books: all.slice(offset, offset + limit) };
    },
  },
  get_book: {
    title: 'Book details',
    description: 'Everything about one book: progress, reading time, dates, size and its bookmarks with their text.',
    inputSchema: object({ book_id: BOOK_ID, time_zone: TIME_ZONE }, 'book_id'),
    annotations: READ,
    async run(input, context) {
      const view = await viewOf(context, input);
      const book = view.doc.progress.books.find(({ id }) => id === input.book_id);
      if (!book) throw new ToolError('There is no book with that id. Use list_books to find it.');
      return bookDetail(view, book, await filesOf(context.env));
    },
  },
  get_finished_books: {
    title: 'Finished books',
    description: 'Books the reader has finished, newest first, with the date and the days each took, plus how many per year. Includes books deleted since.',
    inputSchema: object({ year: { type: 'integer', minimum: 1970, maximum: 9999, description: 'Only this year. By default, all of them.' }, time_zone: TIME_ZONE }),
    annotations: READ,
    run: async (input, context) => finishedBooks(await viewOf(context, input), input.year as number | undefined),
  },
  get_reading_stats: {
    title: 'Reading statistics',
    description: 'Statistics of a period, as on the statistics screen: time, pages, sessions, speed, reading by weekday and hour, and evolution. A week or a month is also compared with the previous one.',
    inputSchema: object({
      range: { type: 'string', enum: ['week', 'month', 'year', 'all'], default: 'month', description: 'The last 7 days, 30 days, 12 months or everything.' },
      time_zone: TIME_ZONE,
    }),
    annotations: READ,
    run: async (input, context) => readingStats(await viewOf(context, input), input.range as 'week'),
  },
  get_reading_history: {
    title: 'Reading day by day',
    description: 'What was read each day between two dates: minutes, pages, sessions, XP, and whether the goal was met. By default, the last 30 days. At most 366 days at a time.',
    inputSchema: object({
      from: { type: 'string', pattern: DAY, description: 'First day, as YYYY-MM-DD.' },
      to: { type: 'string', pattern: DAY, description: 'Last day, as YYYY-MM-DD. By default, today.' },
      time_zone: TIME_ZONE,
    }),
    annotations: READ,
    run: async (input, context) => readingHistory(await viewOf(context, input), input.from as string | undefined, input.to as string | undefined),
  },
  get_achievements: {
    title: 'Achievements',
    description: 'Achievements of the reader and how close the locked ones are. Secret ones only show a hint until they are unlocked.',
    inputSchema: object({
      filter: { type: 'string', enum: ['next', 'unlocked', 'locked', 'all'], default: 'next', description: 'next gives the closest ones to unlock.' },
      collection: { type: 'string', enum: gameIn('en').COLLECTIONS.map(({ id }) => id), description: 'Only this collection.' },
      time_zone: TIME_ZONE,
    }),
    annotations: READ,
    run: async (input, context) => achievements(await viewOf(context, input), input.filter as AchievementFilter, input.collection as string | undefined),
  },
  create_upload_link: {
    title: 'Create an upload link',
    description: `The best way to add files from the reader's computer or phone, of up to 95 MB each. Returns a temporary link that only adds books. With a shell, upload each file with the command given. Otherwise, give upload_page to the reader to open in a browser and choose the files.`,
    inputSchema: object({}),
    annotations: { ...ADD, idempotentHint: false },
    async run(_input, { env, origin, access }) {
      const page = `${origin}${UPLOAD_PATH}${await authStore(env).createUpload(access.grant)}`;
      return {
        upload_page: page,
        command: `curl --fail-with-body -T "book.epub" "${page}/"`,
        command_note: 'Replace book.epub with the path of the file, and keep the final slash: curl adds the file name after it.',
        formats: ['epub', 'pdf', 'txt', 'md'],
        expires_in_minutes: UPLOAD_MS / 60_000,
      };
    },
  },
  add_book_from_url: {
    title: 'Add a book from an address',
    description: 'Downloads an EPUB, PDF, TXT or Markdown file from a public https address and adds it to the library. The address must be the file itself, not a page about it.',
    inputSchema: object({
      url: { type: 'string', minLength: 10, maxLength: 2000, description: 'Public https address of the file.' },
      file_name: { type: 'string', maxLength: 200, description: 'File name with its extension, only if the address does not show it.' },
      title: TITLE,
      author: AUTHOR,
    }, 'url'),
    annotations: { ...ADD, openWorldHint: true },
    async run(input, { env, ctx }) {
      const { response, fileName } = await download(input.url as string, input.file_name as string | undefined);
      return added(await addDownload(env, ctx, fileName, response, input));
    },
  },
  add_text_as_book: {
    title: 'Add a text as a book',
    description: 'Saves a text, such as an article or notes, as a book to read in Ávido. Markdown headings become chapters.',
    inputSchema: object({
      title: { type: 'string', minLength: 1, maxLength: 200, description: 'Title of the book.' },
      author: { type: 'string', maxLength: 200, description: 'Author, if there is one.' },
      text: { type: 'string', minLength: 1, maxLength: 5_000_000, description: 'The whole text.' },
      format: { type: 'string', enum: ['md', 'txt'], default: 'md', description: 'md for Markdown, txt for plain text.' },
    }, 'title', 'text'),
    annotations: ADD,
    async run(input, { env, ctx }) {
      const [title, author] = [safeName(input.title as string), safeName((input.author as string | undefined) ?? '')];
      if (!title) throw new ToolError('The title needs letters or numbers.');
      const bytes = new TextEncoder().encode(input.text as string);
      return added(await addBook(env, ctx, `${author ? `${author} - ` : ''}${title}.${input.format}`, bytes, bytes.byteLength, input));
    },
  },
  add_book_file: {
    title: 'Add a small file',
    description: 'Adds a file whose bytes you already have, encoded in base64, of up to 10 MB. For files on a computer, create_upload_link is better: never type base64 by hand.',
    inputSchema: object({
      file_name: { type: 'string', minLength: 3, maxLength: 200, description: 'File name with its extension: epub, pdf, txt or md.' },
      content_base64: { type: 'string', minLength: 4, maxLength: 14_000_000, description: 'The bytes of the file in base64.' },
      title: TITLE,
      author: AUTHOR,
    }, 'file_name', 'content_base64'),
    annotations: ADD,
    async run(input, { env, ctx }) {
      let bytes: Uint8Array;
      try {
        bytes = Uint8Array.from(atob(input.content_base64 as string), (char) => char.charCodeAt(0));
      } catch {
        throw new ToolError('content_base64 is not valid base64.');
      }
      const fileName = cleanFileName(input.file_name as string);
      if (!fileName) throw new ApiError('invalid');
      return added(await addBook(env, ctx, fileName, bytes, bytes.byteLength, input));
    },
  },
  search_free_books: {
    title: 'Search free books',
    description: 'Searches Project Gutenberg, a library of free classics, by title or author. The most downloaded come first. Add one with add_free_book.',
    inputSchema: object({
      query: { type: 'string', maxLength: 200, default: '', description: 'Title, author or both. Empty for the most popular.' },
      language: { type: 'string', pattern: '^[a-z]{2,3}$', description: 'Language code of the books, such as es or en.' },
      page: { type: 'integer', minimum: 1, maximum: 100, default: 1, description: 'Each page has 25 books.' },
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
    async run(input) {
      const { books, more } = await searchCatalog(input.query as string, input.language as string | undefined, input.page as number);
      return { books: books.map(({ id, title, author }) => ({ gutenberg_id: id, title, author })), more_pages: more };
    },
  },
  add_free_book: {
    title: 'Add a free book',
    description: 'Adds a Project Gutenberg book to the library, by the gutenberg_id that search_free_books gives.',
    inputSchema: object({ gutenberg_id: { type: 'integer', minimum: 1, maximum: 9_999_999, description: 'Number of the book in Project Gutenberg.' } }, 'gutenberg_id'),
    annotations: { ...ADD, openWorldHint: true },
    async run(input, { env, ctx }) {
      try {
        const { id, title, author } = await findFreeBook(input.gutenberg_id as number);
        const fileName = `${author ? `${safeName(author)} - ` : ''}${safeName(title) || id}.epub`;
        return added(await addDownload(env, ctx, fileName, await downloadFreeBook(id), { title, author }));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'upstream') throw new ToolError('Project Gutenberg did not give that book. It may not exist, or not as an EPUB.');
        throw error;
      }
    },
  },
  delete_book: {
    title: 'Delete a book',
    description: 'Deletes a book from the server and from every device, with its position and bookmarks. Statistics and finished books stay. It cannot be undone, so confirm the title with the reader first.',
    inputSchema: object({ book_id: BOOK_ID }, 'book_id'),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    async run(input, { env, ctx }) {
      let book: { title: string; fileName: string; size: number } | undefined;
      const doc = await changeLibrary(env, ctx, ({ progress, deleted }) => {
        const at = progress.books.findIndex(({ id }) => id === input.book_id);
        const [found] = at < 0 ? [] : progress.books.splice(at, 1);
        if (!found) return false;
        book = found;
        deleted[bookKey(found)] = Math.max(Date.now(), found.addedAt);
        return true;
      });
      if (!book) {
        // A file that no device has listed. Its mark keeps the devices from uploading it again.
        const file = [...(await filesOf(env)).values()].find(({ id }) => id === input.book_id);
        if (!file || doc?.progress.books.some((other) => bookKey(other) === bookKey(file))) throw new ToolError('There is no book with that id. Use list_books to find it.');
        book = { ...file, title: file.fileName };
        await changeLibrary(env, ctx, ({ deleted }) => {
          deleted[bookKey(file)] = Date.now();
          return true;
        });
      }
      await removeBookFiles(env, await bookId(book.fileName, book.size));
      ctx.waitUntil(notify(env, { type: 'books' }));
      return { result: 'Deleted from the server. Each device removes it when it syncs.', title: book.title };
    },
  },
  set_goals: {
    title: 'Change the reading goals',
    description: 'Changes the daily goal, the goal of each weekday or the books to finish in a year. Only what you give changes. A daily goal replaces the goals by weekday.',
    inputSchema: object({
      daily_minutes: { type: 'integer', minimum: 5, maximum: 180, description: 'Minutes to read every day.' },
      weekday_minutes: { type: 'array', items: { type: 'integer', minimum: 5, maximum: 180 }, minItems: 7, maxItems: 7, description: 'Minutes for each day of the week, from Monday to Sunday.' },
      yearly_books: { type: 'integer', minimum: 1, maximum: 200, description: 'Books to finish in a year.' },
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    async run(input, { env, ctx }) {
      const [daily, week, yearly] = [input.daily_minutes, input.weekday_minutes, input.yearly_books] as [number?, number[]?, number?];
      if (daily === undefined && !week && yearly === undefined) throw new ToolError('Give at least one goal.');
      if (daily !== undefined && week) throw new ToolError('Give daily_minutes or weekday_minutes, not both.');
      const doc = await changeLibrary(env, ctx, ({ progress: { profile } }) => {
        if (daily !== undefined) Object.assign(profile, { dailyGoalMin: daily, weeklyGoalsEnabled: false });
        if (week) Object.assign(profile, { weeklyGoalsEnabled: true, weeklyGoalMin: [week[6], ...week.slice(0, 6)] });
        if (yearly !== undefined) profile.yearlyGoal = yearly;
        return true;
      });
      if (!doc) throw new ToolError('There is no reading progress yet. The reader has to connect a device in Ávido first.');
      return { result: 'Saved. The devices update when they sync.', goals: goalsOf(doc.progress.profile) };
    },
  },
};

/** What to tell the assistant about a failure it can explain to the reader. */
export function explain(error: unknown): string | undefined {
  if (error instanceof ToolError) return error.message;
  if (!(error instanceof ApiError)) return undefined;
  switch (error.code) {
    case 'invalid': return 'That is not a valid EPUB, PDF, TXT or Markdown file, or its name has no such extension.';
    case 'too_large': return 'The file is too large. The limit is 95 MB with an upload link, and 40 MB for addresses that do not say their size.';
    case 'upstream': return 'The other site did not answer as expected. Try again later.';
    case 'not_found': return 'It was not found.';
    default: return undefined;
  }
}
