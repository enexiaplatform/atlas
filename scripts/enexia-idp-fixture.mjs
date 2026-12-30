// Offline SAML / Supabase Auth protocol double. Never imported by either app.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

export function fixture({
  issuer = 'https://id.example.test', apiKey = 'synthetic-publishable-key',
  userId = randomUUID(), org = { id: randomUUID(), name: 'Example Lab',
    providerId: randomUUID(), apps: ['memoire', 'atlas'] },
  claims = {}, rejectUser = false,
} = {}) {
  const secret = randomBytes(32).toString('base64url');
  const transactions = new Map();
  const codes = new Map();
  const issued = new Set();
  const redirects = [];
  const sessions = new Set();
  let prompts = 0;

  function login(url) {
    const pending = transactions.get(url);
    assert.ok(pending);
    transactions.delete(url);
    if (!sessions.has(pending.provider_id)) prompts++;
    sessions.add(pending.provider_id);
    const code = randomUUID();
    codes.set(code, pending);
    return code;
  }

  async function fetchImpl(url, init) {
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.headers.apikey, apiKey);
    const body = init.body && JSON.parse(init.body);
    if (url === issuer + '/auth/v1/sso') {
      assert.equal(init.method, 'POST');
      assert.equal(body.provider_id, org.providerId);
      assert.equal(body.skip_http_redirect, true);
      assert.equal(body.code_challenge_method, 's256');
      assert.match(body.code_challenge, /^[A-Za-z0-9_-]{43}$/);
      redirects.push(body.redirect_to);
      const loginUrl = 'https://saml.example.test/continue/' + randomUUID();
      transactions.set(loginUrl, body);
      return Response.json({ url: loginUrl });
    }
    if (url === issuer + '/auth/v1/token?grant_type=pkce') {
      assert.equal(init.method, 'POST');
      const pending = codes.get(body.auth_code);
      const challenge = createHash('sha256').update(body.code_verifier, 'ascii').digest('base64url');
      if (!pending || challenge !== pending.code_challenge) return new Response(null, { status: 400 });
      codes.delete(body.auth_code);
      const payload = {
        iss: issuer + '/auth/v1', sub: userId, role: 'authenticated', aud: 'authenticated',
        session_id: randomUUID(), exp: Math.floor(Date.now() / 1000) + 900,
        amr: [{ method: 'totp' }, { method: 'sso/saml', provider: pending.provider_id }], ...claims,
      };
      const token = 'synthetic.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.fixture';
      issued.add('Bearer ' + token);
      return Response.json({ access_token: token, refresh_token: randomUUID(), user: { id: userId } });
    }
    assert.equal(url, issuer + '/auth/v1/user');
    assert.equal(init.method, 'GET');
    if (rejectUser || !issued.has(init.headers.Authorization)) return new Response(null, { status: 401 });
    return Response.json({ id: userId });
  }
  return { issuer, apiKey, secret, org, userId, fetchImpl, login, redirects, prompts: () => prompts };
}
