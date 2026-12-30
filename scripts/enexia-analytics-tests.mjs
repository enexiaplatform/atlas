import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { command, permits } from '../enexia/administration.mjs';
import { analyticsId, analyticsRequest, analyticsReport, analyze, compareActivity, recommendation,
  reportDigest, summary } from '../enexia/analytics.mjs';
import { runAnalytics } from '../enexia/analytics-server.mjs';
import { createCopilot } from '../enexia/copilot-server.mjs';
import { explainMetrics, loadAnalytics } from '../src/enexia/analytics.ts';

const org = randomUUID();
const workspaceId = randomUUID();
const selection = { workspaceId, revision: 3, days: 7, scope: 'personal' };
const query = { ...selection, action: 'report', schema: analyticsId };
const features = ['references', 'automation', 'links', 'analytics', 'teamAnalytics', 'insights', 'copilot', 'generation'];
const rights = { role: 'member', revision: 3, features };
const date = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const asOf = date(0);
const atlas = { asOf, releases: 4, evidence: 8, due: 1, undated: 1 };
const memoire = {
  asOf, since: date(-16), scope: 'personal', days: 7, links: 4, challenged: 1, watches: 2,
  kinds: { account: 1, contact: 0, opportunity: 1, stakeholder: 0, knowledge: 1 },
  activity: [[date(-14), 1, 1, 1, 0], [date(-8), 2, 0, 0, 0],
    [date(-7), 1, 0, 1, 1], [date(-1), 1, 2, 2, 0], [asOf, 4, 0, 0, 1]],
};
const report = { ...selection, schema: analyticsId, asOf, atlas, memoire, canBrief: true };
const advice = { metric: 'reviews', suggestion: 'Check upcoming reviews first.' };
const brief = { ...query, action: 'brief', digest: await reportDigest(report), consent: true };
const env = { ENEXIA_COPILOT_KEYS: JSON.stringify({ [org]: 'gsk_' + randomBytes(24).toString('hex') }) };
function fixture() {
  const calls = [];
  const ctx = {
    rights, enabled: true, organizationId: org,
    portfolio: async request => { assert.deepEqual(request, { asOf }); return atlas; },
    policy: async request => {
      if (request.action === 'reserve') {
        assert.deepEqual(request, { action: 'reserve', revision: 3 });
        calls.push('reserve');
        return true;
      }
      assert.equal(request.workspaceId, workspaceId);
      assert.equal(request.action, 'analytics');
      return { ...memoire, scope: request.scope };
    },
    check: async () => { calls.push('check'); },
    copilot: createCopilot(env, async (_, options) => {
      calls.push('send');
      const body = JSON.parse(options.body);
      assert.equal(body.response_format.json_schema.name, 'enexia_analytics');
      assert.deepEqual(JSON.parse(body.messages[1].content), summary(report));
      for (const token of [org, workspaceId, asOf, 'kinds', 'activity', 'account']) {
        assert.ok(!body.messages[1].content.includes(token));
      }
      return Response.json({ choices: [{ finish_reason: 'stop',
        message: { role: 'assistant', content: JSON.stringify(advice) } }] });
    }),
  };
  return { ctx, calls };
}

test('Analytics gates both scopes, the aggregate command is private and legacy sessions fail closed', async () => {
  assert.throws(() => command({ action: 'analytics', ...selection }));
  assert.equal(permits(null, 'analytics'), false);
  const { ctx } = fixture();
  for (const key of ['analytics', 'links', 'references', 'automation']) {
    const reduced = { ...rights, features: features.filter(f => f !== key) };
    await assert.rejects(runAnalytics(query, { ...ctx, rights: reduced }));
  }
  const team = { ...query, scope: 'team' };
  await assert.rejects(runAnalytics(team, ctx));
  for (const role of ['owner', 'admin', 'auditor']) {
    const elevated = { ...rights, role };
    const data = await runAnalytics(team, { ...ctx, rights: elevated });
    assert.equal(data.canBrief, false);
    assert.equal(data.memoire.scope, 'team');
    assert.equal(permits({ ...elevated, features: features.filter(f => f !== 'teamAnalytics') }, 'teamAnalytics'), false);
  }
  await assert.rejects(runAnalytics(query, { ...ctx, enabled: false }));
  await assert.rejects(runAnalytics({ ...query, revision: 2 }, ctx));
  await assert.rejects(runAnalytics(query, { ...ctx, check: async () => { throw Error('revoked'); } }));
  await assert.rejects(runAnalytics(query, { ...ctx, portfolio: async () => null }));
});

