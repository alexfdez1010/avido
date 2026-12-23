# Website assets

The launch website uses the application's own icon and licensed typefaces. It
loads its fonts, screenshots, sharing images and videos from this repository;
there is no remote font service. `site/assets/analytics.js` loads Counterscale on the
localized landing pages in production, unless Do Not Track or Global Privacy Control is on.

## Screenshots

`site/assets/screenshots/es/` and `site/assets/screenshots/en/` each contain seven phone
captures: `home`, `library`, `stats`, `stats-details`, `trophies`, `trophies-details` and
`reader`. They also contain two iPad captures for the README, `ipad-library` and `ipad-home`.

They are captures of the web app, which shares its interface with the Android app, taken with
Playwright in Chromium at 405 × 909 and 820 × 1180. The published WebP files are only resized: no
interface or figure was painted or reconstructed. Adjacent JSON files record the commit, viewport,
locale, demonstration data and book sources.

The books are real Project Gutenberg EPUB files with their own text, metadata and covers. The
Spanish shelf only has authors in the public domain in Spain. Check the rules of your country
before reusing a cover.

The history is a representative demonstration: 165 days, a 42-day streak, more than 50 achievements
and a yearly goal of twelve books. It was computed with the app's own quests, levels and achievements
and loaded through a local sync server. The figures illustrate the interface; they are not actual
user results or evidence of habit effectiveness.

## Identity and fonts

`site/assets/icon.png` comes from `assets/images/icon.png`.
Fraunces and Bricolage Grotesque come from the application's installed
`@expo-google-fonts` packages. Their font license texts are included in
`site/assets/fonts/` and apply independently of the project's MIT license.

## Social images

`og-es.png` and `og-en.png` are original 1200 × 630 sharing compositions made from
the existing identity, typefaces and actual Today screenshot. To regenerate them,
use Python with Pillow installed:

```sh
python3 scripts/generate-social-images.py
```

Each image includes provenance metadata. After replacing an image, check its
localized Open Graph alternative text and rerun the website checks.

## Launch videos

The English (37 s) and Spanish (39 s) MP4 files are 1920 × 1080 and narrated. They combine these
screenshots with animated typography, two illustrative photographs and music. The voices are
synthetic, from ElevenLabs, and the photographs are AI-generated; neither shows a real person or
customer. There are no subtitle tracks. The website uses native playback controls without autoplay
or preloading. The README links its poster to the matching website player because GitHub does not
reliably render repository-hosted HTML video elements in Markdown.

The website groups the film and screenshot carousel in the same product showcase.
The carousel supports touch scrolling, previous/next controls and keyboard
navigation; it does not advance automatically.

The videos' music is CC BY 4.0 and the sound effects are CC0. Keep
`site/assets/video-credits.txt` linked beside the player and preserve its credits
when sharing the video. Video source and reproduction notes are in
`brag-output/README.md`.
