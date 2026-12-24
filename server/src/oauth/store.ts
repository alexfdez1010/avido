import { DurableObject } from 'cloudflare:workers';
import { sha256Hex } from '../auth';
import type { Env } from '../env';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const CODE_MS = 5 * MINUTE;
export const ACCESS_MS = 60 * MINUTE;
const REFRESH_MS = 90 * DAY;
/** A client that lost the answer may repeat a refresh. Later, a used token means it was copied. */
const REPEAT_MS = 2 * MINUTE;
export const UPLOAD_MS = 60 * MINUTE;
const UPLOAD_FILES = 100;

const ATTEMPT_WINDOW_MS = 15 * MINUTE;
const ATTEMPTS_PER_ADDRESS = 10;
const ATTEMPTS_IN_TOTAL = 100;

/** In R2, so that the owner can remove a forgotten password from the Cloudflare dashboard. */
export const PASSWORD_KEY = 'auth/password.json';
export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;
/** Workers refuses more than 100,000 iterations at a time, so they are chained. */
const ITERATIONS = 100_000;
const ROUNDS = 6;

type Password = { version: 1; salt: string; hash: string; iterations: number; rounds: number };
export type Client = { name: string; redirects: string[] };
/** What the reader allowed, with the settings of their browser at that moment. */
export type GrantRequest = { clientId: string; clientName: string; redirectUri: string; challenge: string; resource: string; language: 'es' | 'en'; timeZone: string };
export type Access = { grant: string; language: 'es' | 'en'; timeZone: string };
export type Connection = { id: string; name: string; createdAt: number; lastUsedAt: number };
export type Tokens = { access: string; refresh: string };
export type SignIn = { code: string } | { error: 'wrong' | 'locked' | 'missing' };

