# Ávido launch videos

Narrated landscape films, 1920 × 1080, 30 fps, H.264 and AAC: Spanish (39 s) and English (37 s).
Every screen is a real capture of the app in the language of the film. See
[website assets](../docs/website-assets.md) for the origin of the screenshots and demonstration data.

## Reproduce

Requires Node.js, FFmpeg and a browser available to Hyperframes. From the repository root:

```sh
set -e
for locale in es en; do
  node brag-output/build-composition.cjs "$locale"
  (
    cd brag-output/composition
    DO_NOT_TRACK=1 npx --yes hyperframes@0.8.167 check
    DO_NOT_TRACK=1 npx --yes hyperframes@0.8.167 render --quality delivery --fps 30 --output "../raw-${locale}.mp4"
  )
  # The settled library scene is the poster, and also replaces frame 0 as the idle thumbnail.
  at=$(node -p "require('./brag-output/composition/assets/audio/timing-${locale}.json').cuts[2] + 2.4")
  ffmpeg -v error -y -ss "$at" -i "brag-output/raw-${locale}.mp4" -frames:v 1 -q:v 2 "site/assets/video-poster-${locale}.jpg"
  ffmpeg -v error -y -i "brag-output/raw-${locale}.mp4" -i "site/assets/video-poster-${locale}.jpg" \
    -filter_complex "[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]" -map '[v]' -map 0:a \
    -c:v libx264 -crf 21 -preset slow -pix_fmt yuv420p -c:a aac -b:a 160k -movflags +faststart \
    "site/assets/avido-launch-${locale}.mp4"
done
```

If a duration changes, update it in `scripts/build-site.cjs` and `scripts/test-site.cjs`.

## Sources

- `build-composition.cjs`: copy, layout and motion for both languages.
- `build-audio.py`: joins the lines, lowers the music under the voice and writes the timing that the
  scenes follow. Pass the music track: `python3 brag-output/build-audio.py <track.mp3>`.
- `composition/assets/voice/lines.json`: the script and the ElevenLabs voice IDs.
- `composition/assets/img/`: AI-generated photographs of the opening and closing scenes.
- `composition/assets/screenshots/{es,en}/`: captures used by the films.

## Rights

See [video credits](../site/assets/video-credits.txt).
