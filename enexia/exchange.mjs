import { readJson } from './transport.mjs';
// Server-only transport. The host resolves the login and checks database membership.
// A signed read delegates no writes. The target must separately authorize both principals.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { analyticsId } from './contracts.mjs';
import { activityId, workflowId, allowedWorkflows } from './workflows.mjs';
import { directory } from './identity.mjs';
import { searchId, exact, operation, reply, requireValid, uuid, validateInput, validateRequest } from './contracts.mjs';

const now = () => Math.floor(Date.now() / 1000);
const unavailable = () => { throw new Error('Enexia exchange unavailable'); };
const keyPattern = /^[A-Za-z0-9_-]{43}$/;

function originOnly(value) {
  const url = new URL(value);
  requireValid(url.protocol === 'https:' && url.origin === value);
  return value;
}

// Fixed, validated schemas use scalar fields, plain objects and ordered arrays.
function canonical(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

function sign(key, purpose, audience, credential, message) {
  return createHmac('sha256', key)
    .update(canonical(['enexia.api.v1', purpose, audience, credential, message]))
    .digest('base64url');
}
function authentic(expected, received) {
  requireValid(typeof received === 'string' && keyPattern.test(received)
    && timingSafeEqual(Buffer.from(expected), Buffer.from(received)));
}

export function createExchange({ app, origin, issuer, organizations, routes, ssoSecret, workflowsEnabled = false, fetchImpl = fetch }) {
  originOnly(origin);
  originOnly(issuer);
  requireValid(issuer !== origin && Array.isArray(routes) && routes.length > 0);
  const enabled = directory(app, organizations);
  const catalog = new Map(), secrets = new Set([ssoSecret]), consumers = new Set();
  for (const entry of routes) {
    const { organizationId, workspaceId, atlasOrigin, consumerId, secret, consumerKey } = entry;
    const org = enabled.get(uuid(organizationId));
    const grant = organizations.find(item => item.id === organizationId);
    requireValid(org && grant.apps.includes('memoire') && grant.apps.includes('atlas'));
    requireValid(originOnly(atlasOrigin) !== issuer && (app === 'atlas' ? atlasOrigin === origin : atlasOrigin !== origin));
    requireValid(typeof secret === 'string' && keyPattern.test(secret) && !secrets.has(secret));
    const key = Buffer.from(secret, 'base64url');
    requireValid(key.toString('base64url') === secret && !consumers.has(uuid(consumerId)));
    if (app === 'memoire') {
      requireValid(typeof consumerKey === 'string' && keyPattern.test(consumerKey)
        && secret !== consumerKey && !secrets.has(consumerKey));
      secrets.add(consumerKey);
    }
    requireValid(!catalog.has(uuid(workspaceId)));
    consumers.add(consumerId);
    secrets.add(secret);
    const workflows = allowedWorkflows(entry.workflows, workflowsEnabled, app);
    requireValid(entry.entities === undefined || typeof entry.entities === 'boolean');
    requireValid(entry.agents === undefined || typeof entry.agents === 'boolean');
    catalog.set(workspaceId, { agents: entry.agents === true, entities: entry.entities === true, org, atlasOrigin, consumerId, key, consumerKey, workflows });
  }

  function lookup(workspaceId, orgId, providerId, workflow) {
    const route = catalog.get(workspaceId);
    requireValid(route && route.org.id === orgId && route.org.providerId === providerId);
    if (workflow) requireValid(route.workflows.has(workflow));
    return route;
  }

  function supports(session) {
    return app === 'memoire' && !!session && typeof session.userId === 'string'
      && Number.isSafeInteger(session.expiresAt)
      && session.expiresAt > now() && session.subject === issuer + '#' + session.userId
      && [...catalog.values()].some(({ org }) =>
        session.organizationId === org.id && session.providerId === org.providerId);
  }

  function canWatch(session, workspaceId, grant = workflowId) {
    return supports(session) && [...catalog].some(([id, route]) =>
      (workspaceId === undefined || workspaceId === id) && route.org.id === session.organizationId
      && route.org.providerId === session.providerId && route.workflows.has(grant));
  }

  function searchRoute(organizationId, workspaceId) {
    const route = catalog.get(workspaceId);
    if (!route || route.org.id !== organizationId || !route.workflows.has(searchId)) return null;
    return { consumerId: route.consumerId, providerId: route.org.providerId, localId: route.org.localId };
  }

  function entityRoute(organizationId, workspaceId) {
    const route = catalog.get(workspaceId);
    if (!route?.entities || route.org.id !== organizationId) return null;
    return { consumerId: route.consumerId, providerId: route.org.providerId, localId: route.org.localId };
  }

  function analyticsEnabled(organizationId, workspaceId) {
    const route = catalog.get(workspaceId);
    return !!route?.entities && route.org.id === organizationId && route.workflows.has(analyticsId);
  }

  function agentEnabled(organizationId, workspaceId) {
    const route = catalog.get(workspaceId);
    return !!route?.agents && route.entities && route.org.id === organizationId && route.workflows.has(workflowId);
  }

  function centerEnabled(organizationId, workspaceId) {
    const route = catalog.get(workspaceId);
    return !!route && route.org.id === organizationId && route.workflows.has(activityId);
  }

  function prepare(name, session, input) {
    requireValid(supports(session));
    const spec = operation(name);
    requireValid(spec.from === app);
    const { workspaceId, ...payload } = input;
    validateInput(name, payload);
    const { organizationId, userId, providerId } = session;
    const route = lookup(workspaceId, organizationId, providerId, spec.workflow);
    if (name === 'portfolio') requireValid(route.entities);
    if (spec.requiresEntities) {
      requireValid(route.entities);
      payload.related = payload.related.map(pin => ({ ...pin }));
    }
    const issuedAt = now();
    const body = {
      type: spec.type, requestId: randomUUID(), source: app, target: spec.to,
      organizationId, workspaceId, userId, consumerId: route.consumerId, issuer, providerId,
      issuedAt, expiresAt: Math.min(session.expiresAt, issuedAt + 30), payload,
    };
    validateRequest(name, body, issuedAt);
    const url = route.atlasOrigin + spec.path;
    const authorization = 'Bearer ' + route.consumerKey;
    return { url, body, headers: {
      'content-type': 'application/json', authorization,
      'x-enexia-signature': sign(route.key, 'POST', url, authorization, body),
    } };
  }

  async function call(name, session, input) {
    try {
      const { url, body, headers } = prepare(name, session, input);
      const response = await fetchImpl(url, {
        method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      });
      const received = await readJson(response);
      exact(received, ['message', 'signature']);
      const expected = reply(name, body, received.message.data);
      exact(received.message, Object.keys(expected));
      requireValid(body.expiresAt > now() && canonical(received.message) === canonical(expected));
      const route = catalog.get(body.workspaceId);
      authentic(sign(route.key, 'response', url, body.requestId, expected), received.signature);
      return expected.data;
    } catch { unavailable(); }
  }

  // A response must correspond to a request verified by this instance.
  const verified = new WeakMap();
  function verify(name, body, headers) {
    const spec = operation(name);
    requireValid(app === spec.to && headers && typeof headers.authorization === 'string'
      && /^Bearer [A-Za-z0-9_-]{43}$/.test(headers.authorization));
    validateRequest(name, body, now());
    const route = lookup(body.workspaceId, body.organizationId, body.providerId, spec.workflow);
    requireValid(body.consumerId === route.consumerId && body.issuer === issuer);
    const url = origin + spec.path;
    authentic(sign(route.key, 'POST', url, headers.authorization, body), headers['x-enexia-signature']);
    const payload = { ...body.payload };
    if (name === 'portfolio') requireValid(route.entities);
    if (spec.requiresEntities) {
      requireValid(route.entities);
      payload.related = Object.freeze(payload.related.map(pin => Object.freeze({ ...pin })));
    }
    const request = Object.freeze({ ...body, payload: Object.freeze(payload) });
    verified.set(request, { name, url, key: route.key });
    return {
      request, consumerId: route.consumerId, localOrganizationId: route.org.localId,
      subject: issuer + '#' + request.userId,
    };
  }

  function respond(request, data) {
    const context = verified.get(request);
    requireValid(context && request.expiresAt > now());
    verified.delete(request);
    const message = reply(context.name, request, data);
    return { message, signature: sign(context.key, 'response', context.url, request.requestId, message) };
  }

  return app === 'memoire' ? Object.freeze({ supports, canWatch, prepare, call, entityRoute, agentEnabled, analyticsEnabled }) : Object.freeze({ verify, respond, centerEnabled, searchRoute, entityRoute, agentEnabled, analyticsEnabled });
}
