import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { currentGrant, permits } from '../enexia/administration.mjs';
import { evidenceSnapshot, validateInput } from '../enexia/contracts.mjs';
import { readJson } from '../enexia/transport.mjs';
import { reviewLinks, insightSchema } from '../enexia/insights.mjs';

function pin() { return { assetId: randomUUID(), version: 2 }; }
const current = { title: 'Approved', domain: 'General', assetType: 'Study', evidenceCount: 2, reviewDate: null };

test('new apps and unknown features have no implicit permission and changes invalidate a managed read', () => {
  const grant = { role: 'member', revision: 8, features: ['references', 'links', 'insights'] };
  assert.equal(permits(null, 'future'), false);
  assert.equal(permits(grant, 'future'), false);
  assert.ok(currentGrant(grant, structuredClone(grant), 'insights'));
  for (const change of [null, {}, { ...grant, role: 'owner' }, { ...grant, revision: 9 },
    { ...grant, features: ['references', 'insights'] }, { ...grant, features: ['links', 'insights'] }])
    assert.equal(currentGrant(grant, change, 'insights'), false);
});

test('provider reads cap actual UTF-8 bytes, support split characters and cancel oversized streams', async () => {
  const data = { name: 'Đà Nẵng' };
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const headers = { 'content-type': 'application/json; charset=utf-8' };
  const stream = new ReadableStream({ start(c) {
    for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
    c.close();
  } });
  assert.deepEqual(await readJson(new Response(stream, { headers }), bytes.length), data);
  let cancelled = false;
  const overflow = new ReadableStream({
    start(c) { c.enqueue(bytes); }, cancel() { cancelled = true; },
  });
  await assert.rejects(readJson(new Response(overflow, { headers: { ...headers, 'content-length': '1' } }),
    bytes.length - 1), /Invalid integration response/);
  assert.equal(cancelled, true);
  for (const body of [new Response('{}'), new Response(null, { status: 204 }),
    new Response('{}', { headers: { ...headers, 'content-length': '999999' } }),
    new Response('private provider detail', { headers }), new Response(Uint8Array.of(34, 255, 34), { headers })])
    await assert.rejects(readJson(body), { message: 'Invalid integration response' });
});

test('only requested releases are eligible for an evidence snapshot', () => {
  const anchor = pin(), second = pin();
  const request = { ...anchor, related: [second] };
  const row = { ...second, metadata: current };
  assert.doesNotThrow(() => evidenceSnapshot({ current, related: [] }, request));
  for (const related of [[anchor], [second, second], [pin(), pin(), pin(), pin()], [{ ...second, workspaceId: randomUUID() }]])
    assert.throws(() => validateInput('evidence', { ...anchor, related }));
  for (const related of [[{ ...row, version: 99 }], [{ ...row, ...pin() }], [row, row],
    [{ ...row, metadata: { ...current, notes: 'hidden' } }]])
    assert.throws(() => evidenceSnapshot({ current, related }, request));
  assert.throws(() => evidenceSnapshot({ current: null, related: [] }, request));
});

test('20 linked records and three overlapping releases cost two source reads and two issuer reads', async () => {
  const anchor = pin(), peers = [pin(), pin(), pin()];
  const request = { schema: insightSchema, workspaceId: randomUUID(),
    document: { app: 'atlas', kind: 'document', id: anchor.assetId, version: anchor.version } };
  const graph = Array.from({ length: 20 }, (_, i) => ({ label: 'Record ' + i, kind: 'account',
    observations: [{ ...anchor, relation: 'supports' }, ...peers.map(p => ({ ...p, relation: 'contradicts' }))] }));
  const calls = [];
  const result = await reviewLinks(request, {
    resolve: async () => { calls.push('anchor'); return current; },
    read: async () => { calls.push('graph'); return structuredClone(graph); },
    evidence: async input => {
      calls.push('snapshot');
      assert.deepEqual(input, { workspaceId: request.workspaceId, ...anchor, related: peers });
      return { current, related: peers.map(p => ({ ...p, metadata: current })) };
    },
  });
  assert.deepEqual(calls, ['anchor', 'graph', 'snapshot', 'graph']);
  assert.equal(result.records.length, 20);
  assert.equal(result.sources.length, 4);
  assert.ok(result.records.every(r => r.signal === 'mixed' && r.evidence.length === 4));
});