/** Passwords, codes and tokens of the MCP server. Only hashes of the secrets are stored. */
export class Auth extends DurableObject<Env> {
  private readonly sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, client TEXT NOT NULL, name TEXT NOT NULL, resource TEXT NOT NULL,
        password TEXT NOT NULL, language TEXT NOT NULL, zone TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS codes (hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL, redirect TEXT NOT NULL, challenge TEXT NOT NULL,
        expires INTEGER NOT NULL, spent INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL, kind TEXT NOT NULL,
        expires INTEGER NOT NULL, rotated INTEGER);
      CREATE INDEX IF NOT EXISTS tokens_by_grant ON tokens (grant_id);
      CREATE TABLE IF NOT EXISTS uploads (hash TEXT PRIMARY KEY, grant_id TEXT NOT NULL, expires INTEGER NOT NULL, files INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (address TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);
    `);
  }

  async hasPassword(): Promise<boolean> {
    return !!(await this.passwordVersion());
  }

  /** False when there already was one: it is never replaced. */
  async createPassword(password: string): Promise<boolean> {
    if (await this.hasPassword()) return false;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const record: Password = { version: 1, salt: toHex(salt), hash: await derive(password, salt, ITERATIONS, ROUNDS), iterations: ITERATIONS, rounds: ROUNDS };
    // R2 decides between two simultaneous attempts.
    const stored = await this.env.BUCKET.put(PASSWORD_KEY, JSON.stringify(record), {
      onlyIf: new Headers({ 'If-None-Match': '*' }),
      httpMetadata: { contentType: 'application/json' },
    });
    return !!stored;
  }

  /** Checks the password and gives the code that the client exchanges for its tokens. */
  async signIn(password: string, address: string, request: GrantRequest): Promise<SignIn> {
    // Counted before the slow part, so that simultaneous guesses count too.
    if (!this.countAttempt(address)) return { error: 'locked' };
    const object = await this.env.BUCKET.get(PASSWORD_KEY);
    if (!object) return { error: 'missing' };
    const saved = await object.json<Password>();
    const actual = await derive(password, fromHex(saved.salt), saved.iterations, saved.rounds);
    if (!sameText(actual, saved.hash)) return { error: 'wrong' };
    this.sql.exec('DELETE FROM attempts WHERE address = ?', address);

    const code = secret('');
    const hash = await sha256Hex(code);
    const now = Date.now();
    const grant = crypto.randomUUID();
    this.clean(now);
    this.sql.exec('INSERT INTO grants VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', grant, request.clientId, request.clientName, request.resource, object.etag, request.language, request.timeZone, now, now);
    this.sql.exec('INSERT INTO codes (hash, grant_id, redirect, challenge, expires) VALUES (?, ?, ?, ?, ?)', hash, grant, request.redirectUri, request.challenge, now + CODE_MS);
    return { code };
  }

  async exchangeCode(input: { code: string; verifier: string; clientId: string; redirectUri?: string; resource?: string }): Promise<Tokens | null> {
    const [hash, challenge, version] = await Promise.all([sha256Hex(input.code), sha256Base64url(input.verifier), this.passwordVersion()]);
    const tokens = await newTokens();

    // Nothing is awaited from here on, so a code cannot be used twice at the same time.
    const now = Date.now();
    const code = this.sql.exec<{ grant_id: string; redirect: string; challenge: string; expires: number; spent: number }>('SELECT * FROM codes WHERE hash = ?', hash).toArray()[0];
    const grant = code && this.grant(code.grant_id, version);
    if (!code || !grant || grant.client !== input.clientId) return null;
    if (code.spent) {
      // Somebody else has the code, so whoever used it first is not to be trusted.
      this.forget(code.grant_id);
      return null;
    }
    this.sql.exec('UPDATE codes SET spent = 1 WHERE hash = ?', hash);
    const valid = code.expires > now && sameText(code.challenge, challenge)
      && (input.redirectUri === undefined || input.redirectUri === code.redirect)
      && (input.resource === undefined || input.resource === grant.resource);
    if (!valid) {
      this.forget(code.grant_id);
      return null;
    }
    return this.issue(code.grant_id, tokens, now);
  }

  async refresh(input: { token: string; clientId: string; resource?: string }): Promise<Tokens | null> {
    const [hash, version] = await Promise.all([sha256Hex(input.token), this.passwordVersion()]);
    const tokens = await newTokens();

    const now = Date.now();
    const token = this.token(hash, 'refresh', now);
    const grant = token && this.grant(token.grant_id, version);
    if (!token || !grant || grant.client !== input.clientId || (input.resource !== undefined && input.resource !== grant.resource)) return null;
    if (token.rotated !== null && token.rotated + REPEAT_MS < now) {
      this.forget(token.grant_id);
      return null;
    }
    if (token.rotated === null) this.sql.exec('UPDATE tokens SET rotated = ? WHERE hash = ?', now, hash);
    this.clean(now);
    return this.issue(token.grant_id, tokens, now);
  }

  /** What an access token allows, or null when it is not valid for this address. */
  async check(token: string, resource: string): Promise<Access | null> {
    const [hash, version] = await Promise.all([sha256Hex(token), this.passwordVersion()]);
    const now = Date.now();
    const found = this.token(hash, 'access', now);
    const grant = found && this.grant(found.grant_id, version);
    if (!found || !grant || grant.resource !== resource) return null;
    if (grant.used < now - MINUTE) this.sql.exec('UPDATE grants SET used = ? WHERE id = ?', now, found.grant_id);
    return { grant: found.grant_id, language: grant.language === 'es' ? 'es' : 'en', timeZone: grant.zone };
  }

  async revokeToken(token: string, clientId: string): Promise<void> {
    const hash = await sha256Hex(token);
    const found = this.sql.exec<{ grant_id: string }>('SELECT grant_id FROM tokens JOIN grants ON grants.id = grant_id WHERE hash = ? AND client = ?', hash, clientId).toArray()[0];
    if (found) this.forget(found.grant_id);
  }

  async connections(): Promise<Connection[]> {
    const version = await this.passwordVersion();
    return this.sql.exec<Connection>(
      `SELECT id, name, created AS createdAt, used AS lastUsedAt FROM grants
       WHERE password = ? AND EXISTS (SELECT 1 FROM tokens WHERE grant_id = grants.id AND expires > ? AND rotated IS NULL) ORDER BY used DESC`,
      version ?? '', Date.now()).toArray();
  }

  disconnect(id: string): void {
    this.forget(id);
  }

  /** A link that only adds books, for a program or a browser without the tokens. */
  async createUpload(grant: string): Promise<string> {
    const ticket = secret('');
    const hash = await sha256Hex(ticket);
    this.sql.exec('INSERT INTO uploads VALUES (?, ?, ?, ?)', hash, grant, Date.now() + UPLOAD_MS, UPLOAD_FILES);
    return ticket;
  }

  /** Whether the link still works. With `spend` it also counts one file. */
  async checkUpload(ticket: string, spend: boolean): Promise<Access | null> {
    const [hash, version] = await Promise.all([sha256Hex(ticket), this.passwordVersion()]);
    const upload = this.sql.exec<{ grant_id: string }>('SELECT grant_id FROM uploads WHERE hash = ? AND expires > ? AND files > 0', hash, Date.now()).toArray()[0];
    const grant = upload && this.grant(upload.grant_id, version);
    if (!upload || !grant) return null;
    if (spend) this.sql.exec('UPDATE uploads SET files = files - 1 WHERE hash = ?', hash);
    return { grant: upload.grant_id, language: grant.language === 'es' ? 'es' : 'en', timeZone: grant.zone };
  }

  /** The id carries the client itself, signed, so that registering stores nothing. */
  async registerClient(client: Client): Promise<string> {
    const body = toBase64url(new TextEncoder().encode(JSON.stringify(client)));
    return `${body}.${toBase64url(new Uint8Array(await crypto.subtle.sign('HMAC', await this.signingKey(), new TextEncoder().encode(body))))}`;
  }

  async registeredClient(id: string): Promise<Client | null> {
    const [body, signature, ...rest] = id.split('.');
    if (!body || !signature || rest.length) return null;
    try {
      const valid = await crypto.subtle.verify('HMAC', await this.signingKey(), fromBase64url(signature), new TextEncoder().encode(body));
      return valid ? (JSON.parse(new TextDecoder().decode(fromBase64url(body))) as Client) : null;
    } catch {
      return null;
    }
  }

  private signingKey(): Promise<CryptoKey> {
    this.sql.exec("INSERT OR IGNORE INTO secrets VALUES ('clients', ?)", toHex(crypto.getRandomValues(new Uint8Array(32))));
    const { value } = this.sql.exec<{ value: string }>("SELECT value FROM secrets WHERE name = 'clients'").one();
    return crypto.subtle.importKey('raw', fromHex(value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  }

  /** Changes when the password is removed and created again, which ends every connection. */
  private async passwordVersion(): Promise<string | undefined> {
    return (await this.env.BUCKET.head(PASSWORD_KEY))?.etag;
  }

  private grant(id: string, version: string | undefined) {
    if (!version) return undefined;
    return this.sql.exec<{ client: string; resource: string; language: string; zone: string; used: number }>(
      'SELECT client, resource, language, zone, used FROM grants WHERE id = ? AND password = ?', id, version).toArray()[0];
  }

  private token(hash: string, kind: 'access' | 'refresh', now: number) {
    return this.sql.exec<{ grant_id: string; rotated: number | null }>('SELECT grant_id, rotated FROM tokens WHERE hash = ? AND kind = ? AND expires > ?', hash, kind, now).toArray()[0];
  }

  private issue(grant: string, { tokens, hashes }: Awaited<ReturnType<typeof newTokens>>, now: number): Tokens {
    this.sql.exec("INSERT INTO tokens VALUES (?, ?, 'access', ?, NULL), (?, ?, 'refresh', ?, NULL)", hashes[0], grant, now + ACCESS_MS, hashes[1], grant, now + REFRESH_MS);
    this.sql.exec('UPDATE grants SET used = ? WHERE id = ?', now, grant);
    return tokens;
  }

  private forget(grant: string): void {
    for (const table of ['tokens', 'codes', 'uploads']) this.sql.exec(`DELETE FROM ${table} WHERE grant_id = ?`, grant);
    this.sql.exec('DELETE FROM grants WHERE id = ?', grant);
  }

  private countAttempt(address: string): boolean {
    const now = Date.now();
    this.sql.exec('DELETE FROM attempts WHERE until <= ?', now);
    const count = (key: string) => this.sql.exec<{ count: number }>('SELECT count FROM attempts WHERE address = ?', key).toArray()[0]?.count ?? 0;
    if (count(address) >= ATTEMPTS_PER_ADDRESS || count('*') >= ATTEMPTS_IN_TOTAL) return false;
    for (const key of [address, '*']) {
      this.sql.exec('INSERT INTO attempts VALUES (?, 1, ?) ON CONFLICT (address) DO UPDATE SET count = count + 1', key, now + ATTEMPT_WINDOW_MS);
    }
    return true;
  }

  private clean(now: number): void {
    for (const table of ['codes', 'tokens', 'uploads']) this.sql.exec(`DELETE FROM ${table} WHERE expires <= ?`, now);
    this.sql.exec('DELETE FROM grants WHERE NOT EXISTS (SELECT 1 FROM tokens WHERE grant_id = grants.id) AND NOT EXISTS (SELECT 1 FROM codes WHERE grant_id = grants.id)');
  }
}

export const authStore = (env: Env) => env.AUTH.getByName('reader');

const secret = (prefix: string) => prefix + toBase64url(crypto.getRandomValues(new Uint8Array(32)));

async function newTokens() {
  const tokens: Tokens = { access: secret('avido_at_'), refresh: secret('avido_rt_') };
  return { tokens, hashes: await Promise.all([sha256Hex(tokens.access), sha256Hex(tokens.refresh)]) };
}

async function derive(password: string, salt: Uint8Array, iterations: number, rounds: number): Promise<string> {
  let bits = new TextEncoder().encode(password.normalize('NFKC'));
  for (let round = 0; round < rounds; round++) {
    const key = await crypto.subtle.importKey('raw', bits, 'PBKDF2', false, ['deriveBits']);
    bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
  }
  return toHex(bits);
}

function sameText(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const [x, y] = [encoder.encode(a), encoder.encode(b)];
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}

async function sha256Base64url(text: string): Promise<string> {
  return toBase64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const toBase64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const fromBase64url = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
