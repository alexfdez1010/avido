// Creates or updates the server in your Cloudflare account. See docs/self-hosting.md
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { bucketName, createToken, hasToken, login, run, saveToken, SetupError, showToken, wrangler } from './cli.mjs';

const HELP = `npm run setup -- [options]

  --token-file <path>  Save the token in a file only you can read, instead of showing it
  --config <file>      Use another Wrangler configuration file from this folder
  --env <name>         Use a Wrangler environment`;

const WAIT_MS = 5 * 60_000;

await run(async (options) => {
  await login(options);

  createBucket(options, await bucketName(options));

  // Running setup again updates the server and must not disconnect the devices.
  const created = hasToken(options) ? undefined : createToken();
  const url = deploy(options, created);

  console.log(`\nWaiting for ${url} to answer. A new address can take a few minutes…`);
  const ready = await waitUntilReady(url, created?.token);

  console.log(`\n${ready ? 'Your server is ready' : 'The server is deployed but does not answer yet. Try the address again in a while'}\n`);
  console.log(`Server  ${url}`);
  if (created) showToken(options, created.token);
  else console.log('Token   the one you already had. To replace it: npm run token');
}, HELP);

/** @param {import('./cli.mjs').Options} options @param {string} bucket */
function createBucket(options, bucket) {
  const { ok, output } = wrangler(options, ['r2', 'bucket', 'create', bucket, '--update-config=false'], { capture: true });
  if (ok) return console.log(`Created the bucket ${bucket}`);
  // 10004 and 10073: it already exists in this account.
  if (/\b(10004|10073)\b/.test(output)) return console.log(`Using the bucket ${bucket}`);
  if (/\b10042\b/.test(output)) {
    throw new SetupError(`R2 is not turned on in your Cloudflare account. Turn it on here and run this command again:
https://dash.cloudflare.com/?to=/:account/r2/overview

Cloudflare asks for a payment method, but the first 10 GB are free.`);
  }
  throw new SetupError(`Could not create the bucket ${bucket}.\n\n${output.trim()}`);
}

/**
 * Uploads code and secret together, so the server is never public without its token.
 * @param {import('./cli.mjs').Options} options
 * @param {{ token: string, hash: string } | undefined} created
 * @returns {string} the server URL
 */
function deploy(options, created) {
  const folder = mkdtempSync(path.join(tmpdir(), 'avido-server-'));
  const secrets = path.join(folder, 'secrets.json');
  const report = path.join(folder, 'deploy.ndjson');
  const discardToken = created ? saveToken(options, created.token) : undefined;
  try {
    if (created) writeFileSync(secrets, JSON.stringify({ TOKEN_HASH: created.hash }), { mode: 0o600 });
    const { ok } = wrangler(options, ['deploy', ...(created ? ['--secrets-file', secrets] : [])], {
      env: { WRANGLER_OUTPUT_FILE_PATH: report },
    });
    if (!ok) {
      discardToken?.();
      throw new SetupError(`The deployment failed. The reason is above. Once it is fixed, run this command again.${
        created ? '\nIf it then says you already had a token, get a new one with: npm run token' : ''}`);
    }
    return serverUrl(readFileSync(report, 'utf8'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Wrangler reports each address it deployed to. A custom domain wins. @param {string} report */
function serverUrl(report) {
  /** @type {string[]} */
  const targets = report
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .findLast(({ type }) => type === 'deploy')?.targets ?? [];
  const target = targets.find((name) => name.includes('(custom domain')) ?? targets.find((name) => name.startsWith('http'));
  if (!target) throw new SetupError('Deployed, but without a public address. Turn on workers_dev or add a custom domain, then run: npm run token');
  const address = target.split(' ')[0] ?? target;
  return address.startsWith('http') ? address : `https://${address}`;
}

/** @param {string} url @param {string | undefined} token */
async function waitUntilReady(url, token) {
  const deadline = Date.now() + WAIT_MS;
  // Asking for a new domain too early makes the computer remember that it does not exist.
  if (url.startsWith('https:')) await sleep(10_000);
  do {
    try {
      const response = await fetch(`${url}/v1/status`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(10_000),
      });
      const answer = /** @type {{ protocol?: number, error?: string }} */ (await response.json());
      if (token ? answer.protocol === 1 : answer.error === 'unauthorized') return true;
    } catch {
      // Not reachable yet.
    }
    await sleep(3_000);
  } while (Date.now() < deadline);
  return false;
}
