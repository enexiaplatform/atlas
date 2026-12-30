import { governanceCommand, evidence, validateGovernance } from './governance.mjs';
import { readJson } from './transport.mjs';
import { createHmac } from 'node:crypto';
import { exact, requireValid, uuid } from './contracts.mjs';
import { entityCommand, entityReply } from './entities.mjs';
import { insightRequest, insightGraph } from './insights.mjs';
import { directory } from './identity.mjs';

const apps = ['memoire', 'atlas'];
const features = ['references', 'automation', 'activity', 'discovery', 'links', 'insights', 'copilot', 'generation', 'agents', 'analytics', 'teamAnalytics'];
const roles = ['member', 'auditor', 'admin', 'owner'];

// Only the server may bind a session, select a provider, or inspect a delegated
// request. No client command contains a caller, organization or access proof.
export function command(value) {
  const action = value?.action;
  if (['guard','attest','evidence'].includes(action)) return governanceCommand(value);
  if (action === 'access' || action === 'snapshot' || action === 'workspace') {
    exact(value, ['action']);
    return value;
  }
  if (action === 'landing') {
    exact(value, ['action', 'hint']);
    uuid(value.hint);
    return value;
  }
  requireValid(Number.isSafeInteger(value?.revision) && value.revision > 0 && value.revision <= 2147483647);
  const fields = ['action', 'revision'];
  if (action === 'catalog' || action === 'installation') {
    exact(value, [...fields, 'expected', ...(action === 'installation' ? ['key','enabled'] : [])]);
    uuid(value.expected);
    if (action === 'installation') requireValid(apps.includes(value.key) && typeof value.enabled === 'boolean');
  } else if (action === 'launch') {
    exact(value, [...fields, 'target', 'expected']);
    uuid(value.expected);
    requireValid(apps.includes(value.target));
  } else if (action === 'member') {
    exact(value, [...fields, 'id', 'department', 'role', 'active', 'apps', 'connected']);
    uuid(value.id);
    if (value.department !== null) uuid(value.department);
    requireValid(roles.slice(0, 3).includes(value.role) && typeof value.active === 'boolean'
      && typeof value.connected === 'boolean' && Array.isArray(value.apps)
      && new Set(value.apps).size === value.apps.length && value.apps.every(a => apps.includes(a)));
  } else if (action === 'toggle') {
    exact(value, [...fields, 'key', 'enabled']);
    requireValid([...apps, ...features].includes(value.key) && typeof value.enabled === 'boolean');
  } else if (action === 'rename' || action === 'department') {
    exact(value, [...fields, 'name']);
    requireValid(typeof value.name === 'string' && value.name.trim() === value.name && value.name.length
      && value.name.length <= 80 && !/[\p{Cc}\p{Cf}]/u.test(value.name));
  } else {
    requireValid(action === 'removeDepartment');
    exact(value, [...fields, 'id']);
    uuid(value.id);
  }
  return value;
}

export function permits(rights, feature) {
  if (!features.includes(feature)) return false;
  if (!rights) return !['links', 'insights', 'copilot', 'generation', 'agents', 'analytics', 'teamAnalytics'].includes(feature); // Legacy host with the management gate disabled.
  return Array.isArray(rights.features) && rights.features.includes(feature)
    && (feature !== 'teamAnalytics' || (['owner', 'admin', 'auditor'].includes(rights.role) && permits(rights, 'analytics')))
    && (feature !== 'analytics' || (permits(rights, 'links') && permits(rights, 'automation')))
    && (feature !== 'agents' || (['member', 'admin', 'owner'].includes(rights.role)
      && permits(rights, 'copilot') && permits(rights, 'automation')))
    && (feature !== 'generation' || permits(rights, 'copilot'))
    && (feature !== 'copilot' || permits(rights, 'insights'))
    && (feature !== 'insights' || permits(rights, 'links'))
    && (feature !== 'links' || rights.features.includes('references'))
    && (feature !== 'activity' || rights.features.includes('automation'));
}

