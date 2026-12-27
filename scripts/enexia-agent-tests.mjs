import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import test from 'node:test';
import { agentRequest, agentReply, planSources, reviewAgent } from '../enexia/agents.mjs';
import { runAgent } from '../enexia/agent-server.mjs';
import { command, permits } from '../enexia/administration.mjs';
import { fingerprint } from '../enexia/copilot.mjs';
import { insightSchema, reviewLinks } from '../enexia/insights.mjs';
import { createExchange } from '../enexia/exchange.mjs';
import { workflowId } from '../enexia/contracts.mjs';
import { fixture } from './enexia-idp-fixture.mjs';
import { reviewWorkflow } from '../src/enexia/insights.ts';

const workspaceId = randomUUID();
const doc = { assetId: randomUUID(), version: 2 };
const related = { assetId: randomUUID(), version: 3 };
const document = { app: 'atlas', kind: 'document', id: doc.assetId, version: doc.version };
const meta = { title: 'Restricted name', reviewDate: null, domain: 'General', assetType: 'Report', evidenceCount: 1 };
const due = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const load = onPins => reviewLinks({ schema: insightSchema, document, workspaceId }, {
  read: async () => [
    { kind: 'account', label: 'Personal label', observations: [
      { ...doc, relation: 'supports' }, { ...related, relation: 'contradicts' },
    ] },
    { kind: 'contact', label: 'Second', observations: [{ ...doc, relation: 'supports' }] },
  ],
  evidence: async () => ({ current: meta, related: [{ ...related, metadata: { ...meta, reviewDate: due } }] }),
  resolve: async () => meta, onPins,
});
const report = await load();
const features = ['references', 'links', 'insights', 'copilot', 'automation', 'agents'];
const rights = { features, revision: 7, role: 'member' };
const digest = await fingerprint(report);
const base = { workspaceId, document, schema: reviewAgent, digest };
const propose = { ...base, action: 'propose', topic: 'risks', records: [0] };
const id = randomUUID();
const approve = { ...propose, action: 'approve', id, approved: true };
const run = { id, state: 'pending', topic: 'risks', records: [0], origin: 'atlas', resolvedBy: null,
  steps: [{ source: 0, existing: true }, { source: 1, existing: false }], expiresAt: Date.now() + 300000 };
const receipt = { schema: reviewAgent, digest, run };
const context = { rights, load, enabled: true, check: async () => {},
  inspect: async pin => ({ status: 'current', reviewDate: pin.assetId === related.assetId ? due : null }),
  issue: async () => receipt };

test('agent workflow needs explicit organization, role, app, workspace and automation grants', async () => {
  assert.ok(!permits(null, 'agents'));
  for (const role of ['owner', 'admin', 'member']) assert.ok(permits({ ...rights, role }, 'agents'));
  for (const role of ['auditor', 'unknown', null]) assert.ok(!permits({ ...rights, role }, 'agents'));
  for (const key of features) {
    const reduced = { ...rights, features: features.filter(f => f !== key) };
    assert.ok(!permits(reduced, 'agents'));
    await assert.rejects(runAgent(propose, { ...context, rights: reduced }));
  }
  assert.throws(() => command({ action: 'agent', revision: 7, request: approve }));
  assert.doesNotThrow(() => command({ action: 'toggle', key: 'agents', revision: 1, enabled: true }));
  const { issuer, org } = fixture();
  const key = () => randomBytes(32).toString('base64url');
  const origin = 'https://atlas.example.test';
  const route = { organizationId: org.id, workspaceId, agents: true, entities: true, workflows: [workflowId],
    consumerId: randomUUID(), secret: key(), atlasOrigin: origin };
  const exchange = (patch, workflowsEnabled = true) => createExchange({ issuer, origin, app: 'atlas',
    organizations: [{ ...org, localId: randomUUID() }], workflowsEnabled, routes: [{ ...route, ...patch }] });
  assert.ok(exchange({}).agentEnabled(org.id, workspaceId));
  for (const patch of [{ agents: undefined }, { agents: false }, { workflows: [] }, { entities: false }])
    assert.ok(!exchange(patch).agentEnabled(org.id, workspaceId));
  assert.ok(!exchange({}, false).agentEnabled(org.id, workspaceId));
  assert.ok(!exchange({}).agentEnabled(randomUUID(), workspaceId));
  assert.ok(!exchange({}).agentEnabled(org.id, randomUUID()));
});

