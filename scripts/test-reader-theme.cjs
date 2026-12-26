const assert = require('node:assert/strict');
const { test } = require('node:test');
const { load, i18n } = require('./lib/sync-world.cjs');

const { readerThemeFor, themePair } = load('src/theme/palette.ts', { '@/i18n': i18n });
const prefs = { theme: 'sepia', autoTheme: false, lightTheme: 'paper', darkTheme: 'night' };

test('the page follows the device only when asked', () => {
  for (const device of ['light', 'dark']) assert.equal(readerThemeFor(prefs, device).id, 'sepia');
  const auto = { ...prefs, autoTheme: true };
  assert.equal(readerThemeFor(auto, 'light').id, 'paper');
  assert.equal(readerThemeFor(auto, 'dark').id, 'night');
});

test('following the device keeps the theme in use for its own mode', () => {
  assert.deepEqual(themePair(prefs), { lightTheme: 'sepia', darkTheme: 'night' });
  assert.deepEqual(themePair({ ...prefs, theme: 'oled' }), { lightTheme: 'paper', darkTheme: 'oled' });
});
