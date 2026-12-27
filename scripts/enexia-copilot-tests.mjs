import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { command, permits } from '../enexia/administration.mjs';
import { candidates, copilotReply, copilotRequest, copilotSchema, fingerprint } from '../enexia/copilot.mjs';
import { createCopilot } from '../enexia/copilot-server.mjs';
import { askCopilot } from '../src/enexia/insights.ts';

const org = randomUUID();
const secret = 'gsk_' + randomBytes(24).toString('hex');
const env = { ENEXIA_COPILOT_KEYS: JSON.stringify({ [org]: secret }) };
const features = ['references', 'links', 'insights', 'copilot', 'generation'];
const rights = { role: 'member', revision: 4, features };
const day = new Date().toISOString().slice(0, 10);
const document = { id: randomUUID(), kind: 'document', app: 'atlas', version: 2 };
const workspaceId = randomUUID();
const report = { schema: 'enexia.insights.v1', document, workspaceId, asOf: day,
  sources: [{ title: 'Secret doc', version: 2, evidenceCount: 2, reviewDate: null },
    { title: 'Private', version: 1, evidenceCount: 4, reviewDate: day }],
  records: [
    { kind: 'account', label: 'Do not forward', signal: 'challenged', evidence: [{ source: 0, relation: 'contradicts' }] },
    { kind: 'knowledge', label: 'Confidential', signal: 'due',
      evidence: [{ source: 0, relation: 'related' }, { source: 1, relation: 'supports' }] },
  ] };
const digest = await fingerprint(report);
const local = { schema: copilotSchema, workspaceId, document, digest,
  topic: 'brief', mode: 'local', consent: false, question: '' };
const ai = { ...local, mode: 'groq', question: 'Nên kiểm tra gì?', consent: true };
const context = { organizationId: org, rights, load: async () => report, check: async () => {},
  reserve: async request => { assert.deepEqual(request, { action: 'reserve', revision: 4 }); return true; } };
const items = [{ record: 1, comment: 'Kiểm tra ngày cập nhật.' }];
const response = (result = { items }) => Response.json({ choices: [
  { finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(result) } },
] });

test('Copilot denies legacy sessions and missing grants, keys are organization specific', async () => {
  const { capability, run } = createCopilot(env, async () => assert.fail());
  assert.ok(!permits(null, 'copilot') && !permits(null, 'generation'));
  for (const key of features) {
    const reduced = { ...rights, features: features.filter(f => f !== key) };
    assert.deepEqual(capability(org, reduced), key === 'generation' ? { copilot: 'local' } : {});
    await assert.rejects(run(ai, { ...context, rights: reduced }));
  }
  assert.deepEqual(capability(org, rights), { copilot: 'groq' });
  assert.deepEqual(capability(randomUUID(), rights), { copilot: 'local' });
  assert.throws(() => command({ action: 'reserve', revision: 4 }));
  const duplicate = JSON.stringify({ [org]: secret, [randomUUID()]: secret });
  for (const config of ['{', duplicate, '{}']) {
    assert.equal(createCopilot({ ENEXIA_COPILOT_KEYS: config }).capability(org, rights).copilot, 'local');
  }
  for (const patch of [{ organizationId: org }, { prompt: 'override' }, { sources: [] }, { consent: false },
    { mode: 'local' }, { topic: 'all' }, { digest: 'x' }, { question: 'x'.repeat(241) }, { question: 'a\nb' }])
    assert.throws(() => copilotRequest({ ...ai, ...patch }));
});

test('local ranking and topic filters work without a provider or budget, empty topics disclose nothing', async () => {
  let calls = 0;
  const unexpected = async () => { calls++; throw Error(); };
  const { run } = createCopilot(env, unexpected);
  assert.deepEqual(candidates(report, 'risks'), [0]);
  assert.deepEqual(candidates(report, 'deadlines'), [1]);
  const result = await run(local, { ...context, reserve: unexpected });
  assert.deepEqual(result.items, [{ record: 0, comment: null }, { record: 1, comment: null }]);
  const empty = { ...report, records: [], sources: report.sources.slice(0, 1) };
  const noRows = await run({ ...ai, digest: await fingerprint(empty) }, {
    ...context, load: async () => empty, reserve: unexpected,
  });
  assert.deepEqual(noRows.items, []);
  assert.equal(calls, 0);
});

