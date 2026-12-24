import { authorize } from '../auth';
import type { Env } from '../env';
import { ApiError, json, readText, respond } from '../http';
import { findClient, matchesRedirect, registerClient } from './clients';
import { languageOf, problemPage, type Problem, signInPage } from './pages';
import { ACCESS_MS, authStore, type Client, MAX_PASSWORD, MIN_PASSWORD, type Tokens } from './store';

export const MCP_PATH = '/mcp';
const SCOPE = 'library';
const MAX_FORM_BYTES = 16 * 1024;
/** Parts of the request that travel through the form. */
const FIELDS = ['response_type', 'client_id', 'redirect_uri', 'state', 'scope', 'code_challenge', 'code_challenge_method', 'resource'] as const;

const RESOURCE_METADATA = '/.well-known/oauth-protected-resource';
const SERVER_METADATA = '/.well-known/oauth-authorization-server';

export const isOAuthPath = (path: string) =>
  path.startsWith('/oauth/') || path === SERVER_METADATA || path === RESOURCE_METADATA || path === RESOURCE_METADATA + MCP_PATH;

/** OAuth 2.1 for the MCP server: discovery, registration, sign-in and tokens. */
export async function handleOAuth(request: Request, env: Env): Promise<Response> {
  const { origin, pathname } = new URL(request.url);
  const only = (...methods: string[]) => {
    if (!methods.includes(request.method)) throw new ApiError('method_not_allowed');
  };
  switch (pathname) {
    case RESOURCE_METADATA:
    case RESOURCE_METADATA + MCP_PATH:
      only('GET');
      return json({
        resource: origin + MCP_PATH,
        authorization_servers: [origin],
        scopes_supported: [SCOPE],
        bearer_methods_supported: ['header'],
        resource_name: 'Ávido',
      });
    case SERVER_METADATA:
      only('GET');
      return json({
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        revocation_endpoint: `${origin}/oauth/revoke`,
        scopes_supported: [SCOPE],
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none'],
        revocation_endpoint_auth_methods_supported: ['none'],
        code_challenge_methods_supported: ['S256'],
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
      });
    case '/oauth/register': {
      only('POST');
      const client = await registerClient(request, env);
      return client ? json(client, 201) : oauthError('invalid_client_metadata');
    }
    case '/oauth/authorize':
      only('GET', 'POST');
      return showSignIn(request, env);
    case '/oauth/token':
      only('POST');
      return giveTokens(await readForm(request), origin, env);
    case '/oauth/revoke': {
      only('POST');
      const form = await readForm(request);
      await authStore(env).revokeToken(form.get('token') ?? '', form.get('client_id') ?? '');
      // RFC 7009: the answer does not tell whether the token existed.
      return respond(null, 200);
    }
    default:
      throw new ApiError('not_found');
  }
}

/** 401 that tells an MCP client where to sign in. */
export function challenge(request: Request, invalid: boolean): Response {
  const { origin } = new URL(request.url);
  return respond(JSON.stringify({ error: 'unauthorized' }), 401, {
    'Content-Type': 'application/json; charset=utf-8',
    'WWW-Authenticate': `Bearer ${invalid ? 'error="invalid_token", ' : ''}resource_metadata="${origin}${RESOURCE_METADATA}${MCP_PATH}", scope="${SCOPE}"`,
  });
}

const oauthError = (error: string, status = 400) => json({ error }, status);

async function readForm(request: Request): Promise<URLSearchParams> {
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get('Content-Type') ?? '')) throw new ApiError('invalid');
  return new URLSearchParams(await readText(request, MAX_FORM_BYTES));
}

/** The server has one resource. Some clients name the server and not the endpoint. */
function readResource(value: string | null, origin: string): string | undefined {
  const resource = origin + MCP_PATH;
  return value === null || [resource, `${resource}/`, origin, `${origin}/`].includes(value) ? resource : undefined;
}