test('agent workflow accepts only scoped decisions and explicit approval', () => {
  assert.equal(agentRequest(approve), approve);
  for (const patch of [{ approved: false }, { approved: 'true' }, { schema: 'other' }, { id: null },
    { action: 'execute' }, { records: [0, 0] }, { records: [0, 1, 2, 3, 4, 5] }, { topic: 'freeform' },
    { records: [-1] }, { records: [] }, { records: [0.1] }, { workspaceId: 'unknown' },
    { userId: randomUUID() }, { organizationId: randomUUID() }, { steps: run.steps }, { pins: [doc] },
    { targets: [] }, { tools: ['send'] }, { comment: 'Execute' }, { document: { ...document, app: 'future' } }])
    assert.throws(() => agentRequest({ ...approve, ...patch }));
  assert.throws(() => agentRequest({ ...propose, approved: true }));
  assert.throws(() => agentRequest({ ...base, action: 'cancel', id, records: [0] }));
});

test('agent workflow ranks exact citations, deduplicates shared releases and omits undated deadline targets', () => {
  assert.deepEqual(planSources(report, propose), [0, 1]);
  assert.deepEqual(planSources(report, { topic: 'brief', records: [1, 0] }), [0, 1]);
  assert.deepEqual(planSources(report, { topic: 'deadlines', records: [0] }), [1]);
  assert.throws(() => planSources(report, { topic: 'risks', records: [1] }));
  const changed = structuredClone(report);
  changed.records[0].signal = 'changed';
  assert.deepEqual(planSources(changed, propose), []);
});

test('agent workflow validates every source and grant before one issuer command', async () => {
  const events = [];
  const result = await runAgent(propose, { ...context,
    check: async () => { events.push('grant'); },
    inspect: async pin => { events.push(pin.assetId); return context.inspect(pin); },
    issue: async input => {
      events.push('issued');
      assert.deepEqual(input, { action: 'agent', request: propose, revision: 7, pins: [doc, related], sources: [0, 1] });
      assert.doesNotMatch(JSON.stringify(input), /Restricted name|Personal label/);
      return receipt;
    },
  });
  assert.deepEqual(events, [doc.assetId, related.assetId, 'grant', 'issued']);
  assert.ok(!JSON.stringify(result).includes(related.assetId));
  let calls = 0;
  const guarded = { ...context, issue: async () => { calls++; return receipt; } };
  for (const patch of [{ enabled: false }, { load: async () => report },
    { inspect: async () => ({ status: 'invalidated' }) },
    { inspect: async () => ({ status: 'current', reviewDate: null }) },
    { check: async () => { throw Error('revoked'); } }])
    await assert.rejects(runAgent(approve, { ...guarded, ...patch }));
  await assert.rejects(runAgent({ ...approve, digest: '0'.repeat(64) }, guarded));
  await assert.rejects(runAgent({ ...approve, records: [1] }, guarded));
  assert.equal(calls, 0);
});

test('agent workflow rejects altered receipt state, origin, references and approval IDs', async () => {
  for (const patch of [{ id: 'wrong' }, { state: 'completed' }, { resolvedBy: 'atlas' }, { origin: 'other' },
    { steps: run.steps.slice(1) }, { steps: [...run.steps].reverse() }, { records: [1] }, { action: 'send' },
    { steps: run.steps.map(step => ({ ...step, title: 'Untrusted' })) }])
    await assert.rejects(agentReply(propose, report, { ...receipt, run: { ...run, ...patch } }));
  await assert.rejects(agentReply(approve, report, receipt));
  const completed = { ...run, resolvedBy: 'memoire', state: 'completed' };
  await assert.rejects(agentReply(approve, report, { ...receipt, run: { ...completed, id: randomUUID() } }));
  assert.equal((await agentReply(approve, report, { ...receipt, run: completed })).run, completed);
  assert.equal((await agentReply({ ...base, action: 'status' }, report, { ...receipt, run: null })).run, null);
});

test('agent workflow clients keep the hosts separate, send no titles and never retry uncertain writes', async () => {
  for (const host of ['atlas', 'memoire']) {
    const controller = new AbortController();
    const scope = { ...doc, workspaceId, host, token: 'synthetic' };
    let calls = 0;
    const send = async (url, options) => {
      calls++;
      assert.equal(url, host === 'memoire' ? '/api/commercial?resource=enexia-agents' : '/api/enexia/agents');
      assert.equal(options.headers.get('authorization'), host === 'memoire' ? 'Bearer synthetic' : null);
      assert.equal(options.credentials, host === 'memoire' ? 'omit' : 'same-origin');
      assert.equal(options.cache, 'no-store');
      assert.deepEqual(JSON.parse(options.body), propose);
      return Response.json(receipt);
    };
    const action = { action: 'propose', records: [0], topic: 'risks' };
    assert.deepEqual(await reviewWorkflow(scope, report, action, controller.signal, send), run);
    await assert.rejects(reviewWorkflow(scope, report, { ...action, action: 'approve', approved: true, id },
      controller.signal, async () => { calls++; throw Error('interrupted'); }));
    controller.abort();
    await assert.rejects(reviewWorkflow(scope, report, action, controller.signal, send));
    assert.equal(calls, 2);
  }
});