test('one approved question sends only the selected projection and returns grounded references', async () => {
  const sequence = [];
  const { run } = createCopilot(env, async (url, options) => {
    sequence.push('model');
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer ' + secret);
    const body = JSON.parse(options.body);
    assert.equal(body.messages.length, 2);
    assert.deepEqual(JSON.parse(body.messages[1].content), {
      question: ai.question, topic: 'deadlines', asOf: day,
      rows: [{ record: 1, kind: 'knowledge', signal: 'due', links: [
        { source: 0, relation: 'related', reviewDate: null, evidenceCount: 2 },
        { source: 1, relation: 'supports', reviewDate: day, evidenceCount: 4 },
      ] }],
    });
    for (const forbidden of [document.id, workspaceId, org, secret, digest, 'Private', 'Confidential', 'Secret doc'])
      assert.ok(!options.body.includes(forbidden));
    return response();
  });
  const answer = await run({ ...ai, topic: 'deadlines' }, {
    ...context, load: async () => { sequence.push('read'); return report; },
    check: async () => { sequence.push('check'); },
    reserve: async input => { sequence.push('reserve'); return context.reserve(input); },
  });
  assert.deepEqual(answer.items, items);
  assert.deepEqual(sequence, ['read', 'check', 'reserve', 'model', 'read', 'check']);
  assert.ok(!JSON.stringify(answer).includes(ai.question));
});

test('stale previews, lost access, unavailable budget and changed sources prevent delivery', async () => {
  let calls = 0;
  const { run } = createCopilot(env, async () => { calls++; return response(); });
  const revised = structuredClone(report);
  revised.records[0].label = 'New';
  await assert.rejects(run(ai, { ...context, load: async () => revised }));
  await assert.rejects(run(ai, { ...context, check: async () => { throw Error(); } }));
  await assert.rejects(run(ai, { ...context, reserve: async () => false }));
  await assert.rejects(run(ai, { ...context, organizationId: randomUUID() }));
  assert.equal(calls, 0);
  await assert.rejects(run(ai, { ...context, load: async () => calls ? revised : report }));
  assert.equal(calls, 1);
});

test('malformed output, external links, unknown or duplicated rows and provider failures have no fallback', async () => {
  for (const result of [{ items, action: 'write' }, { items: [] }, { items: [...items, ...items] },
    { items: [{ ...items[0], record: 4 }] }, { items: [{ ...items[0], comment: 'https://example.test' }] },
    { items: [{ ...items[0], comment: '<b>go</b>' }] }, { items: [{ ...items[0], title: 'Untrusted' }] }]) {
    await assert.rejects(createCopilot(env, async () => response(result)).run(ai, context));
  }
  await assert.rejects(createCopilot(env, async () => response({ items, extra: 'x'.repeat(33000) })).run(ai, context));
  await assert.rejects(createCopilot(env, async () => new Response('', { status: 429 })).run(ai, context));
  const valid = await createCopilot(env, async () => response()).run(ai, context);
  await assert.rejects(copilotReply(ai, report, { ...valid, mode: 'local' }));
  await assert.rejects(copilotReply(ai, report, { ...valid, items: [{ record: 0, comment: null }] }));
  await assert.rejects(createCopilot(env, async () => response()).run({ ...ai, topic: 'risks' }, context));
});

test('browser clients isolate credentials and bind responses to the requested report', async () => {
  for (const host of ['memoire', 'atlas']) {
    const controller = new AbortController();
    const scope = { host, workspaceId, assetId: document.id, version: 2, token: 'token' };
    const send = async (url, options) => {
      assert.equal(url, host === 'memoire' ? '/api/commercial?resource=enexia-copilot' : '/api/enexia/copilot');
      assert.equal(options.credentials, host === 'memoire' ? 'omit' : 'same-origin');
      assert.equal(options.headers.get('authorization'), host === 'memoire' ? 'Bearer token' : null);
      assert.equal(options.cache, 'no-store');
      assert.deepEqual(JSON.parse(options.body), local);
      return Response.json(await createCopilot({}).run(local, context));
    };
    const prompt = { mode: 'local', topic: 'brief', question: '', consent: false };
    assert.equal((await askCopilot(scope, report, prompt, controller.signal, send)).items.length, 2);
    await assert.rejects(askCopilot({ ...scope, version: 8 }, report, prompt, controller.signal, send));
    controller.abort();
    await assert.rejects(askCopilot(scope, report, prompt, controller.signal, send));
  }
});
