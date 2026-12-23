import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sha256 } from './helpers.ts';

/** Stands in for Wrangler: keeps the account in a file and serves nothing itself. */
const FAKE_WRANGLER = `
const fs = require('node:fs');
const file = process.env.FAKE_ACCOUNT;
const account = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
account.calls.push(args.join(' '));
const fail = (text) => { save(); console.error(text); process.exit(1); };
const save = () => fs.writeFileSync(file, JSON.stringify(account));
const [first, second] = args;
if (first === 'whoami') console.log(JSON.stringify({ loggedIn: true, accounts: [{ id: '1', name: 'Me' }] }));
if (first === 'r2' && second === 'object') {
  if (args[3] !== 'avido-library/history/2026-01-02.json') fail('The specified key does not exist.');
  fs.writeFileSync(args[args.indexOf('--file') + 1], JSON.stringify({ format: 'avido-sync', version: 1, progress: { note: 'Año' } }));
} else if (first === 'r2') {
  if (account.r2 === 'off') fail('Please enable R2 through the Cloudflare Dashboard. [code: 10042]');
  if (account.bucket) fail('The bucket you tried to create already exists, and you own it. [code: 10004]');
  account.bucket = args[3];
}
if (first === 'secret' && second === 'list') {
  if (account.network === 'down') fail('A request to the Cloudflare API failed.');
  if (!account.worker) fail('Worker "avido-server" not found.');
  console.log(JSON.stringify(account.hash ? [{ name: 'TOKEN_HASH', type: 'secret_text' }] : []));
}
if (first === 'secret' && second === 'put') account.hash = fs.readFileSync(0, 'utf8');
if (first === 'deploy') {
  if (account.deploy === 'fails') fail('Something is wrong');
  const secrets = args.indexOf('--secrets-file');
  if (secrets > 0) account.hash = JSON.parse(fs.readFileSync(args[secrets + 1], 'utf8')).TOKEN_HASH;
  account.worker = true;
  fs.writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH,
    JSON.stringify({ type: 'wrangler-session' }) + '\\n' + JSON.stringify({ type: 'deploy', targets: [account.url] }) + '\\n');
}
save();
`;

type Account = { calls: string[]; url: string; r2?: string; deploy?: string; network?: string; bucket?: string; worker?: boolean; hash?: string };

let folder: string;
let accountFile: string;
let web: ReturnType<typeof createServer>;
const account = (): Account => JSON.parse(readFileSync(accountFile, 'utf8'));
const change = (changes: Partial<Account>) => writeFileSync(accountFile, JSON.stringify({ ...account(), ...changes }));

beforeEach(async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'avido setup '));
  accountFile = path.join(folder, 'account.json');
  cpSync(fileURLToPath(new URL('../scripts', import.meta.url)), path.join(folder, 'scripts'), { recursive: true });
  const wrangler = path.join(folder, 'node_modules', 'wrangler');
  mkdirSync(path.join(wrangler, 'bin'), { recursive: true });
  writeFileSync(path.join(wrangler, 'package.json'), '{"name":"wrangler","type":"commonjs","main":"index.js"}');
  writeFileSync(path.join(wrangler, 'bin', 'wrangler.js'), FAKE_WRANGLER);
  writeFileSync(path.join(wrangler, 'index.js'), "exports.unstable_readConfig = () => ({ r2_buckets: [{ binding: 'BUCKET', bucket_name: 'avido-library' }] });");
  writeFileSync(path.join(folder, 'wrangler.jsonc'), '{}');

  // The deployed server: it knows the hash the fake Wrangler stored.
  web = createServer((request, response) => {
    const token = request.headers.authorization?.replace('Bearer ', '') ?? '';
    response.end(JSON.stringify(sha256(token) === account().hash ? { protocol: 1 } : { error: 'unauthorized' }));
  });
  await new Promise<void>((resolve) => { web.listen(0, '127.0.0.1', resolve); });
  writeFileSync(accountFile, JSON.stringify({ calls: [], url: `http://127.0.0.1:${(web.address() as AddressInfo).port}` }));
});
afterEach(() => {
  web.close();
  rmSync(folder, { recursive: true, force: true });
});

function script(name: string, ...args: string[]): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(folder, 'scripts', name), ...args], {
      env: { ...process.env, FAKE_ACCOUNT: accountFile, INIT_CWD: folder },
    });
    let output = '';
    child.stdout.on('data', (data) => { output += data; });
    child.stderr.on('data', (data) => { output += data; });
    child.on('close', (code) => resolve({ code, output }));
  });
}

