// Strict versioned protocol. Only these operations can be delegated.
// Adding a registered app to an organization never grants a new operation.
export const workflowId = 'atlas.reference.review.v1';
export const activityId = 'atlas.activity.v1';
export const searchId = 'enexia.discovery.v1';
export const analyticsId = 'enexia.analytics.v1';
export const operations = Object.freeze({
  portfolio: Object.freeze({
    type: 'atlas.portfolio.v1', path: '/api/enexia/v1/portfolio',
    from: 'memoire', to: 'atlas', workflow: analyticsId, validate: portfolio,
  }),
  evidence: Object.freeze({
    type: 'atlas.evidence.snapshot.v1', path: '/api/enexia/v1/evidence',
    from: 'memoire', to: 'atlas', validate: evidenceSnapshot, requiresEntities: true,
  }),
  search: Object.freeze({
    type: 'enexia.knowledge.search.v1', path: '/api/enexia/v1/search',
    from: 'memoire', to: 'atlas', workflow: searchId, validate: results,
  }),
  activity: Object.freeze({
    type: 'atlas.activity.list.v1', path: '/api/enexia/v1/activity',
    from: 'memoire', to: 'atlas', workflow: activityId, validate: activity,
  }),
  seen: Object.freeze({
    type: 'atlas.activity.seen.v1', path: '/api/enexia/v1/seen',
    from: 'memoire', to: 'atlas', workflow: activityId, validate: activity,
  }),
  inspect: Object.freeze({
    type: 'atlas.reference.inspect.v1', path: '/api/enexia/v1/inspect',
    from: 'memoire', to: 'atlas', workflow: workflowId, validate: inspection,
  }),
  resolve: Object.freeze({
    type: 'atlas.reference.resolve.v1', path: '/api/enexia/v1/resolve',
    from: 'memoire', to: 'atlas', validate: metadata,
  }),
  events: Object.freeze({
    type: 'atlas.reference.events.v1', path: '/api/enexia/v1/events',
    from: 'memoire', to: 'atlas', validate: invalidations,
  }),
});
export const invalidationType = 'atlas.reference.invalidated.v1';

export function requireValid(value) {
  if (!value) throw new Error('Enexia exchange unavailable');
}

export function exact(value, fields) {
  requireValid(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key)));
}

export function uuid(value) {
  requireValid(typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value));
  return value;
}

function revision(version) {
  requireValid(Number.isInteger(version) && version > 0 && version <= 2147483647);
}

function sequence(seq) {
  requireValid(typeof seq === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(seq)
    && BigInt(seq) <= 9223372036854775807n);
  return BigInt(seq);
}

export function operation(name) {
  requireValid(typeof name === 'string' && Object.hasOwn(operations, name));
  return operations[name];
}

