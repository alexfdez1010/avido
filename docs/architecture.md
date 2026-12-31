# Architecture

## Layout

```
src/
  app/                Expo Router routes (screens only)
    _layout.tsx       Root stack: fonts, providers, celebrations, notifications
    onboarding.tsx    First-run flow
    (tabs)/           Today, Library, Stats, Trophies, Profile
    discover.tsx      Optional Project Gutenberg catalogue
    reader/[id].tsx   Reader for EPUB/TXT/Markdown (reflowed) and PDF
  components/
    kit/              App design-system primitives (Txt, Tap, Ring, Bar, Cover, Sheet…)
    ui/               gluestack-ui generated components
    home/ reader/ trophies/   Screen-specific components
    celebration.tsx   Queue-driven reward overlay
  game/               Pure gamification rules (levels, quests, achievements)
  hooks/              usePalette, useReadingTracker
  i18n/               Language detection and translation helpers
  lib/                Library scanning, parsing, caching, dates, notifications
  store/              Zustand stores persisted to disk
  theme/              Palettes, reader themes and fonts
plugins/              Expo config plugins (release signing)
tools/                Asset generation scripts (app icons)
```

## Data flow

1. **Library** (`lib/library.ts`) — the user picks a folder through the system picker (Android SAF). The app only uses access granted to the selected folder; broad storage permissions are blocked. Picker failures offer a retry through the system picker. The onboarding step is persisted (`settings.onboardStep`) so a restarted app resumes where it was. The folder is scanned recursively, to a maximum depth of eight subdirectories and excluding hidden directories, for `.epub`, `.pdf`, `.txt`, `.md` and `.markdown` files. Books are stored in `store/library.ts`; new IDs are SHA-256 hashes of file name and size, with SHA-256 URI-based collision handling. These identify metadata, not file contents. Existing URI matches and supported file moves retain their IDs. EPUB metadata (title, author, cover) is loaded in the background.
   - **Discover** (`app/discover.tsx`, `lib/gutenberg.ts`) — queries Project Gutenberg's official OPDS search feed (`/ebooks/search.opds/`, sorted by downloads, `l.<lang>` for the language filter), downloads `/<id>.epub3.images` to the cache, writes it into the books folder as `Author - Title.epub` (works for SAF and file URIs) and rescans. Downloaded Gutenberg ids are kept in `library.downloaded`.
2. **Content** (`lib/content.ts`) — when a book is opened, it is parsed into `BookContent` (chapters made of `Block`s) by `lib/epub.ts` or `lib/plaintext.ts`, then cached as JSON in the app's document directory to avoid reparsing on later opens. EPUB covers and embedded images are extracted locally; remote EPUB images are skipped. This is a reflowed reader, not a complete browser layout engine or DRM implementation. PDFs are rendered directly by `components/reader/pdf-reader.tsx` and, on web, by PDF.js in `pdf-reader.web.tsx`. The web app is described in [pwa.md](pwa.md).
3. **Reader** (`app/reader/[id].tsx`) — renders scrollable blocks with FlashList or a paged view, tracks position per book and reports reading time, pages and chapters through `hooks/use-reading-tracker.ts`. Reading is untimed by default; optional 5/15/30-minute reminders use foreground reader time. Reward time has a separate three-minute inactivity cutoff. See [habit-loop.md](habit-loop.md).
4. **Game** (`store/game.ts`) — turns reading activity into XP, streak updates, quest progress and achievements, and pushes rewards to the celebration queue.

## Persistence

All stores use Zustand `persist` with JSON storage backed by AsyncStorage (`platform/storage.ts`, which splits long values because Android cannot read rows over 2 MB):

| Store | Key | Contents |
| --- | --- | --- |
| `useSettings` | `avido.settings` | Profile, goal, reminders, reader preferences, theme, e-ink mode |
| `useLibrary` | `avido.library` | Folder, books, progress, downloaded Gutenberg IDs |
| `useGame` | `avido.game` | XP, day logs, freezes, finished books, unlocked achievements |
| `useServer` | `avido.server` | Server address, device ID and last sync. Never the token |

Book originals stay in the selected folder; parsed content and extracted assets live separately in the app's document directory. There is no account or analytics integration, and no server run by the project. Discover requests go directly to Project Gutenberg, or through the reader's server on web. Apart from the server token, storage is not encrypted by Ávido, and operating-system backup settings are outside this local-persistence guarantee. See [privacy.md](privacy.md) for network, permission and deletion details.

## Personal server

`server/` is an independent Cloudflare Worker that stores books and one progress document in R2. [self-hosting.md](self-hosting.md) is the reader's guide and [server-protocol.md](server-protocol.md) the contract between server and apps.

`lib/server/` keeps a device in step with it. `auto.ts` decides when to sync and listens to the live connection, `engine.ts` reads, merges and writes with conditional requests, `merge.ts` holds the pure three-way merge, `state.ts` stores what the server already has in the same transaction as the progress, `books.ts` moves files and `token.ts` keeps the token encrypted. `scripts/test-server-sync.cjs` runs simulated devices against failing networks and crashes.

## Theming

- `theme/palette.ts` defines the dark, light and e-ink app palettes plus reader themes. Components read the active palette with `usePalette()` and the page theme with `useReaderTheme()`.
- The page can use one theme while the device is in light mode and another in dark mode (`reader.autoTheme`). On Android, `Uniwind.setTheme` overrides the system mode for the whole app, so the native provider lifts that override while `autoTheme` is on.
- E-ink mode (`useSettings().eink`) switches to a monochrome palette, sets Reanimated to always reduce motion, disables root-stack transitions and celebration effects, and enables reader page turns through side taps. Known Android e-ink manufacturers receive e-ink mode and paged reading as defaults (`store/settings.ts`); the reading layout remains configurable. Hardware-specific refresh behavior is not controlled by the app.

## Progress portability

`lib/progress-backup.ts` defines version 1 of the JSON progress format, validates all imported fields and checks the SHA-256 digest of the serialized payload. It whitelists progress/profile/game data and excludes executable store actions and device-local paths. `lib/progress-transfer.ts` uses the system document and folder pickers, waits for an active scan, persists restored data before reporting success, and remaps finished-book IDs to existing local books. Missing books are retained as placeholders and reattached by filename and size during scanning. Import replaces reading progress rather than merging aggregate statistics, avoiding double counting.

## Reading imperfect books

Many EPUB files are malformed, so `src/lib/` repairs them while it converts them to blocks:
`encoding.ts` (wrong or mixed encodings), `clean-text.ts` (invisible characters, ligatures, entities
escaped twice), `inline-marks.ts` and `line-breaks.ts` (Markdown left by a converter), `styles.ts`
(italics, bold and hidden text that only the style sheet knows) and `html.ts` (lists, tables,
formulas and tags). Code is never repaired, since there every character counts.

- `scripts/lib/broken-epubs.cjs` has a synthetic book for each mistake, with what the reader must show.
  Add the case there before fixing a new one. `node scripts/lib/broken-epubs.cjs <folder>` writes the
  files, to look at them in the app.
- A change in how blocks are made needs a new `CONTENT_VERSION`. Reading places are block numbers, so
  `relocate.ts` finds the same paragraph in the new blocks when a book is opened again.
- Text uses the margins of `useSteadyInsets`. The menu covers the page and must never lay it out again.
