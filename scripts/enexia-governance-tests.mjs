import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import test from 'node:test';
import { command, policyClient } from '../enexia/administration.mjs';
import { evidence, validateEvidence, validateGovernance } from '../enexia/governance.mjs';
import { fixture } from './enexia-idp-fixture.mjs';

const apps = ['memoire','atlas'];
const id = randomUUID();
const status = { organizationId: id, pauseConnections: false, restrictAI: true, scope: 'a'.repeat(64),
  current: false, reviewedAt: null, reviewedRevision: null };
const sample = { role: 'auditor', apps, governance: status, revision: 3, members: [
  { role: 'owner', name: 'Hidden', apps, active: true },
  { role: 'admin', name: 'Hidden', apps, active: false },
  { role: 'auditor', name: 'Hidden', apps: ['atlas'], active: true },
], audit: [{ revision: 3, actor: 'Hidden', previous: 'private' }, { revision: 2 }] };

test('governance writes require exact commands, a bound revision and explicit attestation', () => {
  const base = { expected: id, revision: 3 };
  const guard = { ...base, action: 'guard', key: 'pauseConnections', enabled: true };
  const review = { ...base, action: 'attest', confirmed: true, scope: status.scope };
  for (const input of [guard, review, { ...base, action: 'evidence' }]) {
    assert.deepEqual(command(input), input);
    for (const patch of [{ actor: id }, { role: 'owner' }, { expected: 'unknown' }, { revision: 0 }])
      assert.throws(() => command({ ...input, ...patch }));
  }
  for (const input of [{ ...guard, key: 'other' }, { ...guard, enabled: 'true' }, { ...review, scope: 'old' },
    { ...review, confirmed: false }, { ...guard, action: 'toggle' }, { ...review, action: 'evidence' }])
    assert.throws(() => command(input));
});

test('review evidence excludes roster details, raw audit payloads and scope fingerprints', () => {
  const result = evidence(sample, apps, id, 3);
  assert.deepEqual(result.activeRoles, { owner: 1, admin: 0, auditor: 1, member: 0 });
  assert.deepEqual(result.assignments.map(row => row.active), [1,2]);
  assert.equal(result.audit.continuous, true);
  assert.doesNotMatch(JSON.stringify(result), /Hidden|private|previous|actor|scope|members/);
  assert.equal(evidence({ ...sample, audit: [{ revision: 3 }] }, apps, id, 3).audit.continuous, false);
  assert.throws(() => evidence({ ...sample, role: 'member' }, apps, id, 3));
  assert.throws(() => validateEvidence({ ...result, members: [] }, apps, id, 3));
  assert.throws(() => validateEvidence(result, apps, randomUUID(), 3));
  assert.throws(() => validateEvidence(result, apps, id, 4));
  assert.throws(() => validateEvidence({ ...result, status: { ...result.status, secret: 'x' } }, apps, id, 3));
});

test('review status requires a matching revision and a valid timestamp', () => {
  const valid = { ...status, current: true, reviewedRevision: 3, reviewedAt: new Date().toISOString() };
  assert.equal(validateGovernance(valid, 3, id).current, true);
  for (const patch of [{ reviewedRevision: 2 }, { reviewedAt: null }, { reviewedAt: 'invalid' },
    { current: 1 }, { restrictAI: null }, { organizationId: randomUUID() }])
    assert.throws(() => validateGovernance({ ...valid, ...patch }, 3, id));
});

test('future host assignments require explicit registration and do not change existing counts', () => {
  const extra = { ...sample, apps: [...apps, 'example'],
    members: [...sample.members, { active: true, role: 'member', apps: ['example'] }] };
  assert.throws(() => evidence(extra, apps, id, 3));
  const result = evidence(extra, extra.apps, id, 3);
  assert.deepEqual(result.assignments.map(row => row.active), [1,2,1]);
  assert.throws(() => validateEvidence(result, apps, id, 3));
});

test('both transports bind the evidence request and reject a changed issuer scope', async () => {
  for (const app of apps) {
    const { org, issuer, userId } = fixture();
    let calls = 0;
    const key = randomBytes(32).toString('base64url');
    const env = { ENEXIA_SSO_ENABLED: 'true', ENEXIA_ADMIN_ENABLED: 'true', VERCEL_ENV: 'preview',
      ATLAS_ENVIRONMENT: 'staging', ENEXIA_ADMIN_KEYS: JSON.stringify({ [org.id]: key }) };
    const client = policyClient({ app, issuer, env, organizations: [org], apiKey: 'public', send: async () => {
      calls++;
      return Response.json({ ...sample, actor: userId, organization: 'Demo', departments: [], features: [],
        governance: { ...status, organizationId: calls === 1 ? org.id : randomUUID() } });
    } });
    const actor = { organizationId: org.id, subject: issuer + '#' + userId, accessToken: 'fixture', session: 'e1.fixture' };
    const query = { action: 'evidence', expected: org.id, revision: 3 };
    await assert.rejects(client(actor, { ...query, expected: id }));
    assert.equal(calls, 0);
    assert.equal((await client(actor, query)).status.organizationId, org.id);
    await assert.rejects(client(actor, query));
  }
});