test('Analytics rejects identity injection, partial or inconsistent data and raw fields from sources', () => {
  for (const extra of [{ userId: org }, { organizationId: org }, { days: 31 }, { revision: 0 },
    { scope: 'all' }, { action: 'export' }, { workspaceId: '' }]) {
    assert.throws(() => analyticsRequest({ ...query, ...extra }));
  }
  for (const extra of [{ workspaceId: org }, { revision: 4 }, { scope: 'team' },
    { atlas: { ...atlas, due: 4 } }, { atlas: { ...atlas, title: 'private' } }]) {
    assert.throws(() => analyticsReport(query, { ...report, ...extra }));
  }
  for (const patch of [{ scope: 'team' }, { days: 90 }, { links: 1 }, { watches: 6 },
    { kinds: { ...memoire.kinds, private: 1 } }, { activity: [...memoire.activity, memoire.activity.at(-1)] },
    { activity: [[date(1), 1, 1, 1, 0]] }, { activity: [[asOf, -1, 0, 0, 0]] }]) {
    assert.throws(() => analyticsReport(query, { ...report, memoire: { ...memoire, ...patch } }));
  }
});

test('Analytics uses two complete UTC windows, separate today, known zero and unknown coverage', () => {
  const data = analyze(analyticsReport(query, report));
  assert.deepEqual(data.today, [4, 0, 0, 1]);
  assert.deepEqual(data.current, [2, 2, 3, 1]);
  assert.deepEqual(data.previous, [3, 1, 1, 0]);
  assert.deepEqual(data.deltas, [-1, 1, 2, 1]);
  assert.equal(data.approvalRate, 75);
  assert.equal(data.reviewRate, 25);
  assert.equal(data.linked, 3);
  for (const days of [7, 30, 90]) {
    const empty = analyze(analyticsReport({ ...query, days }, { ...report, days,
      atlas: { asOf, releases: 0, evidence: 0, due: 0, undated: 0 },
      memoire: { ...memoire, days, since: date(-days), activity: [] } }));
    assert.equal(empty.series.length, days);
    assert.equal(empty.series[0].values, null);
    assert.deepEqual(empty.series[1].values, [0, 0, 0, 0]);
    assert.equal(empty.reviewRate, null);
    assert.equal(empty.current, null);
    assert.deepEqual(empty.deltas, [null, null, null, null]);
  }
  assert.equal(analyze({ ...report, memoire: { ...memoire, activity: [] } }).approvalRate, null);
});

test('Analytics reserves only a fresh, personal and explicitly consented aggregate briefing', async () => {
  const { ctx, calls } = fixture();
  assert.deepEqual(await runAnalytics(query, ctx), report);
  assert.deepEqual(calls.splice(0), ['check']);
  for (const patch of [{ scope: 'team' }, { consent: false }, { digest: '0'.repeat(64) }]) {
    await assert.rejects(runAnalytics({ ...brief, ...patch }, ctx));
  }
  await assert.rejects(runAnalytics(brief, { ...ctx, organizationId: randomUUID() }));
  await assert.rejects(runAnalytics(brief, { ...ctx, policy: async r => r.action === 'reserve' ? false : memoire }));
  assert.ok(calls.every(c => c === 'check'));
  calls.length = 0;
  assert.deepEqual(await runAnalytics(brief, ctx), { schema: analyticsId, advice, digest: brief.digest });
  assert.deepEqual(calls, ['check', 'reserve', 'send', 'check']);
  let reads = 0;
  await assert.rejects(runAnalytics(brief, { ...ctx, portfolio: async () => reads++ ? { ...atlas, due: 2 } : atlas }));
  assert.equal(reads, 2);
  assert.throws(() => recommendation({ ...advice, suggestion: 'You gained 50 users.' }));
  assert.throws(() => recommendation({ ...advice, url: 'https://example.org' }));
});

