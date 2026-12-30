import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fixture } from './enexia-idp-fixture.mjs';
import { createExchange } from '../enexia/exchange.mjs';
import { analyticsId, searchId, activityId, operations, workflowId } from '../enexia/contracts.mjs';

const key = () => randomBytes(32).toString('base64url');
const metadata = { title: 'Report', domain: 'Lab', assetType: 'Study', evidenceCount: 2, reviewDate: null };
const event = { id: randomUUID(), seq: '9007199254740995', version: 4, occurredAt: '2026-01-01T00:00:00.000Z' };
const invalidations = { events: [event], next: event.seq };

function pair() {
  const { issuer, org, userId, secret } = fixture();
  const localId = randomUUID();
  const session = { userId, subject: issuer + '#' + userId, organizationId: org.id,
    providerId: org.providerId, expiresAt: Math.floor(Date.now() / 1000) + 600 };
  const pin = { workspaceId: randomUUID(), assetId: randomUUID(), version: 3 };
  const route = { entities: true, workflows: [workflowId, activityId, searchId, analyticsId], organizationId: org.id, workspaceId: pin.workspaceId, atlasOrigin: 'https://atlas.example.test',
    consumerId: randomUUID(), secret: key() };
  const server = createExchange({ app: 'atlas', workflowsEnabled: true, origin: route.atlasOrigin,
    issuer, organizations: [{ ...org, localId }], routes: [route] });
  const config = { app: 'memoire', workflowsEnabled: true, origin: 'https://memoire.example.test', issuer, organizations: [org],
    ssoSecret: secret, routes: [{ ...route, consumerKey: key() }] };
  const client = createExchange(config);
  return { session, pin, server, client, localId, config };
}

// Match the checked-in wire shapes to actual requests and responses in both directions.
test('every enabled operation matches its OpenAPI contract and round-trips without user credentials', async () => {
  const doc = JSON.parse(readFileSync(new URL('../enexia/openapi.json', import.meta.url)));
  function shape(schema, data) {
    if (schema.$ref) return shape(doc.components.schemas[schema.$ref.split('/').pop()], data);
    if (schema.oneOf) {
      const candidates = schema.oneOf.filter(item => item.properties.status.const === data.status);
      assert.equal(candidates.length, 1);
      return shape(candidates[0], data);
    }
    if (schema.const !== undefined) assert.equal(data, schema.const);
    if (schema.properties) {
      assert.equal(schema.additionalProperties, false);
      assert.deepEqual(Object.keys(data).sort(), [...schema.required].sort());
      for (const field of Object.keys(data)) shape(schema.properties[field], data[field]);
    }
    if (schema.items) data.forEach(item => shape(schema.items, item));
  }
  assert.deepEqual(Object.keys(doc.paths).sort(), Object.values(operations).map(op => op.path).sort());
  for (const [name, op] of Object.entries(operations)) {
    const { session, pin, server, config, localId } = pair();
    const api = doc.paths[op.path].post;
    assert.equal(api.operationId, name);
    const secondary = { assetId: randomUUID(), version: 1 };
    const asOf = new Date().toISOString().slice(0, 10);
    const data = name === 'portfolio' ? { asOf, releases: 2, evidence: 3, due: 1, undated: 1 }
      : name === 'evidence' ? { current: metadata, related: [{ ...secondary, metadata }] }
      : name === 'search' ? { items: [
      { source: 'atlas', id: pin.assetId, title: 'Report', category: 'Research', domain: 'Market', version: 3 },
      { source: 'memoire', id: randomUUID(), title: 'Report notes', category: 'fact', domain: null, version: null },
    ] } : op.workflow === activityId ? {
      title: null, releasedAt: '2025-01-01T00:00:00.000Z', signal: { status: 'invalidated', event },
      reads: [{ kind: 'changed', at: event.occurredAt, source: 'memoire' }],
    } : name === 'inspect' ? { status: 'invalidated', event }
      : name === 'events' ? invalidations : metadata;
    const client = createExchange({ ...config, fetchImpl: async (url, options) => {
      assert.equal(url, config.routes[0].atlasOrigin + op.path);
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.cache, 'no-store');
      assert.ok(!JSON.stringify(options).includes('private-token'));
      const body = JSON.parse(options.body);
      shape(api.requestBody.content['application/json'].schema, body);
      const actor = server.verify(name, body, options.headers);
      assert.equal(actor.subject, session.subject);
      assert.equal(actor.localOrganizationId, localId);
      const response = server.respond(actor.request, data);
      shape(api.responses['200'].content['application/json'].schema, response);
      return Response.json(response);
    } });
    const input = name === 'portfolio' ? { workspaceId: pin.workspaceId, asOf }
      : name === 'evidence' ? { ...pin, related: [secondary] }
      : name === 'search' ? { workspaceId: pin.workspaceId, query: 'Report' }
      : name === 'events' ? { ...pin, after: '9007199254740994' }
      : name === 'seen' ? { ...pin, kind: 'changed' } : pin;
    assert.deepEqual(await client.call(name, { ...session, accessToken: 'private-token' }, input), data);
  }
});

