const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const withUnclippedText = require('../plugins/with-unclipped-text');
const read = (file) => readFileSync(path.join(__dirname, '..', file), 'utf8');

test('the theme gives every TextView a transparent shadow that widens its clip', async () => {
  const config = withUnclippedText({ name: 'x', slug: 'x' });
  const modResults = { resources: { style: [{ $: { name: 'AppTheme', parent: 'Theme.AppCompat' }, item: [] }] } };
  const run = config.mods.android.styles;
  const { modResults: xml } = await run({ ...config, modResults, modRequest: { nextMod: async (c) => c } });
  const items = (name) => Object.fromEntries(xml.resources.style.find((s) => s.$.name === name).item.map((i) => [i.$.name, i._]));
  assert.equal(items('AppTheme')['android:textViewStyle'], '@style/AvidoTextView');
  const style = items('AvidoTextView');
  assert.match(style['android:shadowColor'], /^#00(?!0{6})/, 'zero alpha, but not plain zero');
  assert.ok(Number(style['android:shadowRadius']) >= 48);
});

test('shared text components leave overflow visible', () => {
  for (const file of ['src/components/ui/text/index.tsx', 'src/components/reader/measured-text.tsx', 'src/components/kit/cta.tsx']) {
    assert.match(read(file), /overflow: 'visible'/, file);
  }
});
