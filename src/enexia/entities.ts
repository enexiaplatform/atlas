import { entityCommand, entityReply, schema, type Action } from '../../enexia/entities.mjs';
import type { ActiveApp } from './platform';

export type Pin = { workspaceId: string; assetId: string; version: number };
export type LinkScope = Pin & { host: ActiveApp; token?: string };

export async function loadEntities(scope: LinkScope, action: Action, signal: AbortSignal, send = fetch) {
  const { host, token, workspaceId, assetId, version } = scope;
  const input = entityCommand(host, { schema, workspaceId,
    document: { app: 'atlas', kind: 'document', id: assetId, version }, ...action });
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (host === 'memoire') {
    if (!token) throw Error('Login required');
    headers.set('authorization', 'Bearer ' + token);
    headers.set('x-memoire-data-workspace', 'default');
  }
  signal.throwIfAborted();
  const response = await send(host === 'atlas' ? '/api/enexia/links' : '/api/commercial?resource=enexia-links', {
    method: 'POST', credentials: host === 'atlas' ? 'same-origin' : 'omit',
    headers, cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), body: JSON.stringify(input),
  });
  if (!response.ok) throw Error(response.status === 409 ? 'limit' : 'unavailable');
  const result = entityReply(host, input, await response.json());
  signal.throwIfAborted();
  return result.items;
}
