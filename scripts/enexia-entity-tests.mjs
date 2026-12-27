import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { entityTypes, relations, entityCommand, entityReply, schema } from '../enexia/entities.mjs';
import { command, permits } from '../enexia/administration.mjs';
import { loadEntities } from '../src/enexia/entities.ts';

const pin = { workspaceId: randomUUID(), assetId: randomUUID(), version: 4 };
const list = { schema, workspaceId: pin.workspaceId, action: 'list',
  document: { app: 'atlas', kind: 'document', id: pin.assetId, version: pin.version } };
const record = { app: 'memoire', kind: 'account', ref: 'a'.repeat(64) };
const link = { ...list, action: 'attach', relation: 'supports', record };
const row = { app: 'memoire', kind: 'account', id: randomUUID(), label: 'Demo account', relation: link.relation };

test('entity registry is closed, versioned and independent of admin privileges', () => {
  assert.equal(permits(null, 'links'), false);
  assert.equal(permits({ features: ['links'] }, 'links'), false);
  assert.equal(permits({ features: ['references', 'links'] }, 'links'), true);
  assert.throws(() => command({ action: 'entities', request: list }));
  for (const kind of entityTypes.memoire) for (const relation of relations) {
    const body = { ...link, record: { ...record, kind }, relation };
    assert.deepEqual(entityCommand('memoire', body), body);
    assert.throws(() => entityCommand('atlas', body));
  }
  for (const host of ['atlas', 'memoire']) {
    entityCommand(host, list);
    entityCommand(host, { ...list, action: 'remove', linkId: row.id });
  }
  assert.throws(() => entityCommand('helm', list));
  for (const invalid of [{ schema: 'v2' }, { organizationId: randomUUID() }, { userId: randomUUID() },
    { relation: 'sync' }, { record: { ...record, app: 'atlas' } }, { record: { ...record, kind: 'user' } },
    { record: { ...record, label: 'injected' } }, { document: { ...list.document, version: 0 } },
    { document: { ...list.document, url: 'https://example.test' } }]) {
    assert.throws(() => entityCommand('memoire', { ...link, ...invalid }));
  }
});

test('backlinks never include client keys, native IDs, profiles, notes or duplicate edges', () => {
  const result = items => entityReply('atlas', list, { schema, items });
  result([row]);
  result([{ ...row, label: null }]);
  for (const key of ['ref', 'recordId', 'userId', 'email', 'body', 'provider', 'token', 'workspaceId'])
    assert.throws(() => result([{ ...row, [key]: 'hidden' }]));
  assert.throws(() => result([row, row]));
  assert.throws(() => result([{ ...row, relation: 'unknown' }]));
  assert.throws(() => result([{ ...row, label: 'x'.repeat(161) }]));
  assert.throws(() => result(Array.from({ length: 21 }, () => ({ ...row, id: randomUUID() }))));
  const find = { ...list, action: 'find', kind: 'account', query: 'Đà Nẵng' };
  assert.throws(() => entityCommand('atlas', find));
  assert.throws(() => entityCommand('memoire', { ...find, query: '%' }));
  assert.throws(() => entityReply('memoire', find, { schema, items: [{ ...record, kind: 'contact', label: 'Other' }] }));
});

test('link reader isolates bearer and cookie transports, aborts stale results and refuses partial data', async () => {
  for (const host of ['memoire', 'atlas']) {
    const scope = { ...pin, host, token: 'private' };
    const run = async send => loadEntities(scope, { action: 'list' }, new AbortController().signal, send);
    assert.deepEqual(await run(async (url, options) => {
      assert.equal(url, host === 'atlas' ? '/api/enexia/links' : '/api/commercial?resource=enexia-links');
      assert.equal(options.credentials, host === 'atlas' ? 'same-origin' : 'omit');
      assert.equal(options.headers.get('authorization'), host === 'atlas' ? null : 'Bearer private');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.redirect, 'error');
      assert.deepEqual(JSON.parse(options.body), list);
      return Response.json({ schema, items: [row] });
    }), [row]);
    const controller = new AbortController();
    await assert.rejects(loadEntities(scope, { action: 'list' }, controller.signal, async () => {
      controller.abort();
      return Response.json({ schema, items: [row] });
    }));
    await assert.rejects(run(async () => Response.json({ schema, items: [row, {}] })));
    await assert.rejects(run(async () => new Response(null, { status: 403 })));
  }
});
