// Strict versioned protocol. Only these operations can be delegated.
// Adding a registered app to an organization never grants a new operation.
export const operations = Object.freeze({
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
  exact(payload, name === 'events' ? ['assetId', 'version', 'after'] : ['assetId', 'version']);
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
    assetId: request.payload.assetId, version: request.payload.version,
    ...(name === 'events' ? { eventType: invalidationType } : {}), data,
  };
}