test('a directory entry alone grants no route or arbitrary application permissions', () => {
  const { client, config, pin, session } = pair();
  const route = config.routes[0];
  const org = config.organizations[0];
  const other = { ...org, id: randomUUID(), providerId: randomUUID() };
  const second = { ...route, organizationId: other.id, workspaceId: randomUUID(), consumerId: randomUUID(),
    consumerKey: key(), secret: key() };
  const shared = { ...config, organizations: [org, other], routes: [route, second] };
  const two = createExchange(shared);
  const otherSession = { ...session, organizationId: other.id, providerId: other.providerId };
  const otherPin = { ...pin, workspaceId: second.workspaceId };
  assert.ok(two.prepare('resolve', otherSession, otherPin));
  assert.throws(() => two.prepare('resolve', session, otherPin));
  assert.throws(() => two.prepare('resolve', otherSession, pin));
  for (const change of [{ organizationId: other.id }, { providerId: other.providerId },
    { subject: 'wrong' }, { expiresAt: 0 }]) assert.equal(client.supports({ ...session, ...change }), false);
  for (const change of [{ workspaceId: route.workspaceId }, { consumerId: route.consumerId },
    { secret: route.secret }, { secret: config.ssoSecret }, { consumerKey: route.consumerKey },
    { atlasOrigin: 'http://atlas.example.test' }]) {
    assert.throws(() => createExchange({ ...shared, routes: [route, { ...second, ...change }] }));
  }
  assert.throws(() => createExchange({ ...config, organizations: [{ ...org, apps: ['memoire'] }] }));
  assert.throws(() => client.prepare('write', session, pin));
  assert.throws(() => client.prepare('resolve', session, { ...pin, owner: session.userId }));
});

test('request binds both principals, organization, asset pin, expiry and operation', () => {
  const { session, pin, client, server } = pair();
  const { body, headers } = client.prepare('resolve', session, pin);
  assert.equal(body.expiresAt - body.issuedAt, 30);
  for (const change of [{ source: 'helm' }, { target: 'forge' }, { providerId: randomUUID() },
    { organizationId: randomUUID() }, { userId: randomUUID() }, { workspaceId: randomUUID() },
    { requestId: randomUUID() }, { consumerId: randomUUID() }, { issuer: 'https://other.example.test' },
    { payload: { ...body.payload, version: 4 } }, { expiresAt: body.issuedAt }, { role: 'admin' }]) {
    assert.throws(() => server.verify('resolve', { ...body, ...change }, headers));
  }
  assert.throws(() => server.verify('events', body, headers));
  assert.throws(() => server.verify('resolve', body, { ...headers, authorization: 'Bearer ' + key() }));
  assert.throws(() => server.respond(body, metadata));
  const { request } = server.verify('resolve', body, headers);
  assert.throws(() => server.respond(request, { ...metadata, description: 'private' }));
  assert.throws(() => server.respond(request, metadata));
});

test('expired authentic reads and replies fail even with valid signatures', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const { session, pin, client, server } = pair();
  const { body, headers } = client.prepare('resolve', { ...session, expiresAt: Math.floor(Date.now()/1000) + 2 }, pin);
  const { request } = server.verify('resolve', body, headers);
  t.mock.timers.tick(2000);
  assert.throws(() => server.verify('resolve', body, headers));
  assert.throws(() => server.respond(request, metadata));
});

test('client rejects altered, mismatched, oversized and replayed replies', async () => {
  const { session, pin, server, config } = pair();
  let previous;
  let transform = value => Response.json(value);
  const client = createExchange({ ...config, fetchImpl: async (_, { headers, body }) => {
    const { request } = server.verify('resolve', JSON.parse(body), headers);
    const response = server.respond(request, metadata);
    previous ??= structuredClone(response);
    return transform(response);
  } });
  assert.deepEqual(await client.call('resolve', session, pin), metadata);
  for (transform of [
    () => Response.json(previous),
    reply => Response.json({ ...reply, signature: key() }),
    reply => { reply.message.workspaceId = randomUUID(); return Response.json(reply); },
    reply => { reply.message.data = { ...metadata, title: 'Other' }; return Response.json(reply); },
    reply => Response.json({ ...reply, private: 'x' }),
    reply => new Response(JSON.stringify(reply).padEnd(16385), { headers: { 'content-type': 'application/json' } }),
    () => new Response(null, { status: 302 }),
  ]) await assert.rejects(client.call('resolve', session, pin), /exchange unavailable/);
});

