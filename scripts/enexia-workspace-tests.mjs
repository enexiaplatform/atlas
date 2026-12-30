import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { command, policyClient } from '../enexia/administration.mjs';
import { fixture } from './enexia-idp-fixture.mjs';
import { launchAddress, loadHome, resolveHint, takeHint } from '../src/enexia/workspace.ts';

const origins = { atlas: 'https://atlas.example.test', memoire: 'https://memoire.example.test' };
const key = () => randomBytes(32).toString('base64url');

test('workspace commands do not accept scope injection, arbitrary URLs, app IDs or credentials', () => {
  const expected = randomUUID();
  const launch = { action: 'launch', expected, revision: 2, target: 'atlas' };
  const landing = { action: 'landing', hint: randomUUID() };
  for (const body of [launch, landing, { action: 'workspace' }]) {
    assert.deepEqual(command(body), body);
    for (const k of ['organizationId', 'subject', 'origin', 'url', 'redirect', 'role']) {
      assert.throws(() => command({ ...body, [k]: expected }));
    }
  }
  for (const target of ['helm', 'toString', '*', '//example.test']) assert.throws(() => command({ ...launch, target }));
  assert.throws(() => command({ ...launch, revision: -2 }));
  assert.throws(() => command({ ...landing, hint: 'expired' }));
});

test('a launch uses only configured roots, live issuer grants and the original login organization', async () => {
  const { org, issuer, userId } = fixture();
  const hint = randomUUID();
  const env = { ENEXIA_ADMIN_ENABLED: 'true', ENEXIA_SSO_ENABLED: 'true', VERCEL_ENV: 'preview',
    ENEXIA_APP_ORIGIN: origins.memoire, ENEXIA_ADMIN_KEYS: JSON.stringify({ [org.id]: key() }),
    ENEXIA_WORKSPACE_ORIGINS: JSON.stringify(origins) };
  const calls = [];
  const config = { env, app: 'memoire', issuer, apiKey: 'public', organizations: [org],
    send: async (url, options) => {
      assert.equal(url, issuer + '/rest/v1/rpc/enexia_control');
      const body = JSON.parse(options.body);
      calls.push(body.p_command.action);
      assert.equal(body.p_user, userId);
      assert.equal(body.p_organization, org.id);
      assert.equal(options.headers.Authorization, 'Bearer verified');
      return Response.json(body.p_command.action === 'launch' ? { hint }
        : { role: 'member', revision: 3, organization: 'North', apps: ['atlas', 'memoire'], features: [] });
    } };
  const actor = { subject: issuer + '#' + userId, accessToken: 'verified', organizationId: org.id };
  const client = policyClient(config);
  const home = await client(actor, { action: 'workspace' });
  assert.deepEqual(home.apps, ['memoire', 'atlas']);
  assert.equal(home.active, org.id);
  assert.deepEqual(Object.keys(home.organizations[0]).sort(), ['id', 'name']);
  const request = { action: 'launch', expected: home.active, target: 'atlas', revision: 3 };
  const { href } = await client(actor, request);
  assert.equal(href, origins.atlas + '/#enexia-home=' + hint);
  await assert.rejects(client(actor, { ...request, expected: randomUUID() }));
  await assert.rejects(client(actor, { ...request, target: 'memoire' }));
  assert.deepEqual(calls, ['workspace', 'launch']);
  const solo = policyClient({ ...config, env: { ...env, ENEXIA_WORKSPACE_ORIGINS: undefined } });
  assert.deepEqual((await solo(actor, { action: 'workspace' })).apps, ['memoire']);
  await assert.rejects(solo(actor, request));
  for (const atlas of [issuer, 'http://example.test', origins.memoire, origins.atlas + '/redirect', 'https://user@example.test']) {
    assert.throws(() => policyClient({ ...config,
      env: { ...env, ENEXIA_WORKSPACE_ORIGINS: JSON.stringify({ ...origins, atlas }) } }));
  }
});

test('arrival removes even malformed hints and cannot send browser credentials or trust an open redirect', async () => {
  const hint = randomUUID();
  const href = origins.memoire + '/#enexia-home=' + hint;
  assert.equal(launchAddress(href, origins.atlas), href);
  let scrubbed = 0;
  assert.equal(takeHint(new URL(href), () => scrubbed++), hint);
  assert.equal(takeHint(new URL(href + '&url=elsewhere'), () => scrubbed++), '');
  assert.equal(scrubbed, 2);
  for (const url of [href + '?code=a', href.replace('https:', 'http:'), href.replace('/#', '/x#'),
    href.replace('//', '//name@'), href.replace(origins.memoire, origins.atlas)]) {
    assert.throws(() => launchAddress(url, origins.atlas));
  }
  const org = { id: randomUUID(), name: 'North' };
  assert.deepEqual(await resolveHint('memoire', hint, async (url, options) => {
    assert.equal(url, '/api/commercial?resource=enexia-admin');
    assert.equal(options.credentials, 'omit');
    assert.ok(!options.headers.has('authorization'));
    assert.deepEqual(JSON.parse(options.body), { action: 'landing', hint });
    return Response.json(org);
  }), org);
  const stale = new AbortController();
  await assert.rejects(loadHome('atlas', undefined, stale.signal, async () => {
    stale.abort();
    return Response.json({ role: 'member', organization: 'North', active: org.id, organizations: [org],
      revision: 2, apps: ['atlas'] });
  }));
});