export function validateInput(name, payload) {
  operation(name);
  if (name === 'portfolio') {
    exact(payload, ['asOf']);
    requireValid(payload.asOf === new Date().toISOString().slice(0, 10));
    return;
  }
  if (name === 'evidence') {
    exact(payload, ['assetId', 'version', 'related']);
    const { assetId, version, related } = payload;
    validateInput('resolve', { assetId, version });
    requireValid(Array.isArray(related) && related.length <= 3);
    const seen = new Set();
    for (const pin of related) {
      validateInput('resolve', pin);
      const key = pin.assetId + '/' + pin.version;
      requireValid(pin.assetId !== assetId && !seen.has(key));
      seen.add(key);
    }
    return;
  }
  if (name === 'search') {
    exact(payload, ['query']);
    const { query } = payload;
    requireValid(typeof query === 'string' && query === query.trim() && query.length <= 96
      && !/[\p{Cc}\p{Cf}]/u.test(query) && (query.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2);
    return;
  }
  exact(payload, name === 'events' ? ['assetId', 'version', 'after']
    : name === 'seen' ? ['assetId', 'version', 'kind'] : ['assetId', 'version']);
  if (name === 'seen') requireValid(['due', 'expired', 'changed'].includes(payload.kind));
  uuid(payload.assetId);
  revision(payload.version);
  if (name === 'events') sequence(payload.after);
}

export function validateRequest(name, request, now) {
  const spec = operation(name);
  exact(request, ['type', 'requestId', 'source', 'target', 'organizationId', 'workspaceId',
    'consumerId', 'userId', 'issuer', 'providerId', 'issuedAt', 'expiresAt', 'payload']);
  requireValid(request.type === spec.type && request.source === spec.from && request.target === spec.to);
  for (const key of ['requestId', 'organizationId', 'workspaceId', 'consumerId', 'userId', 'providerId'])
    uuid(request[key]);
  requireValid(Number.isSafeInteger(request.issuedAt) && Number.isSafeInteger(request.expiresAt)
    && request.issuedAt <= now + 3 && request.expiresAt > now
    && request.expiresAt > request.issuedAt && request.expiresAt - request.issuedAt <= 30);
  validateInput(name, request.payload);
}

export function portfolio(data, request) {
  validateInput('portfolio', request);
  exact(data, ['asOf', 'releases', 'due', 'undated', 'evidence']);
  requireValid(data.asOf === request.asOf && [data.releases, data.due, data.undated, data.evidence]
    .every(n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647));
  requireValid(data.due + data.undated <= data.releases && data.evidence >= data.releases
    && (data.releases > 0 || data.evidence === 0));
  return data;
}

export function results(data) {
  exact(data, ['items']);
  requireValid(Array.isArray(data.items) && data.items.length <= 10);
  const keys = new Set();
  const counts = new Map();
  for (const item of data.items) {
    exact(item, ['source', 'id', 'title', 'category', 'domain', 'version']);
    const { source, id, title, category, domain, version } = item;
    const key = source + ':' + uuid(id);
    requireValid(!keys.has(key) && (counts.get(source) ?? 0) < 5);
    keys.add(key);
    counts.set(source, (counts.get(source) ?? 0) + 1);
    if (source === 'atlas') revision(version);
    else requireValid(source === 'memoire' && version === null && domain === null);
    for (const label of source === 'atlas' ? [title, category, domain] : [title, category])
      requireValid(typeof label === 'string' && label.trim() && label.length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(label));
  }
}

function timestamp(value) {
  requireValid(typeof value === 'string' && value.length === 24 && new Date(value).toISOString() === value);
}

export function activity(data, pin) {
  exact(data, ['signal', 'releasedAt', 'reads', 'title']);
  requireValid(data.title === null || (data.signal.status === 'current'
    && typeof data.title === 'string' && data.title.length <= 240 && data.title.trim().length > 0));
  inspection(data.signal, pin);
  timestamp(data.releasedAt);
  requireValid(Array.isArray(data.reads) && data.reads.length <= 3);
  const kinds = new Set();
  for (const receipt of data.reads) {
    exact(receipt, ['kind', 'at', 'source']);
    requireValid(['atlas', 'memoire'].includes(receipt.source) && !kinds.has(receipt.kind));
    validateInput('seen', { assetId: pin.assetId, version: pin.version, kind: receipt.kind });
    timestamp(receipt.at);
    kinds.add(receipt.kind);
  }
  if (pin.kind) requireValid(kinds.has(pin.kind));
}

// A successful snapshot may omit an unavailable secondary. Only an
// authenticated response can make that decision, never a transport error.
export function evidenceSnapshot(data, request) {
  validateInput('evidence', request);
  exact(data, ['current', 'related']);
  metadata(data.current);
  requireValid(Array.isArray(data.related) && data.related.length <= request.related.length);
  const pending = new Set(request.related.map(p => p.assetId + '/' + p.version));
  for (const row of data.related) {
    exact(row, ['assetId', 'version', 'metadata']);
    validateInput('resolve', { assetId: row.assetId, version: row.version });
    requireValid(pending.delete(row.assetId + '/' + row.version));
    metadata(row.metadata);
  }
  return data;
}

function metadata(data) {
  exact(data, ['title', 'domain', 'assetType', 'evidenceCount', 'reviewDate']);
  for (const label of [data.title, data.domain, data.assetType]) {
    requireValid(typeof label === 'string' && label.trim().length && label.length <= 240);
  }
  requireValid(Number.isSafeInteger(data.evidenceCount) && data.evidenceCount > 0 && data.evidenceCount <= 2147483647);
  if (data.reviewDate !== null) {
    const d = data.reviewDate;
    requireValid(typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
      && new Date(d).toISOString().slice(0, 10) === d && d >= new Date().toISOString().slice(0, 10));
  }
}

// An inspection may report the first public event or a date, never both.
// A date is inclusive through midnight UTC regardless of the viewer's timezone.
export function inspection(data, pin) {
  revision(pin.version);
  if (data?.status === 'invalidated') {
    exact(data, ['status', 'event']);
    invalidations({ events: [data.event], next: data.event?.seq }, { ...pin, after: '0' });
    return;
  }
  exact(data, ['status', 'reviewDate']);
  const { status, reviewDate } = data;
  requireValid(status === 'current' || status === 'expired');
  if (reviewDate === null) return requireValid(status === 'current');
  requireValid(typeof reviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(reviewDate)
    && new Date(reviewDate).toISOString().slice(0, 10) === reviewDate);
  const expired = Date.now() >= Date.parse(reviewDate + 'T23:59:59.999Z') + 1;
  requireValid(expired === (status === 'expired'));
}

function invalidations(data, pin) {
  exact(data, ['events', 'next']);
  requireValid(Array.isArray(data.events) && data.events.length <= 1);
  let cursor = pin.after;
  for (const event of data.events) {
    exact(event, ['id', 'seq', 'version', 'occurredAt']);
    uuid(event.id);
    revision(event.version);
    requireValid(event.version > pin.version && sequence(event.seq) > sequence(cursor));
    requireValid(typeof event.occurredAt === 'string' && event.occurredAt.length === 24
      && new Date(event.occurredAt).toISOString() === event.occurredAt);
    cursor = event.seq;
  }
  requireValid(data.next === cursor);
}

// Only the first invalidation of a pin is public. Never enumerate private edit history.
export function reply(name, request, data) {
  const spec = operation(name);
  spec.validate(data, request.payload);
  return {
    type: spec.type, requestId: request.requestId, source: spec.to, target: spec.from,
    organizationId: request.organizationId, workspaceId: request.workspaceId,
    ...(name === 'search' || name === 'portfolio' ? {} : { assetId: request.payload.assetId, version: request.payload.version }),
    ...(name === 'events' ? { eventType: invalidationType } : {}), data,
  };
}
