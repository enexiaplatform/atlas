import { entries, snapshot, unread } from '../src/enexia/activity.ts';
import './enexia-identity-tests.mjs';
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
