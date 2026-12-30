import './enexia-design-tests.mjs';
import './enexia-governance-tests.mjs';
import { searchClient, spaces } from '../src/enexia/discovery.ts';
import { entries, snapshot, unread } from '../src/enexia/activity.ts';
import './enexia-identity-tests.mjs';
import './enexia-admin-tests.mjs';
import './enexia-workspace-tests.mjs';
import './enexia-entity-tests.mjs';
import './enexia-insight-tests.mjs';
import './enexia-copilot-tests.mjs';
import './enexia-agent-tests.mjs';
import './enexia-analytics-tests.mjs';
import './enexia-hardening-tests.mjs';
import './enexia-exchange-tests.mjs';
import './enexia-workflow-tests.mjs';
import { fixture } from './enexia-idp-fixture.mjs';
import { createIdentity } from '../enexia/identity.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { apps, destination, directory, version } from '../src/enexia/platform.ts';
import { checkRelease } from './enexia-release.mjs';

const mode = 'enexia-local';
const m = 'http://localhost:4924';
const a = 'http://127.0.0.1:4173';
const host = { app: 'memoire', workspace: 'private #123?token=example', identity: 'local', launch: ['atlas'] };

test('shared release matches its pinned source, styles and tests', () => {
  assert.equal(checkRelease(new URL('../', import.meta.url)).version, version);
});

test('only integrated products are in the drawer', () => {
  assert.equal(Object.keys(apps).length, 6);
  const rows = directory(host, mode, m);
  assert.deepEqual(rows.map(row => row.id), ['memoire', 'atlas']);
  assert.deepEqual(rows.filter(row => row.current).map(row => row.id), ['memoire']);
  assert.equal(rows[0].href, null);
  assert.equal(rows[1].href, a + '/');
  assert.equal(JSON.stringify(rows).includes(host.workspace), false);
});

test('reciprocal navigation uses only the target root', () => {
  assert.equal(destination({ ...host, app: 'atlas', launch: ['memoire'] }, 'memoire', mode, a), m + '/');
  for (const identity of ['local', 'signed-in', 'demo']) {
    const scope = { ...host, identity, token: 'secret', ownerId: 'ignored' };
    assert.equal(destination(scope, 'atlas', mode, m), a + '/');
  }
});

test('permission, workspace and product checks deny invalid targets', () => {
  for (const id of ['helm', 'sentinel', 'flow', 'forge', 'memoire', '__proto__', 'constructor', 'invalid']) {
    assert.equal(destination({ ...host, launch: [id] }, id, mode, m), null);
  }
  for (const patch of [{ launch: [] }, { launch: undefined }, { launch: 'atlas' }, { workspace: '  ' }, { app: 'unknown' }]) {
    assert.equal(destination({ ...host, ...patch }, 'atlas', mode, m), null);
  }
});

test('a local pairing cannot activate on a public site, wrong port or normal build', () => {
  for (const origin of [a, '', m + '.example', m + '@example.net', 'https://www.memoire-official.com', 'http://127.0.0.1:4924']) {
    assert.equal(destination(host, 'atlas', mode, origin), null);
  }
  for (const build of ['development', 'production', '', 'test']) {
    assert.ok(directory(host, build, m).every(row => !row.href));
  }
});

test('only registered, integrated products can initialize identity', () => {
  const idp = fixture();
  for (const [app, def] of Object.entries(apps)) {
    const initialize = () => createIdentity({
      ...idp, app, origin: 'https://' + app + '.example.test', callbackPath: '/callback',
      organizations: [{ ...idp.org, apps: [app] }],
    });
    if (def.available) assert.doesNotThrow(initialize);
    else assert.throws(initialize);
  }
});

test('one notification per release, fresh on withdrawal and a shared chronological timeline', () => {
  const row = {
    workspaceId: 'aaaaaaaa-aaaa-4444-8111-000000000001', assetId: 'bbbbbbbb-bbbb-4444-8111-000000000002',
    version: 4, title: null, state: 'changed', reviewDate: null, releasedAt: '2026-01-01T00:00:00.000Z',
    changedAt: '2026-01-03T00:00:00.000Z', reads: [{ kind: 'due', at: '2026-01-02T00:00:00.000Z', source: 'memoire' }],
  };
  assert.throws(() => snapshot([row], row.assetId));
  assert.throws(() => snapshot([row, row]));
  assert.throws(() => snapshot([{ ...row, title: 'Withdrawn' }]));
  assert.throws(() => snapshot([{ ...row, reads: [...row.reads, ...row.reads] }]));
  assert.equal(entries(snapshot([row]), false).length, 1);
  assert.ok(unread(row));
  row.reads.push({ kind: 'changed', source: 'atlas', at: '2026-01-04T00:00:00.000Z' });
  assert.ok(!unread(row));
  assert.deepEqual(entries(snapshot([row]), true).map(x => x.label), [
    'Read · Version changed', 'Version changed', 'Read · Review due soon', 'Version published',
  ]);
});

test('discovery never reuses a result after scope change, revocation or a slower response', async () => {
  const space = 'aaaaaaaa-aaaa-4444-8111-000000000001';
  const other = 'bbbbbbbb-bbbb-4444-8111-000000000002';
  const note = { source: 'memoire', title: 'Đề xuất', id: other, category: 'fact', domain: null, version: null };
  const asset = { source: 'atlas', title: 'A new release', id: space, category: 'Report', domain: 'Đề xuất', version: 2 };
  assert.throws(() => spaces([{ id: space, name: 'a' }, { id: space, name: 'b' }]));
  const pending = [];
  const received = [];
  const publish = value => received.push(value);
  const client = searchClient('memoire', 'fake', (url, options) => {
    assert.equal(url, '/api/commercial?resource=enexia-search');
    assert.equal(options.headers.get('authorization'), 'Bearer fake');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(Object.keys(JSON.parse(options.body)).sort(), ['query', 'workspaceId']);
    return new Promise(resolve => pending.push(resolve));
  });
  const first = client.run(space, 'slow', publish);
  const next = client.run(other, 'de xuat', publish);
  pending[1](Response.json({ items: [asset, note] }));
  await next;
  pending[0](Response.json({ items: [asset] }));
  await first;
  assert.deepEqual(received, [[note, asset]]);
  const closed = client.run(space, 'closing', publish);
  client.clear();
  pending[2](Response.json({ items: [asset] }));
  await closed;
  assert.equal(received.length, 1);
  for (const response of [new Response(null, { status: 403 }), Response.json({ items: [note, note] }),
    Response.json({ items: [{ ...note, body: 'private' }] })]) {
    const request = client.run(other, 'query', publish);
    pending.at(-1)(response);
    await request;
    assert.equal(received.at(-1), null);
  }
  const atlas = searchClient('atlas', undefined, async (url, options) => {
    assert.equal(url, '/api/enexia/discover');
    assert.equal(options.credentials, 'same-origin');
    assert.ok(!options.headers.has('authorization'));
    return Response.json({ items: [] });
  });
  await atlas.run(space, 'query', publish);
  assert.deepEqual(received.at(-1), []);
});
