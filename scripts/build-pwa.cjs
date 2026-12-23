/**
 * Builds the web app into web/dist: exports the Expo project, adds PDF.js, the privacy pages that
 * the Play Store links to and the hosting files, and writes the service worker.
 *
 *   node scripts/build-pwa.cjs            full build
 *   node scripts/build-pwa.cjs --pdfjs    only copies PDF.js to public/, for `expo start --web`
 */
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'web/dist');
const site = path.join(root, 'site');
const LANGUAGES = ['es', 'en'];

/** Files that the service worker does not keep: hosting files, and what only other sites read. */
const NOT_PRECACHED = /^\/(sw\.js|_headers|_redirects|robots\.txt|metadata\.json|favicon\.ico|index\.html|paused\.html|\.nojekyll|(es|en)\/.*|assets\/(?!m\/).*|pdfjs\/[^/]+\/(?!pdf\.|loader).*|_expo\/(?!static\/).*|assets\/m\/expo-router\/.*)$/;

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}

/** PDF.js runs as native modules next to the app, so opening the app never downloads it. */
function copyPdfJs() {
  const source = path.join(root, 'node_modules/pdfjs-dist');
  const { version } = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
  const base = path.join(root, 'public/pdfjs');
  const target = path.join(base, version);
  fs.rmSync(base, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  // The legacy build carries the polyfills that Safari and older Chrome need.
  for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.copyFileSync(path.join(source, 'legacy/build', file), path.join(target, file));
  for (const folder of ['cmaps', 'standard_fonts', 'wasm']) {
    fs.cpSync(path.join(source, folder), path.join(target, folder), { recursive: true, filter: (file) => !/quickjs|qcms|\.wasm$/i.test(path.basename(file)) });
  }
  fs.copyFileSync(path.join(source, 'LICENSE'), path.join(target, 'LICENSE.txt'));
  fs.writeFileSync(path.join(target, 'loader.mjs'), "import * as pdf from './pdf.min.mjs';\nglobalThis.avidoPdf = pdf;\n");
}

function exportApp() {
  fs.rmSync(dist, { recursive: true, force: true });
  execFileSync(process.execPath, [require.resolve('expo/bin/cli', { paths: [root] }), 'export', '--platform', 'web', '--output-dir', dist], {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
    // Without these the bundle carries every icon and module that the packages export.
    env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH: '1', EXPO_UNSTABLE_TREE_SHAKING: '1' },
  });
}

/** Hosting tools skip folders called node_modules, and Expo puts the fonts of packages in one. */
function moveAssets() {
  const from = path.join(dist, 'assets/node_modules');
  fs.renameSync(from, path.join(dist, 'assets/m'));
  for (const file of walk(path.join(dist, '_expo')).filter((f) => /\.(js|css)$/.test(f))) {
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes('/assets/node_modules/')) fs.writeFileSync(file, source.replaceAll('/assets/node_modules/', '/assets/m/'));
  }
}

/** Copies each privacy page with exactly the local files that it uses. */
function copyPrivacyPages() {
  const copied = new Set();
  const copy = (file) => {
    if (copied.has(file)) return;
    copied.add(file);
    const relative = path.relative(site, file);
    if (relative.startsWith('..')) throw new Error(`Privacy page uses a file outside the site: ${relative}`);
    fs.mkdirSync(path.dirname(path.join(dist, relative)), { recursive: true });
    fs.copyFileSync(file, path.join(dist, relative));
    if (!/\.(html|css)$/.test(file)) return;
    const source = fs.readFileSync(file, 'utf8');
    const links = file.endsWith('.css')
      ? [...source.matchAll(/url\(\s*['"]?([^'")\s]+)/g)]
      : [...source.matchAll(/<(?:link|img|script)\b[^>]*?\b(?:href|src)="([^"]+)"/g)];
    for (const [, link] of links) {
      if (/^(?:[a-z]+:|\/\/|#)/i.test(link)) continue;
      const clean = link.split(/[?#]/)[0];
      const next = clean.startsWith('/') ? path.join(site, clean) : path.resolve(path.dirname(file), clean);
      if (fs.existsSync(next) && fs.statSync(next).isFile()) copy(next);
      else if (!clean.endsWith('/')) throw new Error(`Privacy page links to a missing file: ${link}`);
    }
  };
  for (const language of LANGUAGES) copy(path.join(site, language, 'privacy/index.html'));
}

function copyHosting() {
  // Belongs to public/ in the repository.
  fs.rmSync(path.join(dist, '.gitignore'), { force: true });
  for (const file of ['_headers', '_redirects']) fs.copyFileSync(path.join(root, 'web', file), path.join(dist, file));
}

function writeServiceWorker() {
  const files = walk(dist).map((file) => `/${path.relative(dist, file).split(path.sep).join('/')}`).sort();
  const precache = ['/', '/paused', ...files.filter((file) => !NOT_PRECACHED.test(file))];
  const template = fs.readFileSync(path.join(root, 'web/sw.js'), 'utf8');
  const hash = createHash('sha256').update(template);
  let bytes = 0;
  for (const file of precache) {
    const name = file === '/' ? '/index.html' : file === '/paused' ? '/paused.html' : file;
    const data = fs.readFileSync(path.join(dist, name));
    bytes += data.length;
    hash.update(file).update(data);
  }
  const version = hash.digest('hex').slice(0, 16);
  fs.writeFileSync(path.join(dist, 'sw.js'), template.replace('__VERSION__', () => version).replace('__PRECACHE__', () => JSON.stringify(precache, null, 1)));
  console.log(`Service worker ${version}: ${precache.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

if (require.main === module) {
  copyPdfJs();
  if (!process.argv.includes('--pdfjs')) {
    exportApp();
    moveAssets();
    copyPrivacyPages();
    copyHosting();
    writeServiceWorker();
  }
}

module.exports = { NOT_PRECACHED, dist, root };