import { defineApps, marketplace } from '../src/enexia/sdk.ts';
import { apps } from '../src/enexia/platform.ts';

test('SDK validates immutable manifests and supports independent host adapters', async () => {
  const extra = { name: 'Example', purpose: 'Review', available: true };
  for (const item of [{ ...extra, url: 'https://example.org' }, { ...extra, name: '' }, { ...extra, available: 1 }])
    assert.throws(() => defineApps({ extra: item }));
  assert.throws(() => defineApps({ ...apps, extra: apps.memoire }));
  const registry = defineApps({ ...apps, extra });
  assert.ok(Object.isFrozen(registry.extra));
  const expected = randomUUID();
  const signal = new AbortController().signal;
  const client = marketplace(registry, 'extra', expected, 3, async (body, passed) => {
    assert.equal(passed, signal);
    assert.equal(body.expected, expected);
    const write = body.action === 'installation';
    return { revision: write ? 4 : 3, registered: ['extra','atlas'], installed: write ? ['extra','atlas'] : ['extra'] };
  });
  await assert.rejects(client.setInstalled('atlas', true, signal));
  await client.list(signal);
  for (const key of ['extra','helm','memoire']) await assert.rejects(client.setInstalled(key, true, signal));
  assert.equal((await client.setInstalled('atlas', true, signal)).revision, 4);
  await assert.rejects(client.setInstalled('atlas', true, signal));
});

test('marketplace rejects malformed projections, revoked sessions and caller overrides', async () => {
  const expected = randomUUID();
  const body = { action: 'installation', expected, revision: 3, key: 'atlas', enabled: false };
  assert.deepEqual(command(body), body);
  for (const patch of [{ key: 'flow' }, { enabled: 1 }, { key: 'analytics' }, { organizationId: expected }, { actor: expected }])
    assert.throws(() => command({ ...body, ...patch }));
  const signal = new AbortController().signal;
  const data = { revision: 3, registered: ['memoire','atlas'], installed: ['memoire'] };
  for (const patch of [{ revision: 4 }, { members: [] }, { registered: ['memoire','flow'] },
    { installed: ['atlas'] }, { registered: ['memoire','memoire'] }]) {
    const client = marketplace(apps, 'memoire', expected, 3, async () => ({ ...data, ...patch }));
    await assert.rejects(client.list(signal));
  }
  const abort = new AbortController();
  const client = marketplace(apps, 'memoire', expected, 3, async () => { abort.abort(); return data; });
  await assert.rejects(client.list(abort.signal));
});

test('a failed marketplace refresh drops the previous selection before any write', async () => {
  const signal = new AbortController().signal;
  const actions = [];
  const client = marketplace(apps, 'memoire', randomUUID(), 2, async body => {
    actions.push(body.action);
    if (actions.length > 1) throw Error('Unavailable');
    return { revision: 2, registered: ['memoire','atlas'], installed: ['memoire'] };
  });
  await client.list(signal);
  await assert.rejects(client.list(signal));
  await assert.rejects(client.setInstalled('atlas', true, signal), /Unavailable app/);
  assert.deepEqual(actions, ['catalog','catalog']);
});

test('a late catalog cannot rearm a client after a newer read and an uncertain write', async () => {
  const signal = new AbortController().signal;
  const actions = [];
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const client = marketplace(apps, 'atlas', randomUUID(), 3, async body => {
    actions.push(body.action);
    if (actions.length === 1) await slow;
    if (body.action === 'installation') throw Error('Lost response');
    return { revision: 3, registered: ['memoire','atlas'], installed: ['atlas'] };
  });
  const first = client.list(signal);
  await client.list(signal);
  await assert.rejects(client.setInstalled('memoire', true, signal), /Lost response/);
  release();
  await assert.rejects(first, /Stale catalog/);
  await assert.rejects(client.list(signal));
  await assert.rejects(client.setInstalled('memoire', true, signal));
  assert.deepEqual(actions, ['catalog','catalog','installation']);
});

test('a receipt may reorder the catalog but only the selected app may change', async () => {
  const registry = defineApps({ ...apps, extra: { name: 'Example', purpose: 'Review', available: true } });
  const signal = new AbortController().signal;
  for (const [registered, installed, valid] of [
    [['extra','atlas','memoire'], ['extra','memoire','atlas'], true],
    [['extra','atlas','memoire'], ['memoire','atlas'], false],
    [['atlas','memoire'], ['memoire','atlas'], false],
  ]) {
    const client = marketplace(registry, 'memoire', randomUUID(), 1, async body =>
      body.action === 'catalog'
        ? { revision: 1, registered: ['memoire','atlas','extra'], installed: ['memoire','extra'] }
        : { revision: 2, registered, installed });
    await client.list(signal);
    const result = client.setInstalled('atlas', true, signal);
    if (valid) assert.equal((await result).revision, 2);
    else await assert.rejects(result, /Invalid app catalog/);
    await assert.rejects(client.list(signal));
  }
});
