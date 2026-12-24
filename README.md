# 📚 Ávido

### Get hooked on books

**A private reader for Android and the web that makes coming back to a book feel good**

Silicon Valley made a fortune getting us hooked on feeds. Ávido borrows the streaks, rewards and little wins — and puts them to work for your next chapter.

Read a few pages, earn XP and watch your progress grow. Your books and reading history stay with you, with no account, ads or analytics.

[⬇️ Download Android APK](https://github.com/alexfdez1010/avido/releases/latest/download/avido.apk) · [🌐 Open the web app](https://avido.alejandrofernandezcamello.me/) · [🌍 Explore the website · ES / EN](https://alexfdez1010.github.io/avido/) · [🤝 Contribute](CONTRIBUTING.md)

Android & web · Spanish & English · Free & open source · MIT licensed

## 🎬 Meet Ávido in 37 seconds

[![Watch the Ávido launch video in English](site/assets/video-poster-en.jpg)](https://alexfdez1010.github.io/avido/en/#film-heading)

Turn the sound on: it is narrated. [También en español](https://alexfdez1010.github.io/avido/es/#film-heading) · [Voice, music and credits](site/assets/video-credits.txt)

## 👀 Your library, your progress

<p align="center">
  <a href="site/assets/screenshots/en/library.webp"><img src="site/assets/screenshots/en/library.webp" width="30%" alt="Your books, ready to read" /></a>
  <a href="site/assets/screenshots/en/stats.webp"><img src="site/assets/screenshots/en/stats.webp" width="30%" alt="Your reading progress at a glance" /></a>
  <a href="site/assets/screenshots/en/trophies.webp"><img src="site/assets/screenshots/en/trophies.webp" width="30%" alt="Your streak, levels and reading achievements" /></a>
</p>

<p align="center">
  <a href="site/assets/screenshots/en/ipad-library.webp"><img src="site/assets/screenshots/en/ipad-library.webp" width="45%" alt="The library on an iPad, with four covers per row" /></a>
  <a href="site/assets/screenshots/en/ipad-home.webp"><img src="site/assets/screenshots/en/ipad-home.webp" width="45%" alt="Today on an iPad, with the current book, goal and quests" /></a>
</p>

## 🔥 Make the next chapter easier to start

- **Feel every little win** — Earn XP, level up and unlock 172 achievements as you read.
- **Find your own rhythm** — Choose a daily goal, build a streak and let streak freezes cover an occasional missed day.
- **See how far you've come** — Follow your reading activity and work towards your yearly book challenge.
- **Have a reason to return** — Three daily quests and Miga, your little reading companion, add a playful nudge.

## 📖 Make yourself comfortable

- **Bring your bookshelf** — Open EPUB, PDF, TXT and Markdown books from a folder on your device.
- **Make the page yours** — Choose fonts, themes and spacing for reflowable books, or read PDFs page by page.
- **Pick up where you left off** — Your place is saved for each book.
- **Read on e-ink** — A monochrome mode, reduced motion and tap-to-turn pages suit Android e-ink devices.
- **Find your next classic** — Browse and download from Project Gutenberg without leaving the app.

The app follows your device language: Spanish (Spain) or English, with English as the fallback. Bring books without DRM, and check the copyright status of Gutenberg titles where you live.

## ☁️ The same page on every device

Run your own free server on Cloudflare and your books, position, streak and achievements stay the same on your phone, tablet and computer. Turn a page on one and the others follow in a couple of seconds. What you read offline is added when you connect again.

- **It is yours** — The server lives in your Cloudflare account. Nobody else holds your library.
- **It takes one command** — `npm run setup`, or a deploy button. Follow the [server guide](docs/self-hosting.md).
- **One token opens it** — Each device stores it encrypted, and the server only keeps a hash.
- **Your assistant can use it** — Connect Claude, ChatGPT or any MCP client to ask about your reading and add books.

The server is optional on Android. The [web app](https://avido.alejandrofernandezcamello.me/) needs one, and you can install it from the browser.

## 🔒 Keep your reading to yourself

No account to create. No ads between chapters. No analytics recording your reading habits. Your library, progress and preferences are stored on your device, and you can read local books offline. They leave it only if you connect your own server.

Discover needs the internet and connects to Project Gutenberg, through your server in the web app. For details about permissions, local storage and device backups, read the [privacy guide](docs/privacy.md).

Open source under [MIT](LICENSE), so you can see how it works, make it yours and help make it better.

## ⬇️ Three steps to your next book

1. **Download** — On your Android device, tap [Download Android APK](https://github.com/alexfdez1010/avido/releases/latest/download/avido.apk). If your browser asks whether to keep the APK, confirm the download.
2. **Install** — Open `avido.apk` from your downloads. If Android asks, open **Settings**, enable **Allow from this source** for the browser or file app you are using, then return and tap **Install**. You can turn that permission off again afterwards. Labels vary by Android version.
3. **Read** — Open Ávido, choose your books folder and set your daily goal. Open a book, or find a classic in Discover.

No computer or developer tools needed. You can also get the APK from the [latest release page](https://github.com/alexfdez1010/avido/releases/latest).

Ávido only accesses the folder you select with Android’s system picker; it does not request all-files access. If a folder selected by an older version stops working, select it again in Profile → Books folder.

### Updates with Obtainium

[Add to Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium%3A%2F%2Fapp%2F%257B%2522id%2522%253A%2522com.alexfdez.avido%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fgithub.com%252Falexfdez1010%252Favido%2522%252C%2522author%2522%253A%2522alexfdez1010%2522%252C%2522name%2522%253A%2522%25C3%2581vido%2522%252C%2522additionalSettings%2522%253A%2522%257B%255C%2522apkFilterRegEx%255C%2522%253A%255C%2522%255Eavido-%255B0-9%255D%252B%255C%255C%255C%255C.%255B0-9%255D%252B%255C%255C%255C%255C.%255B0-9%255D%252B%255C%255C%255C%255C.apk%2524%255C%2522%257D%2522%257D) to track tagged GitHub releases and receive update notifications. **This link requires the Obtainium app installed on Android. It cannot open the app on a computer.** [Install Obtainium](https://github.com/ImranR98/Obtainium/releases/latest) first. You can also paste `https://github.com/alexfdez1010/avido` into Obtainium and filter APK names with `^avido-[0-9]+\.[0-9]+\.[0-9]+\.apk$` to select the versioned APK. The generic `avido.apk` is the same build and remains available for direct downloads.

Install updates over the existing app. Every release includes `SHA256SUMS.txt`; run `sha256sum avido.apk` (or `shasum -a 256 avido.apk` on macOS) and compare the result with the matching filename in that file. Publication checks the signing certificate against the pinned fingerprint to prevent accidental incompatible updates. See [release signing](docs/releasing.md#signing) for the current signing limitations.

### Back up reading progress

With your own server this happens by itself, and it also keeps daily copies. Without one, in **Profile → Progress backup**, choose **Export progress** and save the JSON outside the app, then use **Import progress** on the destination installation. The copy includes book positions, reading times, daily history, XP, achievements, finished books, name and goals. Import validates its SHA-256 checksum and contents, then asks before replacing current progress.

Book files and folder permissions are not included. Select the books folder again on a new device; books are matched by filename and size. Keep those unchanged. Ambiguous duplicates stay missing until they can be identified. Backups are plain JSON, not encrypted; protect them like your reading history.

## 🛠️ Build it yourself

Use Node.js 22 and npm. For a local Android build, also install JDK 17 and the Android SDK, and connect a device or start an emulator.

```bash
git clone https://github.com/alexfdez1010/avido.git
cd avido
npm ci
npm run android
```

Ávido uses native modules, so Android development requires a development build rather than Expo Go. To restart the development server after installing that build:

```bash
npm start -- --dev-client
```

Run the project checks before submitting changes:

```bash
npm run typecheck
npm run lint
npm test
```

`android/` and `ios/` are generated native projects. Configure native behavior in `app.config.ts` and `plugins/`; do not edit generated files by hand. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and [Android testing](docs/android-testing.md) for device validation.

## 🤝 Help more people fall for reading

Help improve the reader, make e-ink support more reliable, refine translations, fix an accessibility issue or report a book that doesn't render correctly. Small, focused contributions are welcome.

Before starting a large change, [open an issue](https://github.com/alexfdez1010/avido/issues) to discuss it. Please don't attach copyrighted books or private reading data to public reports.

## 🧭 Documentation

- [Contributing](CONTRIBUTING.md) — setup, checks and pull requests.
- [Privacy](docs/privacy.md) — local data, permissions and network connections.
- [Architecture](docs/architecture.md) — project layout, data flow and persistence.
- [Your own server](docs/self-hosting.md) — setup, updates, backups and removal.
- [Server protocol](docs/server-protocol.md) — the API, how progress is merged and why nothing is lost.
- [Web app](docs/pwa.md) — build, hosting and limits.
- [Gamification](docs/gamification.md) — XP, levels, streaks, quests and achievements.
- [Habit design](docs/habit-loop.md) — product intent and the limits of outcome claims.
- [Internationalization](docs/i18n.md) — Spanish and English UI strings.
- [Android testing](docs/android-testing.md) — emulator and device verification.
- [Releasing](docs/releasing.md) — CI builds, versioning and signing.
- [GitHub Pages](docs/github-pages.md) — the bilingual launch website and deployment.

Built with Expo SDK 57, React Native, Expo Router, TypeScript, Zustand, Reanimated, FlashList and gluestack-ui.

## ⚖️ License

Ávido's source code is available under the [MIT license](LICENSE). Dependencies, bundled fonts and books retain their respective licenses and copyright terms.
