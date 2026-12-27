import { evidenceSnapshot, exact, operation, requireValid, uuid, validateInput } from './contracts.mjs';
import { entityTypes, relations } from './entities.mjs';
import { workflowId, workflows } from './workflows.mjs';

export const insightSchema = 'enexia.insights.v1';
const day = 86400000;
const priority = ['mixed', 'challenged', 'changed', 'due', 'context', 'supported'];

export function insightRequest(input) {
  exact(input, ['schema', 'workspaceId', 'document']);
  requireValid(input.schema === insightSchema);
  uuid(input.workspaceId);
  exact(input.document, ['app', 'kind', 'id', 'version']);
  const { app, kind, id, version } = input.document;
  requireValid(app === 'atlas' && kind === 'document');
  validateInput('resolve', { assetId: id, version });
  return input;
}

function checkRecord(row) {
  const { label, kind } = row;
  requireValid(entityTypes.memoire.includes(kind));
  requireValid(label === null || (typeof label === 'string' && label.trim()
    && Array.from(label).length <= 160 && !/[\p{Cc}\p{Cf}]/u.test(label)));
}

function bounded(rows, min, max) {
  requireValid(Array.isArray(rows) && rows.length >= min && rows.length <= max);
}

const key = (id, version) => id + '/' + version;

// Validate the private issuer result before allowing even a single secondary
// lookup. Every group has an edge on the requested document revision.
export function insightGraph(input, rows) {
  const { document } = insightRequest(input);
  const pins = new Set();
  let total = 0;
  bounded(rows, 0, 20);
  for (const row of rows) {
    exact(row, ['kind', 'label', 'observations']);
    checkRecord(row);
    bounded(row.observations, 1, 12);
    let anchors = 0;
    const seen = new Set();
    for (const item of row.observations) {
      exact(item, ['assetId', 'version', 'relation']);
      const { assetId, version, relation } = item;
      validateInput('resolve', { assetId, version });
      const ref = key(assetId, version);
      requireValid(relations.includes(relation) && !seen.has(ref + relation));
      seen.add(ref + relation);
      if (assetId === document.id) {
        requireValid(version === document.version);
        anchors++;
      } else {
        requireValid(row.label !== null);
        pins.add(ref);
      }
    }
    total += anchors;
    requireValid(anchors > 0 && total <= 20 && pins.size <= 3);
  }
  return rows;
}

// Only explicit, current relationships express a position. Evidence counts
// describe a release, never the reliability or truth of a linked record.
function classify(record, sources, today) {
  if (record.label === null) return 'changed';
  const kinds = new Set(record.evidence.map(item => item.relation));
  if (kinds.has('contradicts')) return kinds.has('supports') ? 'mixed' : 'challenged';
  if (!kinds.has('supports')) return 'context';
  const deadline = Date.parse(today) + workflows[workflowId].reviewWindowDays * day;
  return record.evidence.some(item => item.relation === 'supports'
    && sources[item.source].reviewDate !== null && Date.parse(sources[item.source].reviewDate) <= deadline) ? 'due' : 'supported';
}

function projection(pin, data) {
  operation('resolve').validate(data);
  return { version: pin.version, title: data.title, reviewDate: data.reviewDate, evidenceCount: data.evidenceCount };
}

// Host readers must all be bound to a single principal and workspace.
// Resolve the anchor before reading any links. Recheck both grants and the
// link snapshot before releasing results. Never recover from cached data.
export async function reviewLinks(input, { read, resolve, evidence, onPins }) {
  const { document, workspaceId } = insightRequest(input);
  const anchor = { workspaceId, assetId: document.id, version: document.version };
  const first = projection(anchor, await resolve(anchor));
  const graph = insightGraph(input, await read(input));
  const snapshot = JSON.stringify(graph);
  const candidates = new Map();
  for (const row of graph) for (const { assetId, version } of row.observations) {
    if (assetId !== document.id) candidates.set(key(assetId, version), { workspaceId, assetId, version });
  }
  const payload = { assetId: anchor.assetId, version: anchor.version,
    related: [...candidates.values()].map(({ assetId, version }) => ({ assetId, version })) };
  const batch = evidenceSnapshot(await evidence({ workspaceId, ...payload }), payload);
  const current = projection(anchor, batch.current);
  requireValid(JSON.stringify(first) === JSON.stringify(current));
  requireValid(JSON.stringify(insightGraph(input, await read(input))) === snapshot);
  const sources = [current];
  const index = new Map([[key(document.id, document.version), 0]]);
  for (const item of batch.related) {
    index.set(key(item.assetId, item.version), sources.length);
    sources.push(projection(item, item.metadata));
  }
  const asOf = new Date().toISOString().slice(0, 10);
  const records = graph.map(({ label, kind, observations }) => {
    const evidence = observations.flatMap(({ assetId, version, relation }) => {
      const source = index.get(key(assetId, version));
      return source === undefined ? [] : [{ source, relation }];
    }).sort((a, b) => a.source - b.source);
    return { kind, label, evidence, signal: classify({ label, evidence }, sources, asOf) };
  }).sort((a, b) => priority.indexOf(a.signal) - priority.indexOf(b.signal));
  const report = insightReply(input, { ...input, asOf, sources, records });
  // Keep secondary identifiers on the server, in the exact order of the validated projection.
  onPins?.([anchor, ...batch.related].map(({ assetId, version }) => ({ assetId, version })));
  return report;
}

// Recompute each explanation at both boundaries. Arbitrary prose, executable
// actions, native record identifiers and external URLs have no wire fields.
export function insightReply(input, data) {
  insightRequest(input);
  exact(data, ['schema', 'document', 'workspaceId', 'asOf', 'sources', 'records']);
  const { schema, document, workspaceId, asOf, sources, records } = data;
  insightRequest({ schema, document, workspaceId });
  requireValid(workspaceId === input.workspaceId && document.id === input.document.id
    && document.version === input.document.version && asOf === new Date().toISOString().slice(0, 10));
  bounded(sources, 1, 4);
  bounded(records, 0, 20);
  requireValid(sources[0].version === document.version);
  for (const source of sources) {
    exact(source, ['version', 'title', 'reviewDate', 'evidenceCount']);
    const { title, reviewDate, evidenceCount, version } = source;
    requireValid(Number.isInteger(version) && version > 0 && version <= 2147483647);
    requireValid(typeof title === 'string' && title.trim() && title.length <= 240 && !/[\p{Cc}\p{Cf}]/u.test(title));
    requireValid(Number.isSafeInteger(evidenceCount) && evidenceCount > 0 && evidenceCount <= 2147483647);
    if (reviewDate !== null) requireValid(typeof reviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(reviewDate)
      && new Date(reviewDate).toISOString().slice(0, 10) === reviewDate && reviewDate >= asOf);
  }
  const used = new Set([0]);
  const counts = sources.map(() => 0);
  for (const row of records) {
    exact(row, ['kind', 'label', 'evidence', 'signal']);
    checkRecord(row);
    bounded(row.evidence, 1, 12);
    const seen = new Set();
    requireValid(row.evidence[0].source === 0);
    for (const item of row.evidence) {
      exact(item, ['source', 'relation']);
      const { source, relation } = item;
      requireValid(Number.isInteger(source) && source >= 0 && source < sources.length
        && (source === 0 || row.label !== null) && relations.includes(relation)
        && !seen.has(source + relation) && ++counts[source] <= 20);
      used.add(source);
      seen.add(source + relation);
    }
    requireValid(row.signal === classify(row, sources, asOf));
  }
  requireValid(used.size === sources.length);
  return data;
}
