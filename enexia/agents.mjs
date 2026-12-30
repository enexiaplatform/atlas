import { exact, requireValid, uuid } from './contracts.mjs';
import { candidates, fingerprint, reviewFor, topics } from './copilot.mjs';
import { insightReply } from './insights.mjs';

export const reviewAgent = 'enexia.agent.review.v1';

// Only positions within an authorized brief cross the browser boundary.
// A model cannot supply commands, pins, approval, text or destinations.
function selection({ topic, records }) {
  requireValid(topics.includes(topic) && Array.isArray(records) && records.length >= 1 && records.length <= 5
    && new Set(records).size === records.length && records.every(i => Number.isInteger(i) && i >= 0 && i < 20));
}

export function agentRequest(input) {
  const fields = ['schema', 'workspaceId', 'document', 'digest', 'action'];
  const action = input?.action;
  requireValid(input?.schema === reviewAgent && ['propose', 'approve', 'cancel', 'status'].includes(action));
  reviewFor(input);
  requireValid(typeof input.digest === 'string' && /^[a-f0-9]{64}$/.test(input.digest));
  if (action === 'approve' || action === 'propose') {
    selection(input);
    fields.push('topic', 'records');
  }
  if (action === 'approve' || action === 'cancel') {
    uuid(input.id);
    fields.push('id');
  }
  if (action === 'approve') {
    requireValid(input.approved === true);
    fields.push('approved');
  }
  exact(input, fields);
  return input;
}

// Preserve the priority of the brief. For conflicts, include both sides.
// Deadline requests track only dated releases, earliest first.
export function planSources(report, request) {
  selection(request);
  const { topic, records } = request;
  const eligible = candidates(report, topic);
  const sources = new Set();
  for (const index of records) {
    requireValid(eligible.includes(index));
    const row = report.records[index];
    if (row.signal === 'changed') continue;
    for (const { source } of row.evidence) {
      if (topic !== 'deadlines' || report.sources[source].reviewDate !== null) sources.add(source);
    }
  }
  const ordered = [...sources];
  if (topic === 'deadlines') ordered.sort((a, b) =>
    report.sources[a].reviewDate.localeCompare(report.sources[b].reviewDate));
  return ordered;
}

export async function agentReply(input, report, result) {
  agentRequest(input);
  insightReply(reviewFor(input), report);
  exact(result, ['schema', 'digest', 'run']);
  requireValid(result.schema === reviewAgent && result.digest === input.digest
    && result.digest === await fingerprint(report));
  const { run } = result;
  if (run === null) {
    requireValid(input.action === 'status');
    return result;
  }
  exact(run, ['id', 'state', 'topic', 'records', 'steps', 'expiresAt', 'origin', 'resolvedBy']);
  uuid(run.id);
  const hosts = ['memoire', 'atlas'];
  const states = ['pending', 'cancelled', 'completed', 'expired', 'blocked', 'unchanged'];
  requireValid(hosts.includes(run.origin) && states.includes(run.state)
    && Number.isSafeInteger(run.expiresAt) && run.expiresAt > 0
    && (['completed', 'cancelled'].includes(run.state) ? hosts.includes(run.resolvedBy) : run.resolvedBy === null));
  if (input.id) requireValid(input.id === run.id);
  if (input.records) requireValid(input.topic === run.topic && JSON.stringify(input.records) === JSON.stringify(run.records));
  if (input.action === 'propose') requireValid(['pending', 'blocked', 'unchanged'].includes(run.state));
  if (input.action === 'approve') requireValid(run.state === 'completed');
  if (input.action === 'cancel') requireValid(run.state === 'cancelled');
  const expected = planSources(report, run);
  requireValid(expected.length && Array.isArray(run.steps) && expected.length === run.steps.length);
  for (const [index, step] of run.steps.entries()) {
    exact(step, ['source', 'existing']);
    requireValid(step.source === expected[index] && typeof step.existing === 'boolean');
  }
  requireValid((run.state === 'unchanged') === run.steps.every(step => step.existing));
  return result;
}
