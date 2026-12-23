import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { unstable_readConfig } from 'wrangler';

const read = (file: string) => {
  const config = unstable_readConfig({ config: fileURLToPath(new URL(`../${file}`, import.meta.url)) });
  const { name, main, compatibility_date, r2_buckets, durable_objects, migrations, observability, preview_urls } = config;
  return { config, shared: { name, main, compatibility_date, r2_buckets, durable_objects, migrations, observability, preview_urls } };
};

test('the general configuration works in any account', () => {
  const { config } = read('wrangler.jsonc');
  assert.equal(config.account_id, undefined);
  assert.equal(config.routes, undefined);
  assert.equal(config.workers_dev, true);
});

test('the maintainer configuration only changes the address', () => {
  assert.deepEqual(read('wrangler.maintainer.jsonc').shared, read('wrangler.jsonc').shared);
});
