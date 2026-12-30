import { exact, requireValid } from './contracts.mjs';
import { insightReply, insightRequest, insightSchema } from './insights.mjs';

export const copilotSchema = 'enexia.copilot.v1';
export const topics = ['brief', 'risks', 'deadlines'];

export function reviewFor({ document, workspaceId }) {
  return insightRequest({ schema: insightSchema, workspaceId, document });
}

export function copilotRequest(input) {
  exact(input, ['schema', 'workspaceId', 'document', 'digest', 'topic', 'mode', 'question', 'consent']);
  reviewFor(input);
  const { schema, digest, topic, mode, question, consent } = input;
  requireValid(schema === copilotSchema && topics.includes(topic)
    && typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest));
  requireValid(mode === 'local' ? consent === false && question === ''
    : mode === 'groq' && consent === true && typeof question === 'string' && question.trim() === question
      && question.length >= 3 && question.length <= 240 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(question));
  return input;
}

// Bind the preview to the exact viewer-visible snapshot, independent of JSON
// key order. A fingerprint never substitutes for a live authorization check.
export async function fingerprint(report) {
  insightReply(reviewFor(report), report);
  const { workspaceId, document, asOf, sources, records } = report;
  const stable = [workspaceId, document.id, document.version, asOf,
    sources.map(s => [s.title, s.version, s.reviewDate, s.evidenceCount]),
    records.map(r => [r.kind, r.label, r.signal, r.evidence.map(e => [e.source, e.relation])])];
  const bytes = new TextEncoder().encode(JSON.stringify(stable));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}

export function candidates(report, topic) {
  requireValid(topics.includes(topic));
  const rows = report.records.flatMap((row, record) => {
    const dates = row.evidence.map(e => report.sources[e.source].reviewDate).filter(Boolean).sort();
    if ((topic === 'risks' && ['supported', 'due'].includes(row.signal))
        || (topic === 'deadlines' && !dates.length)) return [];
    return [{ record, firstDate: dates[0] ?? null }];
  });
  if (topic === 'deadlines') rows.sort((a, b) => a.firstDate.localeCompare(b.firstDate));
  return rows.map(item => item.record);
}

// An answer can only point to eligible rows. The UI derives every citation
// and action from those rows, never from text supplied by a provider.
export async function copilotReply(input, report, data) {
  copilotRequest(input);
  insightReply(reviewFor(input), report);
  exact(data, ['schema', 'mode', 'topic', 'digest', 'items']);
  const { schema, mode, topic, digest, items } = data;
  requireValid(schema === copilotSchema && mode === input.mode && topic === input.topic
    && digest === input.digest && digest === await fingerprint(report));
  const allowed = candidates(report, topic);
  requireValid(Array.isArray(items) && items.length <= 5 && Boolean(items.length) === Boolean(allowed.length));
  const seen = new Set();
  for (const item of items) {
    exact(item, ['record', 'comment']);
    const { record, comment } = item;
    requireValid(allowed.includes(record) && !seen.has(record));
    seen.add(record);
    requireValid(mode === 'local' ? comment === null
      : typeof comment === 'string' && comment.trim() === comment && comment.length >= 3 && comment.length <= 320
        && !/[\p{Cc}\p{Cf}\p{Cs}<>@[\]{}]|:\/\/|www\./iu.test(comment));
  }
  if (mode === 'local') requireValid(JSON.stringify([...seen]) === JSON.stringify(allowed.slice(0, 5)));
  return data;
}
