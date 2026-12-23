// Shared by the other scripts. Uses only Node and the local Wrangler.
import { execSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const WRANGLER = path.join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

/** A problem the user can fix. Shown without a stack trace. */
export class SetupError extends Error {}

/** @param {(options: Options) => Promise<void>} main @param {string} help */
export async function run(main, help) {
  try {
    const options = readOptions(help);
    checkRequirements();
    await main(options);
  } catch (error) {
    const expected = error instanceof SetupError || (error instanceof Error && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS'));
    console.error(expected ? `\n${/** @type {Error} */ (error).message}` : error);
    process.exitCode = 1;
  }
}

/** @typedef {{ config?: string, env?: string, tokenFile?: string, day?: string }} Options */

/** @param {string} help @returns {Options} */
function readOptions(help) {
  const { values } = parseArgs({
    options: {
      config: { type: 'string', short: 'c' },
      env: { type: 'string', short: 'e' },
      'token-file': { type: 'string' },
      day: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(help);
    process.exit(0);
  }
  const tokenFile = values['token-file'] && newFile(values['token-file']);
  if (values.config && !existsSync(path.resolve(ROOT, values.config))) {
    throw new SetupError(`There is no ${values.config} in ${ROOT}`);
  }
  return { config: values.config, env: values.env, tokenFile, day: values.day };
}

/** The path for a file to create, relative to the folder the user is in. @param {string} name */
export function newFile(name) {
  // npm runs scripts from server/. INIT_CWD is where the user typed the command.
  const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), name);
  if (existsSync(file)) throw new SetupError(`${file} already exists. Move or delete it first.`);
  return file;
}

function checkRequirements() {
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 19)) {
    throw new SetupError(`Node.js 22.19 or newer is needed, and this is ${process.versions.node}. Get it from https://nodejs.org`);
  }
  if (!existsSync(WRANGLER)) {
    console.log('Installing the tools this needs…');
    execSync('npm ci --no-audit --no-fund', { cwd: ROOT, stdio: 'inherit' });
  }
}

/**
 * Runs Wrangler. `capture` returns its output instead of showing it.
 * @param {Options} options
 * @param {string[]} args
 * @param {{ capture?: boolean, input?: string, env?: Record<string, string> }} [how]
 */
export function wrangler(options, args, { capture = false, input, env } = {}) {
  const target = [
    ...(options.config ? ['--config', options.config] : []),
    ...(options.env ? ['--env', options.env] : []),
  ];
  const result = spawnSync(process.execPath, [WRANGLER, ...args, ...target], {
    cwd: ROOT,
    encoding: 'utf8',
    input,
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', ...env },
    stdio: capture ? [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] : 'inherit',
  });
  if (result.error) throw result.error;
  return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}`, stdout: result.stdout ?? '' };
}

/** Signs in if needed and settles which account to use. @param {Options} options */
export async function login(options) {
  let accounts = readAccounts();
  if (!accounts) {
    console.log('Opening Cloudflare in your browser to sign in…');
    wrangler({}, ['login']);
    accounts = readAccounts();
    if (!accounts) throw new SetupError('Not signed in to Cloudflare. Run the command again to retry.');
  }
  const { account_id: configured } = await readConfig(options);
  if (configured || process.env.CLOUDFLARE_ACCOUNT_ID || accounts.length < 2) return;

  accounts.forEach(({ name }, index) => console.log(`${index + 1}. ${name}`));
  if (!process.stdin.isTTY) {
    throw new SetupError('You have several Cloudflare accounts. Set CLOUDFLARE_ACCOUNT_ID to the one to use.');
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question('Which account? Type its number: ');
  prompt.close();
  const account = accounts[Number(answer) - 1];
  if (!account) throw new SetupError('That number is not in the list.');
  process.env.CLOUDFLARE_ACCOUNT_ID = account.id;
}

/** @returns {{ id: string, name: string }[] | undefined} */
function readAccounts() {
  const { stdout } = wrangler({}, ['whoami', '--json'], { capture: true });
  try {
    const answer = JSON.parse(stdout.slice(stdout.indexOf('{')));
    return answer.loggedIn ? (answer.accounts ?? []) : undefined;
  } catch {
    return undefined;
  }
}

/** The Wrangler configuration with `--config` and `--env` applied. @param {Options} options */
async function readConfig(options) {
  const { unstable_readConfig } = await import('wrangler');
  return unstable_readConfig({ config: path.resolve(ROOT, options.config ?? 'wrangler.jsonc'), env: options.env });
}

/** @param {Options} options */
export async function bucketName(options) {
  const { r2_buckets: buckets } = await readConfig(options);
  const name = buckets.find(({ binding }) => binding === 'BUCKET')?.bucket_name;
  if (!name) throw new SetupError('The configuration has no R2 bucket called BUCKET.');
  return name;
}

/** Whether the Worker already has a token. False too when there is no Worker. @param {Options} options */
export function hasToken(options) {
  const { ok, output, stdout } = wrangler(options, ['secret', 'list', '--format', 'json'], { capture: true });
  // Any other failure must stop here: a wrong "no" would replace a token in use.
  if (!ok && !/not found/i.test(output)) throw new SetupError(`Could not look up the server.\n\n${output.trim()}`);
  return ok && stdout.includes('"TOKEN_HASH"');
}

export function createToken() {
  const token = `avido_${randomBytes(32).toString('base64url')}`;
  return { token, hash: createHash('sha256').update(token).digest('hex') };
}

/**
 * Saves the token before it goes live, so it cannot be lost. The returned function
 * removes the file again if that fails.
 * @param {Options} options @param {string} token
 */
export function saveToken({ tokenFile }, token) {
  if (!tokenFile) return () => {};
  writeFileSync(tokenFile, `${token}\n`, { mode: 0o600, flag: 'wx' });
  return () => rmSync(tokenFile, { force: true });
}

/** @param {Options} options @param {string} token */
export function showToken({ tokenFile }, token) {
  if (tokenFile) console.log(`Token   saved in ${tokenFile}`);
  else console.log(`Token   ${token}\n\nSave the token in your password manager now. It is not shown again.`);
}
