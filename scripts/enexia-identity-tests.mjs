import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fixture } from './enexia-idp-fixture.mjs';
import { createIdentity } from '../enexia/identity.mjs';

function config(idp, app = 'memoire') {
  return {
    app, origin: 'https://' + app + '.example.test',
    callbackPath: app === 'memoire' ? '/enexia/callback' : '/api/enexia/callback',
    issuer: idp.issuer, apiKey: idp.apiKey, secret: idp.secret,
    organizations: [idp.org], fetchImpl: idp.fetchImpl,
  };
}

test('one simulated provider login, two independent PKCE grants, same verified subject and organization', async () => {
  const idp = fixture();
  const sessions = [];
  for (const app of ['memoire', 'atlas']) {
    const localId = randomUUID();
    const client = createIdentity({ ...config(idp, app), organizations: [{ ...idp.org, localId }] });
    const { id, name } = idp.org;
    assert.deepEqual(client.list(), [{ id, name }]);
    const { url, cookie } = await client.start(id);
    const code = idp.login(url);
    const session = await client.finish(code, cookie);
    assert.equal(session.subject, idp.issuer + '#' + idp.userId);
    assert.equal(session.organizationId, id);
    assert.equal(client.localId(id), localId);
    assert.equal(session.localOrganizationId, localId);
    assert.ok(session.expiresAt > Date.now() / 1000);
    await assert.rejects(client.finish(code, cookie));
    sessions.push(session);
  }
  assert.deepEqual(idp.redirects, [
    'https://memoire.example.test/enexia/callback',
    'https://atlas.example.test/api/enexia/callback',
  ]);
  assert.equal(idp.prompts(), 1);
  assert.notEqual(sessions[0].localOrganizationId, sessions[1].localOrganizationId);
  assert.notEqual(sessions[0].accessToken, sessions[1].accessToken);
  assert.notEqual(sessions[0].refreshToken, sessions[1].refreshToken);
});

test('an app sees only organizations that enable it and cannot request another tenant', async () => {
  const idp = fixture();
  const other = { ...idp.org, id: randomUUID(), providerId: randomUUID(), name: 'Private', apps: ['atlas'] };
  const client = createIdentity({ ...config(idp), organizations: [idp.org, other] });
  assert.equal(client.list().length, 1);
  await assert.rejects(client.start(other.id));
  await assert.rejects(client.start('unlisted'));
  assert.deepEqual(idp.redirects, []);
});

test('configuration rejects mixed trust domains, duplicate routes and unavailable apps', () => {
  const idp = fixture(), base = config(idp);
  for (const patch of [
    { app: 'helm' }, { secret: 'short' }, { issuer: 'http://id.example.test' },
    { origin: idp.issuer }, { callbackPath: '//other.example.test/callback' },
    { origin: 'https://user@memoire.example.test' }, { apiKey: 'sb_secret_example' },
    { organizations: [] }, { organizations: [{ ...idp.org, apps: ['flow'] }] },
    { organizations: [idp.org, { ...idp.org, id: randomUUID() }] },
    { organizations: [idp.org, { ...idp.org, providerId: randomUUID() }] },
  ]) assert.throws(() => createIdentity({ ...base, ...patch }));
});

test('a transaction is bound to its app, host, issuer, callback, provider, secret and PKCE verifier', async () => {
  const idp = fixture(), base = config(idp), client = createIdentity(base);
  const { url, cookie } = await client.start(idp.org.id);
  const code = idp.login(url);
  for (const patch of [
    { app: 'atlas' }, { origin: 'https://other.example.test' },
    { issuer: 'https://other.example.test' }, { callbackPath: '/other' },
    { organizations: [{ ...idp.org, localId: randomUUID() }] },
    { secret: fixture().secret }, { organizations: [{ ...idp.org, providerId: randomUUID() }] },
  ]) await assert.rejects(createIdentity({ ...base, ...patch }).finish(code, cookie));
  await assert.rejects(client.finish(code, cookie.slice(2)));
  await assert.rejects(client.finish(code, (await client.start(idp.org.id)).cookie));
  await assert.rejects(client.finish(['duplicate', code], cookie));
  assert.equal((await client.finish(code, cookie)).userId, idp.userId);
});

test('a transaction expires after five minutes even if the cookie was retained', async (t) => {
  const idp = fixture(), client = createIdentity(config(idp));
  const { url, cookie } = await client.start(idp.org.id);
  const later = Date.now() + 300000;
  t.mock.method(Date, 'now', () => later);
  await assert.rejects(client.finish(idp.login(url), cookie));
});

test('only an authenticated, current and unambiguous SAML grant can enter the adapter', async () => {
  for (const claims of [
    { amr: [] }, { amr: [{ method: 'password' }] },
    { amr: [{ method: 'sso/saml', provider: randomUUID() }] },
    { sub: randomUUID() }, { exp: 1 }, { iss: 'https://other.example.test/auth/v1' },
    { aud: 'other' }, { role: 'anon' }, null, 'twice',
  ]) {
    const options = { claims, rejectUser: claims === null };
    const idp = fixture(options);
    if (claims === 'twice') {
      const amr = { method: 'sso/saml', provider: idp.org.providerId };
      Object.assign(idp, fixture({ org: idp.org, claims: { amr: [amr, amr] } }));
    }
    const client = createIdentity(config(idp));
    const { url, cookie } = await client.start(idp.org.id);
    await assert.rejects(client.finish(idp.login(url), cookie));
  }
});

test('provider URLs cannot downgrade HTTPS or contain credentials', async () => {
  const idp = fixture();
  for (const url of ['http://id.example.test', 'https://user@id.example.test', '/relative']) {
    const client = createIdentity({ ...config(idp), fetchImpl: async () => Response.json({ url }) });
    await assert.rejects(client.start(idp.org.id));
  }
});
