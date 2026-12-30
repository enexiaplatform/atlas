import { readJson } from './transport.mjs';
// Enexia server adapter. Supabase Auth owns SAML, identity validation and one-use PKCE codes.
// Each host owns its membership lookup and must complete it before adopting a session.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isId = value => typeof value === 'string' && uuid.test(value);
const supported = new Set(['memoire', 'atlas']);
const ttl = 300;
const now = () => Math.floor(Date.now() / 1000);

function required(value) {
  if (!value) throw new Error('Enexia identity unavailable');
}

function httpsOrigin(value) {
  const u = new URL(value);
  required(u.protocol === 'https:' && u.origin === value);
  return u.origin;
}

export function directory(app, entries) {
  required(supported.has(app) && Array.isArray(entries) && entries.length > 0);
  const providers = new Set();
  const known = new Set();
  const local = new Set();
  const enabled = new Map();
  for (const { id, name, providerId, apps, localId = id } of entries) {
    required(isId(localId) && !local.has(localId));
    local.add(localId);
    required(isId(id) && isId(providerId) && !known.has(id) && !providers.has(providerId));
    required(typeof name === 'string' && name.trim() && name.length <= 100);
    required(Array.isArray(apps) && apps.length && new Set(apps).size === apps.length
      && apps.every(key => supported.has(key)));
    known.add(id);
    providers.add(providerId);
    if (apps.includes(app)) enabled.set(id, { id, localId, name: name.trim(), providerId });
  }
  required(enabled.size);
  return enabled;
}

// The verifier is sealed for a single host, callback, issuer and application.
// The HTTP adapter stores it only in a short-lived __Host- cookie.
function transactions(key, audience) {
  const aad = Buffer.from(JSON.stringify(audience));
  return {
    seal(data) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(aad);
      const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url');
    },
    open(cookie) {
      required(typeof cookie === 'string' && /^[A-Za-z0-9_-]{64,1024}$/.test(cookie));
      const bytes = Buffer.from(cookie, 'base64url');
      required(bytes.toString('base64url') === cookie);
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAAD(aad);
      decipher.setAuthTag(bytes.subarray(-16));
      const body = Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
      return JSON.parse(body.toString('utf8'));
    },
  };
}

export function createIdentity({
  app, origin, issuer, apiKey, secret, callbackPath, organizations, fetchImpl = fetch,
}) {
  const host = httpsOrigin(origin);
  const base = httpsOrigin(issuer);
  required(host !== base && typeof callbackPath === 'string'
    && /^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(callbackPath));
  required(typeof apiKey === 'string' && apiKey.trim() && !apiKey.startsWith('sb_secret_'));
  required(typeof secret === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(secret));
  const key = Buffer.from(secret, 'base64url');
  required(key.length === 32 && key.toString('base64url') === secret);
  const allowed = directory(app, organizations);
  const redirect = host + callbackPath;
  const box = transactions(key, ['enexia.sso.v1', app, base, redirect]);

  async function request(path, body, bearer) {
    const response = await fetchImpl(base + '/auth/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        apikey: apiKey,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    required(response.ok);
    return readJson(response, 65536);
  }

  async function authenticate(accessToken) {
    required(typeof accessToken === 'string' && accessToken.length <= 16384
      && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(accessToken));
    // Recheck the exact token against the configured issuer on every protected operation.
    const user = await request('user', undefined, accessToken);
    required(isId(user.id) && !user.is_anonymous);
    const claims = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'));
    required(claims.iss === base + '/auth/v1' && claims.sub === user.id
      && claims.aud === 'authenticated' && claims.role === 'authenticated'
      && Number.isSafeInteger(claims.exp) && claims.exp > now());
    const saml = Array.isArray(claims.amr) && claims.amr.filter(a => a?.method === 'sso/saml');
    required(saml && saml.length === 1);
    const org = Array.from(allowed.values()).find(entry => entry.providerId === saml[0].provider);
    required(org);
    return Object.freeze({
      subject: base + '#' + user.id, userId: user.id, organizationId: org.id,
      localOrganizationId: org.localId, providerId: org.providerId, expiresAt: claims.exp, accessToken,
    });
  }

  return Object.freeze({
    authenticate,
    origin: host,
    list: () => Array.from(allowed.values(), ({ id, name }) => ({ id, name })),
    localId: id => allowed.get(id)?.localId,
    async start(organizationId) {
      const org = allowed.get(organizationId);
      required(org);
      const verifier = randomBytes(32).toString('base64url');
      const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
      const { url } = await request('sso', {
        provider_id: org.providerId, redirect_to: redirect, skip_http_redirect: true,
        code_challenge: challenge, code_challenge_method: 's256',
      });
      const login = new URL(url);
      required(login.protocol === 'https:' && !login.username && !login.password);
      return {
        url: login.href,
        cookie: box.seal({ verifier, organizationId, localId: org.localId, providerId: org.providerId, issued: now() }),
      };
    },
    async finish(code, cookie) {
      required(typeof code === 'string' && /^[A-Za-z0-9._~-]{8,1024}$/.test(code));
      const tx = box.open(cookie);
      const org = allowed.get(tx.organizationId);
      required(org && org.localId === tx.localId && org.providerId === tx.providerId
        && tx.issued <= now() && now() - tx.issued < ttl);
      const tokens = await request('token?grant_type=pkce', { auth_code: code, code_verifier: tx.verifier });
      const { access_token: accessToken, refresh_token: refreshToken } = tokens;
      required(typeof refreshToken === 'string' && refreshToken.length > 0);
      const session = await authenticate(accessToken);
      required(session.userId === tokens.user?.id && session.organizationId === org.id);
      return Object.freeze({ ...session, refreshToken });
    },
  });
}
