# Web app

The same code as the Android app, exported for the browser and installable as a PWA. It keeps books
and progress on the device and can sync with a personal server ([self-hosting.md](self-hosting.md)).

## Build and run

```bash
npm run web:pdfjs && npx expo start --web   # development, without service worker
npm run web:build                           # production build in web/dist
cd web && npx wrangler dev                  # serves web/dist with its real headers
node --test scripts/test-pwa.cjs            # checks; also covers web/dist when it exists
```

`scripts/build-pwa.cjs` exports the app, copies PDF.js, copies the privacy pages from `site/`, adds
the hosting files and writes the service worker with the list of files of that build.

## How it fits together

- **Screen height**: `public/index.html` uses `100vh` in apps installed on iOS and iPadOS, where
  `100dvh` ends a status bar too early. Browsers do not show the difference, only installed apps.
- **Tablets**: the widths are in `src/platform/layout.ts`. Screens grow up to `APP_MAX_WIDTH` and show
  more columns from `WIDE` on. Sheets and forms stay narrow.
- `src/platform/` holds what the browser lacks. `web-aliases.cjs` lists the native modules that
  Metro replaces on web, so screens and stores are shared and import the usual packages.
- **Storage** is one IndexedDB database: files, their index and the persisted stores. Files are
  indexed in memory at start, because the native file API is synchronous. `AsyncStorage.multiSet`
  is a single transaction. What a closing page had not finished writing waits in localStorage
  for the next launch. The server token lives encrypted in a database of its own.
- **One tab at a time** uses the storage. Opening the app in another tab makes the first one save
  and show `/paused`, with a button to go back to using it there.
- **PDF** files are drawn by PDF.js, which is loaded only when one is opened. It runs without
  WebAssembly so that the content policy can stay at `script-src 'self'`.
- **Service worker** (`web/sw.js`): installs a whole build or nothing. A new build downloads in the
  background and takes over at the next launch, so files of two builds never mix. Requests to
  other origins, which include every server, are left to the browser.
- **Wide screens** centre the interface in a column (`src/platform/layout.ts`).
- **Computers** get their own layout in the same page and build: a sidebar instead of the tab bar,
  screens in two columns, more covers per row and sheets as centred windows. `useDesktop` in
  `src/platform/desktop.web.ts` turns it on from 1024 px when the main pointer is a mouse or
  trackpad, so tablets held sideways keep the touch layout. It is always off on native.
- **The reader on computers** keeps its bars on screen (`desktop-bars.tsx`) and opens contents, search
  and settings in panels next to the text (`side-panel.tsx`), so reading time keeps counting. With
  pages, a window with room shows two at a time. Text can be selected, and a click does nothing else.
  `src/platform/reader-input.web.ts` has the wheel, full screen and the keys: `T` contents, `/` or
  `Ctrl+F` search, `B` bookmark, `S` settings, `F` full screen, `+` and `-` text size or zoom, `Esc`
  closes the panel. Arrows, space and page keys turn pages from `modules/volume-keys`.

## Hosting

`web/wrangler.jsonc` publishes `web/dist` as static files. `web/_headers` holds the content policy
and cache rules; `web/_redirects` sends the old `/es/` and `/en/` home pages to the app. The privacy
pages keep their addresses because the Play Store listing links to them.

Cloudflare deploys every push to `main` through Workers Builds, which is linked to this repository,
so GitHub keeps no Cloudflare token. Each Worker has its own settings in **Workers & Pages > Settings
> Build**, with builds for other branches turned off:

| Setting | `avido-web` | `avido-server` (the maintainer's) |
| --- | --- | --- |
| Root directory | `/` | `server` |
| Build command | `npm run web:build && node --test scripts/test-pwa.cjs` | `npm run typecheck && npm test` |
| Deploy command | `npx wrangler@4.177.0 deploy -c web/wrangler.jsonc` | `npx wrangler deploy -c wrangler.maintainer.jsonc` |
| Watch paths | `src/*`, `assets/*`, `modules/*`, `public/*`, `web/*`, `site/*`, `scripts/*`, `app.config.ts`, `metro.config.js`, `babel.config.js`, `package.json`, `package-lock.json` | `server/*` |

The custom domain can only be created when no other DNS record uses that name. Before the first
deploy, remove the `CNAME` that points to GitHub Pages and the custom domain in the Pages settings.

## Limits

- Browsers cannot keep access to a folder: books are added one by one or several at once, and copied.
- No scheduled reminders and no volume keys. Arrows, space and Page Up/Down turn pages.
- The browser may delete the data of a site that is not installed, Safari after seven days without
  use. The app asks for persistent storage; installing it or connecting a server is the safe choice.
- The iPhone has no vibration on web, and keeps the installed app apart from Safari: each has its own books.
- Discover needs a connected server, since Project Gutenberg does not allow requests from other sites.
