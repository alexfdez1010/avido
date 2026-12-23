const fs = require('node:fs');
const path = require('node:path');
const lang = process.argv[2] || 'es';
if (!['es', 'en'].includes(lang)) throw new Error('Expected es or en');
const assets = path.join(__dirname, 'composition/assets');
// The narration sets the pace: build-audio.py writes when each line starts.
const { voice, cuts, total } = JSON.parse(fs.readFileSync(path.join(assets, `audio/timing-${lang}.json`), 'utf8'));

const copy = {
  es: {
    hook: ['Ellos ganan', 'con tu scroll'],
    trick: ['El mismo truco', 'Ahora ganas tú'],
    library: ['Tus libros,', 'a mano'],
    reader: ['Lee', 'a tu manera'],
    progress: ['Cada página', 'cuenta'],
    sync: ['Sigue donde', 'lo dejaste'],
    facts: ['Sin anuncios', 'Sin cuenta', 'Código abierto'],
    outro: 'Tu próximo vicio se lee',
    cta: 'Gratis para Android y web',
  },
  en: {
    hook: ['They profit', 'from your scroll'],
    trick: ['Same tricks', 'You win now'],
    library: ['All your books', 'within reach'],
    reader: ['Read', 'your way'],
    progress: ['Every page', 'counts'],
    sync: ['Same page', 'every screen'],
    facts: ['No ads', 'No account', 'Open source'],
    outro: 'Your next obsession has pages',
    cta: 'Free for Android and web',
  },
}[lang];

const shot = (name) => {
  const file = `screenshots/${lang}/${name}.webp`;
  if (!fs.existsSync(path.join(assets, file))) throw new Error(`Missing localized screenshot: ${file}`);
  return `assets/${file}`;
};
const img = (name, cls = '', id = '') => `<img ${id && `id="${id}"`} class="fill ${cls}" src="${shot(name)}" alt="">`;
const device = (id, kind, content) => `<div id="${id}" class="device ${kind}" data-layout-allow-overflow><div class="screen">${content}</div></div>`;
// A full-length capture scrolls behind the tab bar cropped from its own bottom edge.
const scrolling = (id, name) => `<img id="${id}" class="tall" src="${shot(name)}" alt=""><div class="tabs"><img src="${shot(name)}" alt=""></div>`;
const head = (items, tag = 'h2') => `<div class="copy"><${tag}>${items.map((t) => `<span class="line">${t}</span>`).join('')}</${tag}></div>`;

const ends = [...cuts.slice(1, 7), total];
const scene = (n, id, theme, body) =>
  `<section id="${id}" class="clip ${theme}" data-start="${cuts[n]}" data-duration="${(ends[n] - cuts[n]).toFixed(2)}" data-track-index="${n % 2}">${body}</section>`;

