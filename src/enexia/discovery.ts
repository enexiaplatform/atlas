import type { ActiveApp } from './platform';

export type Space = { id: string; name: string };
export type Hit = {
  source: ActiveApp; id: string; title: string; category: string;
  domain: string | null; version: number | null;
};
export const sources: ActiveApp[] = ['atlas', 'memoire'];
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(value);
}
export function spaces(value: unknown): Space[] {
  if (!Array.isArray(value) || value.length > 100 || new Set(value.map(w => w.id)).size !== value.length
      || value.some(w => !uuid.test(w.id) || !label(w.name))) throw Error('Invalid scopes');
  return value;
}
export function validTerm(query: string) {
  return label(query) && query.length <= 96 && (query.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2;
}

function parseHits(items: unknown, query: string): Hit[] {
  if (!Array.isArray(items) || items.length > sources.length * 5) throw Error('Invalid results');
  const seen = new Set<string>();
  for (const hit of items as Hit[]) {
    const key = hit.source + ':' + hit.id;
    if (Object.keys(hit).sort().join(',') !== 'category,domain,id,source,title,version'
        || !sources.includes(hit.source) || !uuid.test(hit.id) || !label(hit.title) || !label(hit.category)
        || (hit.source === 'atlas' ? !label(hit.domain) || !Number.isInteger(hit.version)
            || !hit.version || hit.version < 1 || hit.version > 2147483647 : hit.domain !== null || hit.version !== null)
        || seen.has(key) || items.filter(x => x.source === hit.source).length > 5) throw Error('Invalid hit');
    seen.add(key);
  }
  const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
  const q = fold(query);
  const rank = (t: string) => t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : 3;
  return items.sort((a, b) => rank(fold(a.title)) - rank(fold(b.title)) || a.title.localeCompare(b.title));
}

// Every new query, close, permission loss or workspace change invalidates even a
// response that was already queued when abort() was called.
export function searchClient(host: ActiveApp, token?: string, send = fetch) {
  let pending: AbortController | undefined;
  function clear() {
    pending?.abort();
    pending = undefined;
  }
  async function run(workspaceId: string, query: string, publish: (items: Hit[] | null) => void) {
    clear();
    const request = new AbortController();
    pending = request;
    try {
      if (!uuid.test(workspaceId) || !validTerm(query) || (host === 'memoire' && !token)) throw Error();
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (host === 'memoire') {
        headers.set('Authorization', 'Bearer ' + token);
        headers.set('x-memoire-data-workspace', 'default');
      }
      const response = await send(host === 'atlas' ? '/api/enexia/discover' : '/api/commercial?resource=enexia-search', {
        method: 'POST', headers, cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
        credentials: host === 'atlas' ? 'same-origin' : 'omit', body: JSON.stringify({ workspaceId, query }),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
      });
      if (!response.ok) throw Error();
      const hits = parseHits((await response.json()).items, query);
      if (pending === request) publish(hits);
    } catch {
      if (pending === request) publish(null);
    } finally {
      if (pending === request) pending = undefined;
    }
  }
  return { run, clear };
}