test('cursor stays lossless and no empty page skips a withdrawal', () => {
  const { session, pin, server, client } = pair();
  const prepare = after => client.prepare('events', session, { ...pin, after });
  for (const bad of [1, '01', '-1', '1.5', '9223372036854775808']) assert.throws(() => prepare(bad));
  const { body, headers } = prepare(event.seq);
  const respond = data => server.respond(server.verify('events', body, headers).request, data);
  assert.throws(() => respond(invalidations));
  assert.throws(() => respond({ events: [], next: '9007199254740996' }));
  assert.ok(respond({ events: [], next: event.seq }));
});

test('read receipts are grant-bound, unique, and cannot carry private fields or fabricated sources', () => {
  const { session, pin, client, server, config } = pair();
  const limited = createExchange({ ...config, routes: [{ ...config.routes[0], workflows: [workflowId] }] });
  assert.throws(() => limited.prepare('activity', session, pin));
  assert.throws(() => limited.prepare('seen', session, { ...pin, kind: 'changed' }));
  for (const input of [{ ...pin, kind: 'watching' }, { ...pin, kind: 'changed', source: 'atlas' }])
    assert.throws(() => client.prepare('seen', session, input));
  const { body, headers } = client.prepare('seen', session, { ...pin, kind: 'changed' });
  const r = { kind: 'changed', at: event.occurredAt, source: 'atlas' };
  for (const reads of [[], [r, r], [{ ...r, kind: 'expired' }], [{ ...r, user: 'other' }],
    [{ ...r, source: 'helm' }], [{ ...r, at: 'invalid' }]]) {
    const { request } = server.verify('seen', body, headers);
    assert.throws(() => server.respond(request, {
      signal: { status: 'invalidated', event }, title: null, releasedAt: event.occurredAt, reads,
    }));
  }
});

test('discovery needs both grants and rejects foreign fields, duplicate hits and unregistered sources', () => {
  const { client, session, pin, config, server } = pair();
  const input = { workspaceId: pin.workspaceId, query: 'Thị trường' };
  const disabled = createExchange({ ...config, routes: [{ ...config.routes[0], workflows: [workflowId, activityId] }] });
  assert.throws(() => disabled.prepare('search', session, input));
  for (const payload of [pin, { ...input, userId: randomUUID() }, { ...input, workspaceId: randomUUID() },
    ...['', 'x', '%_', '  test', 'a\nb', 'x'.repeat(97)].map(query => ({ ...input, query }))])
    assert.throws(() => client.prepare('search', session, payload));
  const { body, headers } = client.prepare('search', session, input);
  assert.throws(() => server.verify('search', { ...body, payload: { query: 'changed' } }, headers));
  const note = { source: 'memoire', id: randomUUID(), title: 'My insight', category: 'fact', domain: null, version: null };
  for (const items of [[note, note], [{ ...note, body: 'private' }], [{ ...note, source: 'forge' }],
    [{ ...note, version: 1 }], Array.from({ length: 6 }, () => ({ ...note, id: randomUUID() }))]) {
    assert.throws(() => server.respond(server.verify('search', body, headers).request, { items }));
  }
});

test('a snapshot needs the entity route on both hosts and preserves its validated nested pins', () => {
  const { session, pin, config, server, client, localId } = pair();
  const route = { ...config.routes[0], entities: false };
  const extra = { assetId: randomUUID(), version: 1 };
  const input = { ...pin, related: [extra] };
  const off = createExchange({ ...config, routes: [route] });
  assert.throws(() => off.prepare('evidence', session, input));
  const { body, headers } = client.prepare('evidence', session, input);
  const disabled = createExchange({ app: 'atlas', workflowsEnabled: true, issuer: config.issuer,
    origin: route.atlasOrigin, routes: [route], organizations: [{ ...config.organizations[0], localId }] });
  assert.throws(() => disabled.verify('evidence', body, headers));
  const { request } = server.verify('evidence', body, headers);
  extra.version = 4;
  body.payload.related[0].version = 3;
  assert.equal(request.payload.related[0].version, 1);
  assert.throws(() => request.payload.related.push(extra));
  assert.throws(() => { request.payload.related[0].version = 2; });
});