const html = `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <title>Ávido launch — ${lang}</title>
  <script src="assets/gsap.min.js"></script>
  <style>
    @font-face{font-family:Fraunces;src:url('assets/fonts/fraunces-black.ttf');font-weight:900}
    @font-face{font-family:Bricolage;src:url('assets/fonts/bricolage-bold.ttf');font-weight:700}
    *{box-sizing:border-box}
    body{margin:0;color:#171811;background:#171811;font-family:Bricolage,sans-serif}
    #root{position:relative;width:100%;height:100%;overflow:hidden}
    .clip{position:absolute;inset:0;overflow:hidden}
    .paper{background:#f3ede2}
    .dark{background:#171811;color:#f3ede2}
    h1,h2,p{margin:0}
    h1,h2{font-family:Fraunces,serif;font-weight:900;letter-spacing:-5px;line-height:1.06;font-size:${lang === 'es' ? 128 : 126}px}
    .line{display:block;white-space:nowrap}
    .line:last-child{color:#145b38}
    .dark .line:last-child{color:#3dd68c}
    .copy{position:absolute;left:110px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
    .photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    .shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(12,13,9,.86) 0%,rgba(12,13,9,.62) 45%,rgba(12,13,9,0) 72%)}
    .device{position:absolute;background:#23241e;overflow:hidden}
    .dark .device{background:#3a3c32}
    .screen{position:relative;width:100%;height:100%;overflow:hidden;background:#0f100c}
    .phone{width:432px;height:950px;padding:9px;border-radius:46px}
    .phone .screen{border-radius:38px}
    .pad{width:680px;height:968px;padding:14px;border-radius:38px}
    .pad .screen{border-radius:25px}
    .paper .device{box-shadow:0 34px 70px rgba(23,24,17,.22)}
    .dark .device{box-shadow:0 34px 80px rgba(0,0,0,.5)}
    .fill{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover;object-position:top}
    .tall{position:absolute;left:0;top:0;width:100%;display:block}
    .tabs{position:absolute;left:0;right:0;bottom:0;height:68px;overflow:hidden}
    .tabs img{position:absolute;left:0;bottom:0;width:100%;display:block}
    #outro .facts,#outro .end{position:absolute;left:110px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
    #outro .facts p{font-family:Fraunces,serif;font-weight:900;font-size:112px;letter-spacing:-4px;line-height:1.2}
    #outro h2{font-size:236px;color:#3dd68c;letter-spacing:-11px;line-height:1.1}
    #outro .headline{font-family:Fraunces,serif;font-weight:900;font-size:66px;letter-spacing:-2px;margin-top:14px;white-space:nowrap}
    #outro .cta{margin-top:52px;padding:26px 38px;background:#3dd68c;color:#171811;font-size:36px;font-weight:700;border-radius:12px}
  </style>
</head>
<body>
<div id="root" data-composition-id="avido" data-start="0" data-width="1920" data-height="1080" data-duration="${total}">
  ${scene(0, 'hook', 'dark', `<img id="hook-photo" class="photo" src="assets/img/scroll.jpg" alt=""><div class="shade"></div>${head(copy.hook, 'h1')}`)}
  ${scene(1, 'trick', 'paper', head(copy.trick) + device('trick-phone', 'phone', img('home')))}
  ${scene(2, 'library', 'dark', head(copy.library) + device('library-pad', 'pad', img('ipad-library')))}
  ${scene(3, 'reader', 'paper', head(copy.reader) + device('reader-phone', 'phone', img('reader') + img('reader-dusk', '', 'reader-dusk')))}
  ${scene(4, 'progress', 'dark', head(copy.progress) + device('stats-phone', 'phone', scrolling('stats-scroll', 'stats-tall')) + device('trophies-phone', 'phone', img('trophies-details') + `<div id="trophies-main" class="fill">${scrolling('trophies-scroll', 'trophies-tall')}</div>`))}
  ${scene(5, 'sync', 'paper', head(copy.sync) + device('sync-pad', 'pad', img('ipad-reader')) + device('sync-phone', 'phone', img('reader')))}
  ${scene(6, 'outro', 'dark', `<img id="outro-photo" class="photo" src="assets/img/read.jpg" alt=""><div class="shade"></div><div class="facts">${copy.facts.map((t) => `<p>${t}</p>`).join('')}</div><div class="end"><h2>ávido</h2><p class="headline">${copy.outro}</p><p class="cta">${copy.cta}</p></div>`)}
  <audio id="mix" src="assets/audio/mix-${lang}.mp3" data-start="0" data-duration="${total}" data-track-index="10" data-volume="1"></audio>
</div>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  const cuts = ${JSON.stringify(cuts)}, ends = ${JSON.stringify(ends)}, voice = ${JSON.stringify(voice)};
  const ids = ['hook', 'trick', 'library', 'reader', 'progress', 'sync'];
  gsap.set('#trick-phone,#reader-phone', { left: 1240, top: 65 });
  gsap.set('#library-pad', { left: 1110, top: 56 });
  gsap.set('#stats-phone', { left: 960, top: 65 });
  gsap.set('#trophies-phone', { left: 1424, top: 65 });
  gsap.set('#sync-phone', { left: 912, top: 158, scale: .82, transformOrigin: '0 0' });
  gsap.set('#sync-pad', { left: 1296, top: 143, scale: .82, transformOrigin: '0 0' });
  ids.forEach((id, n) => {
    tl.fromTo('#' + id + ' .line', { y: 44, opacity: 0 }, { y: 0, opacity: 1, duration: .5, stagger: .12, ease: 'power3.out' }, cuts[n] + .04);
  });
  const enter = (target, at, from) => tl.fromTo(target, { ...from, opacity: 0 }, { x: 0, y: 0, rotation: 0, opacity: 1, duration: .7, ease: 'power3.out' }, at);
  tl.fromTo('#hook-photo', { scale: 1.02 }, { scale: 1.1, duration: ends[0], ease: 'none', transformOrigin: '72% 50%' }, 0);
  enter('#trick-phone', cuts[1] + .05, { y: 130, rotation: 3 });
  enter('#library-pad', cuts[2] + .05, { x: 150, rotation: 2 });
  tl.to('#library-pad', { y: -12, duration: ends[2] - cuts[2] - .8, ease: 'sine.inOut' }, cuts[2] + .8);
  enter('#reader-phone', cuts[3] + .02, { y: 110, rotation: -2 });
  tl.fromTo('#reader-dusk', { clipPath: 'inset(0% 0% 0% 100%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: .7, ease: 'power2.inOut' }, voice[3][0] + .7);
  // Statistics scroll first, then the trophies, which give way to the full collection when it is named.
  enter('#stats-phone', cuts[4] + .05, { y: 130 });
  enter('#trophies-phone', cuts[4] + .2, { y: 130 });
  tl.fromTo('#stats-scroll', { y: 0 }, { y: -560, duration: 3.4, ease: 'sine.inOut' }, cuts[4] + 1);
  tl.fromTo('#trophies-scroll', { y: 0 }, { y: -430, duration: 2.6, ease: 'sine.inOut' }, cuts[4] + 1.2);
  tl.fromTo('#trophies-main', { opacity: 1 }, { opacity: 0, duration: .35, ease: 'power1.inOut' }, voice[4][1] - 2.7);
  enter('#sync-phone', cuts[5] + .05, { y: 130 });
  enter('#sync-pad', cuts[5] + 2.1, { x: 260 });
  tl.fromTo('#outro-photo', { scale: 1.08 }, { scale: 1, duration: ${total} - cuts[6], ease: 'none', transformOrigin: '70% 60%' }, cuts[6]);
  tl.fromTo('#outro .facts p', { y: 36, opacity: 0 }, { y: 0, opacity: 1, duration: .45, stagger: .85, ease: 'power3.out' }, voice[6][0]);
  tl.to('#outro .facts', { opacity: 0, y: -24, duration: .25, ease: 'power1.in' }, voice[7][0] - .28);
  tl.fromTo('#outro .end', { y: 36, opacity: 0 }, { y: 0, opacity: 1, duration: .5, ease: 'power3.out' }, voice[7][0] - .02);
  window.__timelines['avido'] = tl;
</script>
</body>
</html>`;
fs.writeFileSync(path.join(__dirname, 'composition/index.html'), html.replace(/[ \t]+$/gm, ''));
