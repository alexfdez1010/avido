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

## Hosting

`web/wrangler.jsonc` publishes `web/dist` as static files. `web/_headers` holds the content policy
and cache rules; `web/_redirects` sends the old `/es/` and `/en/` home pages to the app. The privacy
pages keep their addresses because the Play Store listing links to them.

`.github/workflows/web.yml` builds and tests every relevant push to `main`. It deploys only when the
repository has the secret `CLOUDFLARE_API_TOKEN` (permission to edit Workers and the DNS zone) and,
if the token reaches several accounts, `CLOUDFLARE_ACCOUNT_ID`.

The custom domain can only be created when no other DNS record uses that name. Before the first
deploy, remove the `CNAME` that points to GitHub Pages and the custom domain in the Pages settings.

## Limits

- Browsers cannot keep access to a folder: books are added one by one or several at once, and copied.
- No scheduled reminders and no volume keys. Arrows, space and Page Up/Down turn pages.
- The browser may delete the data of a site that is not installed, Safari after seven days without
  use. The app asks for persistent storage; installing it or connecting a server is the safe choice.
- The iPhone has no vibration on web, and keeps the installed app apart from Safari: each has its own books.
- Discover needs a connected server, since Project Gutenberg does not allow requests from other sites.
