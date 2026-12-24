import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { appIsHere, bundleGame } from '../scripts/build-game.mjs';

test('the rules of the app are up to date', { skip: !appIsHere() }, async () => {
  const saved = readFileSync(new URL('../src/generated/game.js', import.meta.url), 'utf8');
  assert.ok(saved === await bundleGame(), 'The app changed. Run: npm run game');
});