test('Analytics clients isolate credentials and discard cancelled or mismatched replies', async () => {
  const signal = new AbortController().signal;
  for (const host of ['atlas', 'memoire']) {
    const session = { host, token: 'local-only' };
    const send = async (url, request) => {
      assert.equal(url, host === 'atlas' ? '/api/enexia/analytics' : '/api/commercial?resource=enexia-analytics');
      assert.equal(request.headers.get('Authorization'), host === 'atlas' ? null : 'Bearer local-only');
      assert.equal(request.credentials, host === 'atlas' ? 'same-origin' : 'omit');
      assert.equal(request.cache, 'no-store');
      assert.equal(request.redirect, 'error');
      return Response.json(await runAnalytics(JSON.parse(request.body), fixture().ctx));
    };
    const data = await loadAnalytics(session, selection, signal, send);
    assert.deepEqual(data, report);
    assert.deepEqual(await explainMetrics(session, data, true, signal, send), advice);
    await assert.rejects(explainMetrics(session, data, false, signal, send));
    await assert.rejects(loadAnalytics(session, selection, AbortSignal.abort(), send));
    await assert.rejects(loadAnalytics(session, selection, signal, async () => Response.json({ ...report, workspaceId: org })));
  }
});

test('compare complete windows without today, including offsetting changes and a zero baseline', () => {
  const data = analyze(report);
  assert.deepEqual(compareActivity(data, 0), { coverage: 14, comparison: {
    change: -1, rate: -100 / 3, ranked: [{ index: 6, change: -1 }],
  } });
  assert.equal(compareActivity(data, 3).comparison.rate, null);
  assert.deepEqual(compareActivity(data, 1).comparison.ranked,
    [{ index: 6, change: 2 }, { index: 0, change: -1 }]);
  const flat = analyze({ ...report, memoire: { ...memoire, activity: [] } });
  assert.deepEqual(compareActivity(flat, 2).comparison.ranked, []);
});

test('coverage excludes the partial first day for all windows and scopes', () => {
  for (const days of [7, 30, 90]) for (const scope of ['team', 'personal']) {
    const data = analyze({ ...report, days, scope, memoire: { ...memoire, scope, days, since: date(-2 * days) } });
    assert.deepEqual(compareActivity(data, 0), { coverage: 2 * days - 1, comparison: null });
    assert.equal(data.prior[0].values, null);
    assert.equal(data.series.at(-1).date, date(-1));
  }
});

