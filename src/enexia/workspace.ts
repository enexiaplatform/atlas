import type { ActiveApp } from './platform';
import type { Access } from './admin';

export type Organization = { id: string; name: string };
export type Home = Access & { active: string; organizations: Organization[]; apps: ActiveApp[] };
export type Session = { token?: string; switchTo: (id: string) => Promise<void> };
export type Shortcut = { name: string; detail: string; open: () => void };
const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const prefix = '#enexia-home=';

export function takeHint(url: URL, clear: () => void) {
  if (url.pathname !== '/' || !url.hash.startsWith(prefix)) return null;
  const hint = url.hash.slice(prefix.length);
  clear();
  return !url.search && id.test(hint) ? hint : '';
}

export function launchAddress(value: string, origin: string) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin === origin || value !== url.origin + '/' + url.hash
    || !takeHint(url, () => {})) throw Error('Invalid destination');
  return value;
}

export async function workspaceRequest(host: ActiveApp, token: string | undefined,
  input: Record<string, unknown>, signal: AbortSignal, send = fetch) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (host === 'memoire' && input.action !== 'landing') {
    if (!token) throw Error('Sign in again');
    headers.set('Authorization', 'Bearer ' + token);
  }
  const response = await send(host === 'atlas' ? '/api/enexia/admin' : '/api/commercial?resource=enexia-admin', {
    method: 'POST', headers, credentials: host === 'atlas' && input.action !== 'landing' ? 'same-origin' : 'omit',
    cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin', body: JSON.stringify(input),
    signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]),
  });
  if (!response.ok) throw Error('Workspace unavailable');
  const data = await response.json();
  signal.throwIfAborted();
  return data;
}

function validOrganization(item: Organization) {
  return item && id.test(item.id) && typeof item.name === 'string' && !!item.name.trim();
}

export async function loadHome(host: ActiveApp, token: string | undefined, signal: AbortSignal, send = fetch) {
  const data: Home = await workspaceRequest(host, token, { action: 'workspace' }, signal, send);
  if (!data || typeof data.organization !== 'string' || !data.organization.trim()
    || !Number.isSafeInteger(data.revision) || data.revision < 1
    || !['owner', 'admin', 'auditor', 'member'].includes(data.role)
    || !Array.isArray(data.organizations) || !data.organizations.every(validOrganization)
    || data.organizations.filter(item => item.id === data.active).length !== 1
    || !Array.isArray(data.apps) || !data.apps.includes(host)) throw Error('Invalid workspace');
  return data;
}

export async function resolveHint(host: ActiveApp, hint: string, send = fetch): Promise<Organization> {
  if (!id.test(hint)) throw Error('Invalid launch');
  const item = await workspaceRequest(host, undefined, { action: 'landing', hint }, new AbortController().signal, send);
  if (!validOrganization(item)) throw Error('Launch expired');
  return item;
}

export function atlasSignIn(organizationId: string) {
  if (!id.test(organizationId)) throw Error('Invalid organization');
  const form = document.createElement('form');
  const input = document.createElement('input');
  input.name = 'organizationId';
  input.type = 'hidden';
  input.value = organizationId;
  form.method = 'post';
  form.action = '/api/enexia/start';
  form.append(input);
  document.body.append(form);
  form.submit();
  form.remove();
  return Promise.resolve();
}
