import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { command, permits, policyClient } from '../enexia/administration.mjs';
import { fixture } from './enexia-idp-fixture.mjs';

test('administration input never selects its own identity or an unregistered app', () => {
  const { userId } = fixture();
  const member = { action: 'member', id: userId, role: 'member', department: null,
    active: false, connected: false, apps: ['memoire'], revision: 1 };
  assert.deepEqual(command(member), member);
  for (const invalid of [null, { action: 'bind' }, { action: 'inspect' }, { action: 'snapshot', organizationId: userId },
    { ...member, revision: 0 }, { ...member, role: 'owner' }, { ...member, active: 'true' },
    { ...member, apps: ['atlas', 'atlas'] }, { ...member, apps: ['helm'] }, { ...member, actor: userId },
    { action: 'toggle', key: '*', enabled: true, revision: 1 }, { action: 'department', revision: 1, name: ' ' }])
    assert.throws(() => command(invalid));
  assert.ok(!permits({ features: ['activity'] }, 'activity'));
  assert.ok(permits({ features: ['automation', 'activity'] }, 'activity'));
  assert.ok(!permits({ features: [] }, 'references'));
});

test('Atlas binds once with the verified grant and uses a separate opaque proof on each check', async () => {
  const { org, issuer, userId } = fixture();
  const key = randomBytes(32).toString('base64url');
  const env = { ENEXIA_SSO_ENABLED: 'true', ENEXIA_ADMIN_ENABLED: 'true', ATLAS_ENVIRONMENT: 'staging',
    ENEXIA_ADMIN_KEYS: JSON.stringify({ [org.id]: key }) };
  const calls = [];
  const config = { app: 'atlas', env, issuer, apiKey: 'public', organizations: [org], send: async (url, o) => {
    assert.equal(url, issuer + '/rest/v1/rpc/enexia_control');
    assert.equal(o.cache, 'no-store');
    assert.equal(o.redirect, 'error');
    assert.equal(o.headers['x-enexia-control'], key);
    assert.equal(JSON.parse(o.body).p_user, userId);
    calls.push(o);
    return Response.json({ role: 'member', revision: 3, organization: 'Pilot', features: [] });
  } };
  const policy = policyClient(config);
  const ctx = { subject: issuer + '#' + userId, organizationId: org.id, session: 'e1.private-cookie' };
  await policy({ ...ctx, accessToken: 'test-grant' }, { action: 'bind' });
  await policy(ctx);
  assert.equal(calls[0].headers.Authorization, 'Bearer test-grant');
  assert.ok(!calls[1].headers.Authorization);
  assert.ok(!JSON.stringify(calls).includes(ctx.session));
  assert.equal(calls[0].headers['x-enexia-ticket'], calls[1].headers['x-enexia-ticket']);
  await assert.rejects(policy({ ...ctx, session: undefined }));
  await assert.rejects(policy({ ...ctx, organizationId: userId }));
  assert.throws(() => policyClient({ ...config, env: { ...env, ENEXIA_SSO_SECRET: key } }));
  assert.throws(() => policyClient({ ...config, env: { ...env, ATLAS_ENVIRONMENT: 'production' } }));
  await assert.rejects(policyClient({ ...config, send: async () => Response.json({}) })(ctx));
});
