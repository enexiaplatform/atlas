import { insightRequest, insightReply, insightSchema } from '../../enexia/insights.mjs';
import type { LinkScope } from './entities';

export async function loadInsights(scope: LinkScope, signal: AbortSignal, send = fetch) {
  const { host, workspaceId, assetId, version, token } = scope;
  const request = insightRequest({ schema: insightSchema, workspaceId,
    document: { app: 'atlas', kind: 'document', id: assetId, version } });
  signal.throwIfAborted();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (host === 'memoire') {
    if (!token) throw Error('Login required');
    headers.set('authorization', 'Bearer ' + token);
    headers.set('x-memoire-data-workspace', 'default');
  } else if (host !== 'atlas') throw Error('Unknown host');
  const response = await send(host === 'atlas' ? '/api/enexia/insights' : '/api/commercial?resource=enexia-insights', {
    method: 'POST', credentials: host === 'atlas' ? 'same-origin' : 'omit',
    headers, cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), body: JSON.stringify(request),
  });
  if (!response.ok) throw Error('Review unavailable');
  const data = insightReply(request, await response.json());
  signal.throwIfAborted();
  return data;
}