import { goalsId, goalRequest, goalReply, progress } from '../enexia/goals.mjs';
const objective = { title: 'Quality', results: [
  { name: 'Deliveries', start: 10, target: 20, actual: 15 },
  { name: 'Delay', start: 8, target: 4, actual: 2 },
] };
const goal = { schema: goalsId, workspaceId, revision: 3, scope: 'personal', cycle: '2027-Q1', action: 'goals' };
const update = { ...goal, action: 'checkin', version: 0, plan: objective };
test('OKR scoring handles reductions, caps, regressions and equal weighting', () => {
  assert.deepEqual(progress(objective), { total: 75, scores: [50,100] });
  assert.equal(progress({ results: [{ start: 5, target: 10, actual: 4 }] }).total, 0);
});
test('goal contracts reject spoofed identity, duplicate metrics and stale receipts', () => {
  for (const patch of [{ organizationId: org }, { userId: org }, { cycle: '2027-Q5' }, { version: -1 },
    { plan: { ...objective, results: [] } }, { plan: { ...objective, results: objective.results.concat(objective.results) } }])
    assert.throws(() => goalRequest({ ...update, ...patch }));
  assert.throws(() => goalReply(update, [{ version: 2, day: asOf, plan: objective }]));
});
test('goal writes require current authority and team grants, auditors only read', async () => {
  const ctx = { enabled: true, rights, portfolio: async () => atlas, check: async () => {},
    policy: async q => q.action === 'goals' ? [] : [{ version: 1, day: asOf, plan: objective }] };
  const auditor = { ...ctx, rights: { ...rights, role: 'auditor' } };
  assert.deepEqual(await runAnalytics({ ...goal, scope: 'team' }, auditor), []);
  await assert.rejects(runAnalytics(update, auditor));
  await assert.rejects(runAnalytics({ ...update, scope: 'team' }, ctx));
  await assert.rejects(runAnalytics({ ...update, revision: 4 }, ctx));
  await assert.rejects(runAnalytics(update, { ...ctx, enabled: false }));
  assert.equal((await runAnalytics(update, ctx))[0].version, 1);
  for (const role of ['owner','admin']) assert.equal((await runAnalytics({ ...update, scope: 'team' },
    { ...ctx, rights: { ...rights, role } }))[0].version, 1);
});

import { notificationId, notifications, notificationRequest, notificationReply } from '../enexia/notifications.mjs';
const inboxQuery = { schema: notificationId, workspaceId, revision: 3, scope: 'personal', action: 'notifications' };
const counts = { reviews: 2, conflicts: 0, checkin: 7 };
const pref = { rule: 'reviews', version: 1, threshold: 2, mode: 'read', until: date(1), seen: 2 };
test('notifications deduplicate, reopen on change and expire at UTC midnight', () => {
  const items = notifications([pref], asOf, counts);
  assert.deepEqual(notificationReply(items).items.map(r => r.state), ['read','clear','new']);
  assert.equal(notifications([pref], date(1), counts).items[0].state, 'new');
  assert.equal(notifications([pref], asOf, { ...counts, reviews: 3 }).items[0].state, 'new');
  for (const mode of ['mute','snooze']) {
    assert.equal(notifications([{ ...pref, mode }], asOf, counts).items[0].state, mode);
    assert.equal(notifications([{ ...pref, mode }], date(1), counts).items[0].state, mode === 'mute' ? mode : 'new');
  }
  assert.throws(() => notifications([pref,pref], asOf, counts));
  assert.throws(() => notificationReply({ ...items, userId: org }));
});
test('notification settings reject forged scopes, unknown operations and invalid thresholds', () => {
  const change = { ...inboxQuery, action: 'configure', rule: 'reviews', version: 0, operation: 'threshold', value: 3 };
  assert.equal(notificationRequest(change), change);
  for (const patch of [{ userId: org }, { organizationId: org }, { scope: 'all' }, { rule: 'custom' },
    { operation: 'send' }, { value: 0 }, { value: 100 }, { value: 1.2 }, { version: -1 }])
    assert.throws(() => notificationRequest({ ...change, ...patch }));
});
test('notifications require activity and live analytics access and never expose goal content', async () => {
  const ctx = { enabled: true, rights, organizationId: org, portfolio: async () => atlas, check: async () => {},
    copilot: { capability: () => ({}) }, policy: async q => q.action === 'analytics' ? memoire :
      q.action === 'goals' ? [{ plan: objective, day: date(-8), version: 1 }] : [] };
  await assert.rejects(runAnalytics(inboxQuery, ctx));
  const allowed = { ...ctx, rights: { ...rights, features: [...features,'activity'] } };
  const result = await runAnalytics(inboxQuery, allowed);
  assert.equal(result.items[2].value, 8);
  assert.ok(!JSON.stringify(result).includes(objective.title));
  await assert.rejects(runAnalytics({ ...inboxQuery, scope: 'team' }, allowed));
  await assert.rejects(runAnalytics(inboxQuery, { ...allowed, check: async () => { throw Error('Revoked'); } }));
});
