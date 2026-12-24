import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { createExchange } from '../enexia/exchange.mjs';
import { allowedWorkflows, reviewState, workflowId, workflows } from '../enexia/workflows.mjs';
import { fixture } from './enexia-idp-fixture.mjs';

const key = () => randomBytes(32).toString('base64url');
const event = { id: randomUUID(), seq: '9007199254740996', version: 10, occurredAt: '2026-11-02T00:00:00.000Z' };

test('workflow grants require both applications, an exact route and a registered workflow', () => {
  const { org, issuer, userId } = fixture();
  const other = fixture().org;
  const atlasOrigin = 'https://atlas.example.test';
  const makeRoute = organizationId => ({ organizationId, workspaceId: randomUUID(), consumerId: randomUUID(),
    atlasOrigin, secret: key(), consumerKey: key() });
  const first = { ...makeRoute(org.id), workflows: [workflowId] };
  const second = makeRoute(org.id);
  const third = makeRoute(other.id);
  const config = { issuer, routes: [first, second, third], organizations: [org, other], workflowsEnabled: true };
  const client = { ...config, app: 'memoire', origin: 'https://memoire.example.test' };
  const server = { ...config, app: 'atlas', origin: atlasOrigin };
  const session = { organizationId: org.id, userId, subject: issuer + '#' + userId,
    providerId: org.providerId, expiresAt: Math.floor(Date.now()/1000) + 300 };
  const memo = createExchange(client);
  const pin = { workspaceId: first.workspaceId, assetId: randomUUID(), version: 9 };
  assert.ok(memo.canWatch(session));
  assert.ok(!memo.canWatch(session, second.workspaceId));
  assert.ok(!memo.canWatch({ ...session, organizationId: other.id, providerId: other.providerId }));
  assert.throws(() => memo.prepare('inspect', session, { ...pin, workspaceId: second.workspaceId }));
  assert.ok(memo.prepare('resolve', session, { ...pin, workspaceId: second.workspaceId }));
  assert.throws(() => memo.prepare('inspect', session, { ...pin, workflowId }));
  const { body, headers } = memo.prepare('inspect', session, pin);
  for (const change of [{ workflowsEnabled: false }, { workflowsEnabled: 'true' },
    { routes: [{ ...first, workflows: [] }] }]) {
    const disabled = createExchange({ ...client, ...change });
    assert.equal(disabled.canWatch(session), false);
    assert.throws(() => disabled.prepare('inspect', session, pin));
    assert.throws(() => createExchange({ ...server, ...change }).verify('inspect', body, headers));
  }
  const atlas = createExchange(server);
  assert.throws(() => atlas.verify('resolve', body, headers));
  for (const value of ['*', ['*'], ['constructor'], [workflowId, workflowId], ['other.v1']])
    assert.throws(() => allowedWorkflows(value, true, 'atlas'));
  assert.throws(() => allowedWorkflows([workflowId], true, 'helm'));
  const inspection = () => atlas.verify('inspect', body, headers).request;
  assert.throws(() => atlas.respond(inspection(), { status: 'current', title: 'private', reviewDate: null }));
  assert.throws(() => atlas.respond(inspection(), { status: 'invalidated', event: { ...event, version: 9 } }));
  assert.deepEqual(atlas.respond(inspection(), { status: 'invalidated', event }).message.data.event, event);
});

test('the same subscription derives one review at the seven day, midnight and withdrawal boundaries', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2030-03-01T23:59:59.999Z') });
  const current = reviewDate => ({ status: 'current', reviewDate });
  const review = data => workflows[workflowId].evaluate(data, 9);
  assert.deepEqual(review(current(null)), { state: 'watching', reviewDate: null });
  const date = '2030-03-09';
  assert.equal(review(current(date)).state, 'watching');
  t.mock.timers.tick(1);
  assert.deepEqual(review(current(date)), { state: 'due', reviewDate: date });
  t.mock.timers.tick(8 * 86400000 - 1);
  assert.equal(review(current(date)).state, 'due');
  t.mock.timers.tick(1);
  assert.throws(() => review(current(date)));
  assert.deepEqual(review({ status: 'expired', reviewDate: date }), { state: 'expired', reviewDate: date });
  const change = { status: 'invalidated', event };
  for (let attempt = 0; attempt < 3; attempt++)
    assert.deepEqual(review(change), { state: 'changed', reviewDate: null });
});

test('ambiguous or private signals do not produce an action', () => {
  for (const data of [
    { status: 'current', reviewDate: '2099-02-29' }, { status: 'current', reviewDate: '2000-01-01' },
    { status: 'expired', reviewDate: null }, { status: 'expired', reviewDate: '2099-01-01' },
    { status: 'invalidated', event, reviewDate: null }, { status: 'invalidated', event: { ...event, seq: '0' } },
    { status: 'invalidated', event: { ...event, version: 9 } }, { status: 'invalidated' },
    { status: 'revoked', reviewDate: null }, { status: 'current', reviewDate: null, role: 'editor' },
  ]) assert.throws(() => reviewState(data, 9));
});
