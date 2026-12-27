import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { command, permits } from '../enexia/administration.mjs';
import { insightGraph, insightRequest, insightReply, insightSchema, reviewLinks } from '../enexia/insights.mjs';
import { loadInsights } from '../src/enexia/insights.ts';

const scope = { workspaceId: randomUUID(), assetId: randomUUID(), version: 3 };
const request = { schema: insightSchema, workspaceId: scope.workspaceId,
  document: { app: 'atlas', kind: 'document', id: scope.assetId, version: scope.version } };
const anchor = { assetId: scope.assetId, version: scope.version, relation: 'supports' };
const peer = { assetId: randomUUID(), version: 5, relation: 'contradicts' };
const item = { label: 'Example', kind: 'account', observations: [anchor] };
const both = { ...item, observations: [anchor, peer] };
const after = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const release = { title: 'Report', domain: 'Local', assetType: 'Guide', reviewDate: null, evidenceCount: 1 };
const simulate = (rows, resolve = async () => release) => reviewLinks(request, {
  read: async () => rows, resolve,
  evidence: async ({ related, ...pin }) => {
    const items = [];
    for (const ref of related) {
      const metadata = await resolve({ ...ref, workspaceId: pin.workspaceId });
      if (metadata) items.push({ ...ref, metadata });
    }
    return { current: await resolve(pin), related: items };
  },
});

test('reviews need all three grants and cannot be delegated by a browser administration command', () => {
  assert.equal(permits(null, 'insights'), false);
  const features = ['links', 'references', 'insights'];
  assert.ok(permits({ features }, 'insights'));
  for (const key of features) assert.ok(!permits({ features: features.filter(f => f !== key) }, 'insights'));
  assert.throws(() => command({ action: 'insights', request }));
  assert.doesNotThrow(() => command({ action: 'toggle', key: 'insights', enabled: true, revision: 1 }));
  for (const patch of [{ actor: randomUUID() }, { workspaceId: 'foreign' }, { schema: 'v2' },
    { document: { ...request.document, version: 0 } }, { sources: [peer] }]) {
    assert.throws(() => insightRequest({ ...request, ...patch }));
  }
});

test('rules compare granted revisions, keep same-name rows distinct and prioritize the explanations', async () => {
  const calls = [];
  const report = await simulate([item, { ...item, label: null }, both, { ...item, observations: [
    { ...anchor, relation: 'contradicts' }, peer,
  ] }, { ...item, observations: [{ ...anchor, relation: 'related' }] }], async pin => {
    assert.equal(pin.workspaceId, scope.workspaceId);
    calls.push(pin.assetId);
    return { ...release, title: pin.assetId === peer.assetId ? 'Review' : 'Report' };
  });
  assert.deepEqual(calls, [scope.assetId, peer.assetId, scope.assetId]);
  assert.deepEqual(report.records.map(row => row.signal), ['mixed', 'challenged', 'changed', 'context', 'supported']);
  assert.deepEqual(report.records[0].evidence, [{ source: 0, relation: 'supports' }, { source: 1, relation: 'contradicts' }]);
  assert.ok(!JSON.stringify(report).includes(peer.assetId));
  assert.ok(!JSON.stringify(report).includes('Local'));
  assert.deepEqual((await simulate([])).records, []);
});

test('the UTC review window includes today through day seven and fails closed after expiry', async () => {
  for (const offset of [0, 7, 8]) {
    const data = await simulate([item], async () => ({ ...release, reviewDate: after(offset) }));
    assert.equal(data.records[0].signal, offset <= 7 ? 'due' : 'supported');
  }
  await assert.rejects(simulate([item], async () => ({ ...release, reviewDate: after(-1) })));
  await assert.rejects(simulate([item], async () => ({ ...release, evidenceCount: 0 })));
});

test('foreign, unanchored, stale and oversized comparisons are rejected before secondary reads', () => {
  for (const observations of [[peer], [anchor, anchor], [{ ...anchor, version: 2 }], [anchor, { ...peer, note: 'hidden' }],
    [anchor, ...Array.from({ length: 4 }, () => ({ ...peer, assetId: randomUUID() }))]]) {
    assert.throws(() => insightGraph(request, [{ ...item, observations }]));
  }
  assert.throws(() => insightGraph(request, Array(21).fill(item)));
  assert.throws(() => insightGraph(request, [{ ...both, label: null }]));
  assert.throws(() => insightGraph(request, [{ ...item, kind: 'unknown' }]));
});

test('withdrawal drops secondary hints and a changed primary or snapshot discards the report', async () => {
  const partial = await simulate([both], async pin => {
    if (pin.assetId === peer.assetId) return null;
    return release;
  });
  assert.deepEqual(partial, await simulate([item]));
  let calls = 0;
  await assert.rejects(simulate([item], async () => {
    if (++calls > 1) throw Error('revoked');
    return release;
  }));
  let reads = 0;
  await assert.rejects(reviewLinks(request, {
    read: async () => ++reads === 1 ? [both] : [], resolve: async () => release,
    evidence: async () => ({ current: release, related: [] }),
  }));
  assert.equal(reads, 2);
  await assert.rejects(simulate([both], async pin => {
    if (pin.assetId === peer.assetId) throw Error('transport unavailable');
    return release;
  }));
});

test('UI revalidates the scope, source references and signal and rejects injected actions', async () => {
  const data = await simulate([both]);
  for (const patch of [{ workspaceId: randomUUID() }, { action: 'open' }, { asOf: after(-1) },
    { document: { ...data.document, id: randomUUID() } }, { records: [{ ...data.records[0], signal: 'supported' }] },
    { sources: [{ ...data.sources[0], body: 'hidden' }, data.sources[1]] }, { sources: [data.sources[0]] }]) {
    assert.throws(() => insightReply(request, { ...data, ...patch }));
  }
});

test('on-demand readers use only host credentials, reject stale results and never fall back to cache', async () => {
  const data = await simulate([item]);
  for (const host of ['atlas', 'memoire']) {
    const controller = new AbortController();
    const run = send => loadInsights({ ...scope, host, token: 'test' }, controller.signal, send);
    assert.deepEqual(await run(async (path, init) => {
      assert.equal(path, host === 'atlas' ? '/api/enexia/insights' : '/api/commercial?resource=enexia-insights');
      assert.deepEqual(JSON.parse(init.body), request);
      assert.equal(init.headers.get('authorization'), host === 'atlas' ? null : 'Bearer test');
      assert.equal(init.credentials, host === 'atlas' ? 'same-origin' : 'omit');
      assert.equal(init.cache, 'no-store');
      assert.equal(init.redirect, 'error');
      return Response.json(data);
    }), data);
    await assert.rejects(run(async () => new Response(null, { status: 403 })));
    await assert.rejects(run(async () => { controller.abort(); return Response.json(data); }));
  }
});