const tokensIn = (text: string) => text.match(/avido_[\w-]{43}/g) ?? [];

test('setup creates everything and shows the token once', async () => {
  const { code, output } = await script('setup.mjs');
  assert.equal(code, 0, output);
  assert.match(output, /Your server is ready/);
  assert.ok(output.includes(account().url));
  const tokens = tokensIn(output);
  assert.equal(tokens.length, 1);
  assert.equal(account().hash, sha256(tokens[0] ?? ''));
  assert.equal(account().bucket, 'avido-library');
  assert.ok(!account().calls.some((call) => tokensIn(call).length), 'the token never reaches Wrangler');
});

test('setup again updates the server and keeps the token', async () => {
  await script('setup.mjs');
  const { hash } = account();
  const { code, output } = await script('setup.mjs');
  assert.equal(code, 0, output);
  assert.equal(account().hash, hash);
  assert.deepEqual(tokensIn(output), []);
  assert.match(output, /the one you already had/);
});

test('setup passes on the configuration and can save the token in a private file', async () => {
  writeFileSync(path.join(folder, 'other.jsonc'), '{}');
  const { code, output } = await script('setup.mjs', '--config', 'other.jsonc', '--env', 'home', '--token-file', 'my.token');
  assert.equal(code, 0, output);
  assert.deepEqual(tokensIn(output), []);
  const file = path.join(folder, 'my.token');
  assert.equal(sha256(readFileSync(file, 'utf8').trim()), account().hash);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  for (const call of account().calls.filter((line) => !line.startsWith('whoami'))) assert.match(call, /--config other\.jsonc --env home$/);

  const again = await script('token.mjs', '--token-file', 'my.token');
  assert.equal(again.code, 1);
  assert.match(again.output, /already exists/);
});

test('setup explains how to turn on R2', async () => {
  change({ r2: 'off' });
  const { code, output } = await script('setup.mjs');
  assert.equal(code, 1);
  assert.match(output, /R2 is not turned on[^]*https:\/\/dash\.cloudflare\.com\/\S*r2/);
  assert.ok(!account().calls.some((call) => call.startsWith('deploy')));
});

test('a failed deployment leaves no token behind', async () => {
  change({ deploy: 'fails' });
  const { code, output } = await script('setup.mjs', '--token-file', 'my.token');
  assert.equal(code, 1);
  assert.match(output, /The deployment failed/);
  assert.ok(!existsSync(path.join(folder, 'my.token')));
});

test('a failed look-up never replaces a token in use', async () => {
  await script('setup.mjs');
  const { hash } = account();
  change({ network: 'down' });
  const { code, output } = await script('setup.mjs');
  assert.equal(code, 1);
  assert.match(output, /Could not look up the server/);
  assert.equal(account().hash, hash);
});

test('snapshot writes a progress backup the app can import', async () => {
  const { code, output } = await script('snapshot.mjs', '--day', '2026-01-02');
  assert.equal(code, 0, output);
  const backup = JSON.parse(readFileSync(path.join(folder, 'avido-progress-2026-01-02.json'), 'utf8'));
  assert.equal(backup.format, 'avido-progress');
  assert.equal(backup.version, 1);
  assert.equal(backup.sha256, sha256(backup.payload));
  assert.deepEqual(JSON.parse(backup.payload), { note: 'Año' });

  assert.match((await script('snapshot.mjs', '--day', '2026-01-02')).output, /already exists/);
  assert.match((await script('snapshot.mjs', '--day', '2026-01-03')).output, /Could not get the snapshot/);
  assert.match((await script('snapshot.mjs')).output, /--day/);
});

test('token replaces the hash, and needs a server', async () => {
  const early = await script('token.mjs');
  assert.equal(early.code, 1);
  assert.match(early.output, /npm run setup/);

  await script('setup.mjs');
  const { hash } = account();
  const { code, output } = await script('token.mjs');
  assert.equal(code, 0, output);
  assert.notEqual(account().hash, hash);
  assert.equal(account().hash, sha256(tokensIn(output)[0] ?? ''));
});

test('unknown options are explained without a stack trace', async () => {
  const { code, output } = await script('setup.mjs', '--nope');
  assert.equal(code, 1);
  assert.match(output, /Unknown option '--nope'/);
  assert.doesNotMatch(output, / at /);
});
