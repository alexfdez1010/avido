import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Response } from 'miniflare';
import { errorOf, type Server, sha256, startServer } from './helpers.ts';
import { call, exchange, newRequest, NO_AUTH, PASSWORD, post, refresh, register, rpc, send, setPassword, signIn, TOKEN } from './mcp-client.ts';

let server: Server;
const documents: Record<string, () => Response> = {};
before(async () => {
  server = await startServer({ upstream: (url) => documents[url.href]?.() ?? new Response('no', { status: 404 }) });
});
after(() => server.stop());
beforeEach(async () => {
  await server.bucket.delete('auth/password.json');
});

const LIST = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

test('a client finds where to sign in from the 401', async () => {
  const refused = await rpc(server, 'nope', LIST);
  assert.equal(refused.status, 401);
  const origin = server.base.origin;
  const metadata = /resource_metadata="([^"]+)"/.exec(refused.headers.get('WWW-Authenticate') ?? '')?.[1];
  assert.equal(metadata, `${origin}/.well-known/oauth-protected-resource/mcp`);
  const resource = (await (await send(server, new URL(metadata ?? '').pathname)).json()) as { resource: string; authorization_servers: string[] };
  assert.equal(resource.resource, `${origin}/mcp`);
  assert.deepEqual(resource.authorization_servers, [origin]);
  const issuer = (await (await send(server, '/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>;
  assert.equal(issuer.issuer, origin);
  assert.deepEqual(issuer.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(issuer.token_endpoint_auth_methods_supported, ['none']);
});

test('the token of the devices does not open the MCP server, nor the other way round', async () => {
  await setPassword(server);
  assert.equal((await rpc(server, TOKEN, LIST)).status, 401);
  const { access_token } = await signIn(server);
  assert.equal((await rpc(server, access_token, LIST)).status, 200);
  assert.deepEqual(await errorOf(await server.request('/v1/status', { headers: { Authorization: `Bearer ${access_token}` } })), [401, 'unauthorized']);
});

test('the password is created once and only by whoever has the token', async () => {
  const { body: { client_id } } = await register(server);
  const { fields } = newRequest(server, client_id);
  const page = await send(server, `/oauth/authorize?${new URLSearchParams(fields)}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /name="server_token"/);

  const create = (server_token: string, password: string) => post(server, '/oauth/authorize', { ...fields, server_token, password, action: 'create' });
  assert.equal((await create('', PASSWORD)).status, 403);
  assert.equal((await create('avido_wrong', PASSWORD)).status, 403);
  assert.equal((await create(TOKEN, 'short')).status, 400);
  assert.equal(await server.bucket.head('auth/password.json'), null);

  assert.equal((await create(TOKEN, PASSWORD)).status, 303);
  const stored = await (await server.bucket.get('auth/password.json'))?.text();
  assert.ok(stored && !stored.includes(PASSWORD));

  assert.equal((await create(TOKEN, 'another password')).status, 409);
  assert.deepEqual(await errorOf(await setPassword(server, 'another password')), [412, 'conflict']);
  assert.doesNotMatch(await (await send(server, `/oauth/authorize?${new URLSearchParams(fields)}`)).text(), /server_token/);
  assert.equal((await post(server, '/oauth/authorize', { ...fields, password: 'another password', action: 'sign-in' })).status, 403);
  await signIn(server);
});

test('two simultaneous passwords leave only one', async () => {
  const statuses = await Promise.all([setPassword(server, 'the first password'), setPassword(server, 'the second password')].map(async (answer) => (await answer).status));
  assert.deepEqual(statuses.sort(), [204, 412]);
});

test('the app sees the address, the password and the connections, and can end them', async () => {
  const settings = async () => (await (await server.request('/v1/mcp')).json()) as { url: string; password: boolean; connections: { id: string; name: string }[] };
  assert.deepEqual(await settings(), { url: `${server.base.origin}/mcp`, password: false, connections: [] });
  assert.deepEqual(await errorOf(await server.request('/v1/mcp', { headers: NO_AUTH })), [401, 'unauthorized']);
  assert.deepEqual(await errorOf(await server.request('/v1/mcp/password', { method: 'PUT', headers: NO_AUTH, body: '{}' })), [401, 'unauthorized']);
  assert.deepEqual(await errorOf(await setPassword(server, 'short')), [400, 'invalid']);

  await setPassword(server);
  const session = await signIn(server);
  const { password, connections } = await settings();
  assert.equal(password, true);
  assert.deepEqual(connections.map(({ name }) => name), ['Test client']);
  assert.equal((await server.request(`/v1/mcp/connections/${connections[0]?.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await rpc(server, session.access_token, LIST)).status, 401);
  assert.equal((await refresh(server, session)).status, 400);
  assert.deepEqual((await settings()).connections, []);
});

test('removing the password ends every connection', async () => {
  await setPassword(server);
  const { access_token } = await signIn(server);
  await server.bucket.delete('auth/password.json');
  assert.equal((await rpc(server, access_token, LIST)).status, 401);
  await setPassword(server);
  assert.equal((await rpc(server, access_token, LIST)).status, 401);
});

test('a code works once, for its client, address and verifier', async () => {
  await setPassword(server);
  const clientId = (await register(server)).body.client_id;
  const newCode = async () => {
    const { fields, verifier } = newRequest(server, clientId);
    const answer = await post(server, '/oauth/authorize', { ...fields, password: PASSWORD, action: 'sign-in' });
    return { code: new URL(answer.headers.get('Location') ?? '').searchParams.get('code') ?? '', code_verifier: verifier, client_id: clientId };
  };
  const other = (await register(server, ['https://other.example/cb'])).body.client_id;
  const changes: Record<string, string>[] = [{ code_verifier: 'x'.repeat(43) }, { client_id: other }, { redirect_uri: 'http://localhost:4321/other' }, { code: 'nope' }];
  for (const change of changes) {
    assert.deepEqual(await errorOf(await exchange(server, { ...(await newCode()), ...change })), [400, 'invalid_grant'], JSON.stringify(change));
  }
  assert.deepEqual(await errorOf(await exchange(server, { ...(await newCode()), resource: 'https://other.example/mcp' })), [400, 'invalid_target']);

  const used = await signIn(server, clientId);
  assert.deepEqual(await errorOf(await exchange(server, { code: used.code, code_verifier: used.verifier, client_id: clientId })), [400, 'invalid_grant']);
  assert.equal((await rpc(server, used.access_token, LIST)).status, 401, 'a repeated code ends the connection');
});

test('refreshing gives new tokens, and only to the same client', async () => {
  await setPassword(server);
  const session = await signIn(server);
  const other = (await register(server, ['https://other.example/cb'])).body.client_id;
  assert.deepEqual(await errorOf(await refresh(server, { ...session, clientId: other })), [400, 'invalid_grant']);
  const answer = await refresh(server, session);
  assert.equal(answer.status, 200);
  const next = (await answer.json()) as { access_token: string; refresh_token: string };
  assert.notEqual(next.refresh_token, session.refresh_token);
  assert.equal((await rpc(server, next.access_token, LIST)).status, 200);
  assert.equal((await refresh(server, session)).status, 200, 'a repeated request right after is a lost answer');

  assert.equal((await post(server, '/oauth/revoke', { token: next.refresh_token, client_id: session.clientId })).status, 200);
  assert.equal((await rpc(server, next.access_token, LIST)).status, 401);
});

test('never redirects to an address the client did not register', async () => {
  const { body: { client_id } } = await register(server, ['https://good.example/cb', 'http://127.0.0.1/cb']);
  const authorize = (redirect_uri: string, id = client_id) => send(server, `/oauth/authorize?${new URLSearchParams({ ...newRequest(server, id).fields, redirect_uri })}`);
  for (const uri of ['https://evil.example/cb', 'https://good.example/cb/', 'https://good.example/cb?x=1', 'http://good.example/cb', 'http://127.0.0.1:99/other', 'http://localhost/cb', '']) {
    const answer = await authorize(uri);
    assert.equal(answer.status, 400, uri);
    assert.equal(answer.headers.get('Location'), null);
    await answer.body?.cancel();
  }
  assert.equal((await authorize('https://good.example/cb')).status, 200);
  assert.equal((await authorize('http://127.0.0.1:5000/cb')).status, 200);
  assert.equal((await authorize('https://good.example/cb', `${client_id}x`)).status, 400);
  const [, signature] = client_id.split('.');
  const forged = Buffer.from(JSON.stringify({ name: 'x', redirects: ['https://evil.example/cb'] })).toString('base64url');
  assert.equal((await authorize('https://evil.example/cb', `${forged}.${signature}`)).status, 400);

  for (const uri of ['javascript:alert(1)', 'data:text/html,x', 'http://evil.example/cb', 'https://a.example/#x', 'nonsense']) {
    assert.equal((await register(server, [uri])).status, 400, uri);
  }
  assert.equal((await register(server, ['cursor://anysphere.cursor-mcp/oauth/callback'])).status, 201);
});

test('tells the client about its own mistakes', async () => {
  const { body: { client_id } } = await register(server);
  const wrong = async (change: Record<string, string>) => {
    const answer = await send(server, `/oauth/authorize?${new URLSearchParams({ ...newRequest(server, client_id).fields, ...change })}`);
    assert.equal(answer.status, 303);
    return new URL(answer.headers.get('Location') ?? '').searchParams.get('error');
  };
  assert.equal(await wrong({ code_challenge_method: 'plain' }), 'invalid_request');
  assert.equal(await wrong({ code_challenge: '' }), 'invalid_request');
  assert.equal(await wrong({ response_type: 'token' }), 'unsupported_response_type');
  assert.equal(await wrong({ resource: 'https://other.example/mcp' }), 'invalid_target');
});

test('accepts clients described by a document at their address', async () => {
  const id = 'https://client.example/oauth.json';
  const authorize = (client: string) => send(server, `/oauth/authorize?${new URLSearchParams(newRequest(server, client).fields)}`);
  documents[id] = () => Response.json({ client_id: id, client_name: 'Nice <b>client</b>', redirect_uris: ['http://localhost/callback'] });
  const page = await (await authorize(id)).text();
  assert.match(page, /Nice &lt;b&gt;client&lt;\/b&gt; \(client\.example\)/);
  assert.doesNotMatch(page, /<b>/);

  documents[id] = () => Response.json({ client_id: 'https://client.example/other.json', redirect_uris: ['http://localhost/callback'] });
  assert.equal((await authorize(id)).status, 400);
  documents[id] = () => new Response(null, { status: 302, headers: { Location: 'https://client.example/other.json' } });
  assert.equal((await authorize(id)).status, 400);
  documents[id] = () => Response.json({ client_id: id, redirect_uris: ['http://localhost/callback'], padding: 'x'.repeat(20_000) });
  assert.equal((await authorize(id)).status, 400);
  for (const address of ['https://127.0.0.1/x.json', 'https://localhost/x.json', 'https://client.example:8443/x.json', 'https://client.example/', 'https://server.internal/x']) {
    assert.equal((await authorize(address)).status, 400, address);
  }
});

test('the page cannot be framed, runs no foreign script and keeps the language of the reader', async () => {
  const { body: { client_id } } = await register(server);
  const { fields } = newRequest(server, client_id, { state: '"><script>alert(1)</script>' });
  const page = await send(server, `/oauth/authorize?${new URLSearchParams(fields)}`, { headers: { 'Accept-Language': 'es-ES,es;q=0.9' } });
  const policy = page.headers.get('Content-Security-Policy') ?? '';
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  const html = await page.text();
  assert.match(html, /<html lang="es">/);
  assert.doesNotMatch(html, /<script>alert/);
});

test('stops guessing after ten attempts from one address', async () => {
  const guarded = await startServer();
  try {
    await setPassword(guarded);
    const { body: { client_id } } = await register(guarded);
    const guess = async (password: string, address: string) =>
      (await post(guarded, '/oauth/authorize', { ...newRequest(guarded, client_id).fields, password, action: 'sign-in' }, { 'CF-Connecting-IP': address })).status;
    for (let i = 0; i < 10; i++) assert.equal(await guess(`wrong ${i}`, '192.0.2.1'), 403);
    assert.equal(await guess(PASSWORD, '192.0.2.1'), 429);
    assert.equal(await guess(PASSWORD, '192.0.2.2'), 303);
  } finally {
    await guarded.stop();
  }
});

test('without TOKEN_HASH nobody can create the password', async () => {
  const unconfigured = await startServer({ tokenHash: null });
  try {
    const { body: { client_id } } = await register(unconfigured);
    const answer = await post(unconfigured, '/oauth/authorize', { ...newRequest(unconfigured, client_id).fields, server_token: TOKEN, password: PASSWORD, action: 'create' });
    assert.equal(answer.status, 403);
    assert.equal(await unconfigured.bucket.head('auth/password.json'), null);
  } finally {
    await unconfigured.stop();
  }
});

test('an upload link only adds books, and ends with its connection', async () => {
  await setPassword(server);
  const { access_token } = await signIn(server);
  const { upload_page } = await call(server, access_token, 'create_upload_link');
  const path = new URL(upload_page).pathname;
  assert.equal((await send(server, path)).status, 200);
  const put = (name: string, body: string) => send(server, `${path}/${encodeURIComponent(name)}`, { method: 'PUT', body });
  const added = await put('El año.txt', 'Érase una vez');
  assert.equal(added.status, 201);
  assert.equal(((await added.json()) as { title: string }).title, 'El año');
  assert.ok(await server.bucket.head(`books/${sha256(`El año.txt:${Buffer.byteLength('Érase una vez')}`)}`));
  assert.deepEqual(await errorOf(await put('fake.epub', 'not a zip')), [400, 'invalid']);
  assert.deepEqual(await errorOf(await put('app.exe', 'x')), [400, 'invalid']);
  assert.equal(await server.bucket.head(`books/${sha256('fake.epub:9')}`), null);
  assert.deepEqual(await errorOf(await send(server, `/upload/${'a'.repeat(43)}/x.txt`, { method: 'PUT', body: 'x' })), [404, 'not_found']);

  const { connections } = (await (await server.request('/v1/mcp')).json()) as { connections: { id: string }[] };
  for (const { id } of connections) await server.request(`/v1/mcp/connections/${id}`, { method: 'DELETE' });
  assert.deepEqual(await errorOf(await put('b.txt', 'x')), [404, 'not_found']);
});