// Compare effective grants at both ends of a long-running read. The host
// binds the immutable session and canonical organization, never the display name.
export function currentGrant(before, after, feature) {
  return !!before && !!after && Number.isSafeInteger(before.revision) && before.revision > 0
    && before.revision === after.revision && roles.includes(before.role) && before.role === after.role
    && permits(before, feature) && permits(after, feature);
}

export function policyClient({ env, app, issuer, apiKey, organizations, send = fetch }) {
  if (env.ENEXIA_ADMIN_ENABLED === undefined || env.ENEXIA_ADMIN_ENABLED === 'false') return null;
  requireValid(apps.includes(app) && env.ENEXIA_ADMIN_ENABLED === 'true' && env.ENEXIA_SSO_ENABLED === 'true'
    && (app === 'atlas' ? env.ATLAS_ENVIRONMENT === 'staging' : env.VERCEL_ENV === 'preview')
    && new URL(issuer).origin === issuer && issuer.startsWith('https://'));
  const orgs = directory(app, organizations);
  const keys = JSON.parse(env.ENEXIA_ADMIN_KEYS);
  const used = new Set([env.ENEXIA_SSO_SECRET, apiKey,
    ...Object.values(JSON.parse(env.ENEXIA_WORKFLOW_STORE_KEYS || '{}')),
    ...Object.values(JSON.parse(env.ATLAS_DISCOVERY_KEYS || '{}')),
    ...JSON.parse(env.ENEXIA_EXCHANGE_ROUTES || '[]').flatMap(r => [r.secret, r.consumerKey])]);
  for (const id of orgs.keys()) {
    const key = keys[id];
    requireValid(typeof key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key)
      && Buffer.from(key, 'base64url').toString('base64url') === key && !used.has(key));
    used.add(key);
  }
  // Only server configuration may supply an origin. Missing entries leave
  // the corresponding app local. No URL or sign-in identity from the caller.
  const origins = new Map();
  for (const [id, value] of Object.entries(JSON.parse(env.ENEXIA_WORKSPACE_ORIGINS || '{}'))) {
    const url = new URL(value);
    requireValid(apps.includes(id) && url.protocol === 'https:' && value === url.origin && value !== issuer
      && (id === app ? value === env.ENEXIA_APP_ORIGIN : value !== env.ENEXIA_APP_ORIGIN)
      && !Array.from(origins.values()).includes(value));
    origins.set(id, value);
  }
  const directoryItems = Array.from(orgs.values(), ({ id, name }) => ({ id, name }));
  const linked = (id, target) => origins.has(app) && origins.has(target) && app !== target
    && organizations.find(org => org.id === id)?.apps.includes(target);
  async function request({ organizationId, subject, accessToken, session }, input = { action: 'access' }) {
    const governance = ['guard','attest','evidence'].includes(input.action);
    if (governance) {
      governanceCommand(input);
      requireValid(input.expected === organizationId);
    }
    const marketplace = ['catalog','installation'].includes(input.action);
    if (marketplace) {
      command(input);
      requireValid(input.expected === organizationId && (input.action === 'catalog' || linked(organizationId, input.key)));
    }
    if (input.action === 'launch') {
      requireValid(input.expected === organizationId && linked(organizationId, input.target));
    }
    requireValid(input.action !== 'landing');
    if (input.action === 'reserve') {
      exact(input, ['action', 'revision']);
      requireValid(Number.isSafeInteger(input.revision) && input.revision > 0);
    }
    if (input.action === 'insights') insightRequest(input.request);
    if (input.action === 'entities') entityCommand(app, input.request);
    const org = orgs.get(organizationId);
    requireValid(org && subject?.startsWith(issuer + '#'));
    const userId = uuid(subject.slice(issuer.length + 1));
    const key = keys[organizationId];
    const headers = { 'Content-Type': 'application/json', apikey: apiKey, 'x-enexia-control': key };
    if (app === 'memoire' || input.action === 'bind') {
      requireValid(accessToken);
      headers.Authorization = 'Bearer ' + accessToken;
    }
    if (app === 'atlas' && input.action !== 'inspect') {
      requireValid(typeof session === 'string' && session.startsWith('e1.'));
      headers['x-enexia-ticket'] = createHmac('sha256', Buffer.from(key, 'base64url'))
        .update('enexia.control.v1\n' + session).digest('base64url');
    }
    const response = await send(issuer + '/rest/v1/rpc/enexia_control', {
      method: 'POST', cache: 'no-store', redirect: 'error', credentials: 'omit',
      headers, referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(4500),
      body: JSON.stringify({ p_organization: organizationId, p_provider: org.providerId,
        p_app: app, p_user: userId, p_command: input }),
    });
    if (!response.ok) throw Object.assign(Error('Administration unavailable'), {
      status: response.status === 409 ? 409 : 403,
    });
    const limit = input.action === 'analytics' ? 32768 : input.action === 'agent' ? 4096 : input.action === 'insights' ? 131072
      : ['access', 'inspect', 'bind', 'workspace', 'launch'].includes(input.action) ? 16384 : 524288;
    const data = await readJson(response, limit);
    if (marketplace) {
      exact(data, ['revision','installed','registered']);
      requireValid(data.revision === input.revision + Number(input.action === 'installation'));
      for (const ids of [data.registered, data.installed]) requireValid(Array.isArray(ids)
        && ids.includes(app) && ids.every(id => apps.includes(id)) && new Set(ids).size === ids.length);
      const registered = data.registered.filter(id => id === app || linked(organizationId, id));
      return { revision: data.revision, registered, installed: data.installed.filter(id => registered.includes(id)) };
    }
    if (input.action === 'reserve') {
      exact(data, ['reserved']);
      requireValid(data.reserved === true);
      return true;
    }
    // The agent orchestrator validates the receipt against the fresh evidence.
    if (['agent','analytics','goals','checkin','notifications','configure'].includes(input.action)) return data;
    if (input.action === 'insights') return insightGraph(input.request, data);
    if (input.action === 'entities') return entityReply(app, input.request, data);
    if (input.action === 'launch') {
      exact(data, ['hint']);
      return { href: origins.get(input.target) + '/#enexia-home=' + uuid(data.hint) };
    }
    requireValid(Array.isArray(data?.features) && data.features.every(f => features.includes(f)));
    if (input.action === 'inspect') {
      exact(data, ['features']);
    } else {
      requireValid(roles.includes(data.role) && typeof data.organization === 'string'
        && Number.isSafeInteger(data.revision) && data.revision > 0);
      if (input.action === 'workspace') {
        exact(data, ['organization', 'role', 'features', 'revision', 'apps']);
        requireValid(Array.isArray(data.apps) && data.apps.includes(app) && data.apps.every(id => apps.includes(id)));
        return { ...data, active: organizationId, organizations: directoryItems,
          apps: apps.filter(id => id === app || (data.apps.includes(id) && linked(organizationId, id))) };
      }
      if (['bind', 'access'].includes(input.action)) exact(data, ['organization', 'role', 'features', 'revision']);
      else {
        exact(data, ['actor', 'role', 'organization', 'revision', 'apps', 'features', 'members', 'departments', 'audit', 'governance']);
        validateGovernance(data.governance, data.revision, organizationId);
        requireValid(data.actor === userId && data.role !== 'member'
          && [data.apps, data.members, data.departments, data.audit].every(Array.isArray));
        if (input.action === 'evidence') return evidence(data, apps, organizationId, input.revision);
        if (governance) {
          requireValid(data.role === 'owner' && data.revision === input.revision + 1);
          if (input.action === 'guard') requireValid(data.governance[input.key] === input.enabled);
          else requireValid(data.governance.current && data.governance.scope === input.scope);
        }
      }
    }
    return data;
  }
  request.landing = async hint => {
    requireValid(origins.has(app));
    const response = await send(issuer + '/rest/v1/rpc/enexia_landing', {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: apiKey },
      cache: 'no-store', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(4500), body: JSON.stringify({ p_hint: uuid(hint), p_app: app }),
    });
    requireValid(response.ok);
    const id = uuid(await readJson(response, 128));
    const item = directoryItems.find(org => org.id === id);
    requireValid(item);
    return item;
  };
  return request;
}
