import { exact, requireValid, uuid, validateInput } from './contracts.mjs';

// Host adapters select the actual user, tenant and workspace grants. An app
// appearing in the registry does not enable any operation on its own.
export const schema = 'enexia.entities.v1';
export const entityTypes = Object.freeze({
  memoire: Object.freeze(['account', 'contact', 'stakeholder', 'opportunity', 'knowledge']),
  atlas: Object.freeze(['document']),
});
export const relations = Object.freeze(['related', 'supports', 'contradicts']);

export function entityCommand(host, input) {
  requireValid(host === 'atlas' || host === 'memoire');
  const fields = ['schema', 'workspaceId', 'document', 'action'];
  const action = input?.action;
  if (action === 'find' || action === 'attach') requireValid(host === 'memoire');
  if (action === 'find') {
    fields.push('kind', 'query');
    requireValid(entityTypes.memoire.includes(input.kind));
    validateInput('search', { query: input.query });
  } else if (action === 'attach') {
    fields.push('record', 'relation');
    exact(input.record, ['app', 'kind', 'ref']);
    requireValid(input.record.app === 'memoire' && entityTypes.memoire.includes(input.record.kind)
      && typeof input.record.ref === 'string' && /^[0-9a-f]{64}$/.test(input.record.ref)
      && relations.includes(input.relation));
  } else if (action === 'remove') {
    fields.push('linkId');
    uuid(input.linkId);
  } else requireValid(action === 'list');
  exact(input, fields);
  requireValid(input.schema === schema);
  uuid(input.workspaceId);
  exact(input.document, ['app', 'kind', 'id', 'version']);
  const { app, kind, id, version } = input.document;
  requireValid(app === 'atlas' && entityTypes.atlas.includes(kind));
  validateInput('resolve', { assetId: id, version });
  return input;
}

export function entityReply(host, input, result) {
  entityCommand(host, input);
  exact(result, ['schema', 'items']);
  const finding = input.action === 'find';
  requireValid(result.schema === schema && Array.isArray(result.items) && result.items.length <= (finding ? 8 : 20));
  const distinct = new Set();
  for (const item of result.items) {
    exact(item, finding ? ['app', 'kind', 'ref', 'label'] : ['app', 'kind', 'id', 'label', 'relation']);
    requireValid(item.app === 'memoire' && entityTypes.memoire.includes(item.kind));
    if (finding) {
      requireValid(item.kind === input.kind && typeof item.ref === 'string' && /^[0-9a-f]{64}$/.test(item.ref));
    } else {
      uuid(item.id);
      requireValid(relations.includes(item.relation));
    }
    const key = finding ? item.ref : item.id;
    requireValid(!distinct.has(key));
    distinct.add(key);
    const name = item.label;
    requireValid((!finding && name === null) || (typeof name === 'string' && name.trim()
      && Array.from(name).length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(name)));
  }
  return result;
}