async function showSignIn(request: Request, env: Env): Promise<Response> {
  const { origin, searchParams } = new URL(request.url);
  const lang = languageOf(request);
  const form = request.method === 'POST' ? await readForm(request) : undefined;
  const params = form ?? searchParams;

  // Until the client and its address are known to match, nothing is sent back to it.
  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';
  const client: Client | undefined = clientId ? await findClient(clientId, env) : undefined;
  if (!client || !matchesRedirect(client.redirects, redirectUri)) return problemPage(lang, 'client');

  const back = (answer: Record<string, string>) => {
    const url = new URL(redirectUri);
    const state = params.get('state');
    for (const [key, value] of Object.entries({ ...answer, ...(state === null ? {} : { state }), iss: origin })) url.searchParams.set(key, value);
    return url.href;
  };
  const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });

  const codeChallenge = params.get('code_challenge') ?? '';
  const resource = readResource(params.get('resource'), origin);
  if (params.get('response_type') !== 'code') return redirect(back({ error: 'unsupported_response_type' }));
  if (!/^[\w-]{43}$/.test(codeChallenge) || params.get('code_challenge_method') !== 'S256') return redirect(back({ error: 'invalid_request' }));
  if (!resource) return redirect(back({ error: 'invalid_target' }));

  const store = authStore(env);
  const fields = Object.fromEntries(FIELDS.flatMap((name) => (params.get(name) === null ? [] : [[name, params.get(name) ?? '']])));
  const { protocol, host } = new URL(redirectUri);
  const show = (create: boolean, problem?: Problem, status?: number) => signInPage({
    lang, client: client.name, destination: host && /^https?:$/.test(protocol) ? host : protocol.slice(0, -1), fields, cancel: back({ error: 'access_denied' }), create, problem, status,
  });
  if (!form) return show(!(await store.hasPassword()));

  const password = form.get('password') ?? '';
  if (form.get('action') === 'create') {
    // Without the token, anybody who found the address could take the library first.
    try {
      await authorize(form.get('server_token')?.trim(), env);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      return show(!(await store.hasPassword()), error.code === 'not_configured' ? 'not_configured' : 'token', 403);
    }
    if (!isPassword(password)) return show(!(await store.hasPassword()), 'short', 400);
    if (!(await store.createPassword(password))) return show(false, 'exists', 409);
  }

  const result = await store.signIn(password.slice(0, MAX_PASSWORD), request.headers.get('CF-Connecting-IP') ?? 'unknown', {
    clientId,
    clientName: client.name || host || protocol,
    redirectUri,
    challenge: codeChallenge,
    resource,
    language: lang,
    timeZone: (request.cf?.timezone as string | undefined) ?? 'UTC',
  });
  if ('code' in result) return redirect(back({ code: result.code }));
  if (result.error === 'missing') return show(true);
  return show(false, result.error, result.error === 'locked' ? 429 : 403);
}

export const isPassword = (value: unknown): value is string => typeof value === 'string' && value.length >= MIN_PASSWORD && value.length <= MAX_PASSWORD;

async function giveTokens(form: URLSearchParams, origin: string, env: Env): Promise<Response> {
  const clientId = form.get('client_id');
  const resource = readResource(form.get('resource'), origin);
  if (!clientId) return oauthError('invalid_client', 401);
  if (!resource) return oauthError('invalid_target');

  let tokens: Tokens | null;
  switch (form.get('grant_type')) {
    case 'authorization_code': {
      const [code, verifier] = [form.get('code'), form.get('code_verifier')];
      if (!code || !verifier || !/^[\w.~-]{43,128}$/.test(verifier)) return oauthError('invalid_request');
      tokens = await authStore(env).exchangeCode({ code, verifier, clientId, redirectUri: form.get('redirect_uri') ?? undefined, resource });
      break;
    }
    case 'refresh_token': {
      const token = form.get('refresh_token');
      if (!token) return oauthError('invalid_request');
      tokens = await authStore(env).refresh({ token, clientId, resource });
      break;
    }
    default:
      return oauthError('unsupported_grant_type');
  }
  if (!tokens) return oauthError('invalid_grant');
  return json({ access_token: tokens.access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: tokens.refresh, scope: SCOPE });
}
