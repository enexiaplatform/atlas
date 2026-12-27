// Server-only declarative grants. No caller-provided URL, predicate or executable.
import { analyticsId, searchId, activity, activityId, inspection, operations, requireValid, workflowId } from './contracts.mjs';
export { workflowId, activityId };

export const workflows = Object.freeze({
  [analyticsId]: Object.freeze({
    operation: 'portfolio', source: 'atlas', destination: 'memoire',
  }),
  [searchId]: Object.freeze({
    operation: 'search', source: 'atlas', destination: 'memoire',
  }),
  [activityId]: Object.freeze({
    operation: 'activity', source: 'atlas', destination: 'memoire',
  }),
  [workflowId]: Object.freeze({
    operation: 'inspect', source: 'atlas', destination: 'memoire',
    reviewWindowDays: 7, maxWatches: 5, evaluate: reviewState,
  }),
});

export function allowedWorkflows(ids = [], enabled, app) {
  requireValid(Array.isArray(ids) && new Set(ids).size === ids.length);
  for (const id of ids) {
    requireValid(typeof id === 'string' && Object.hasOwn(workflows, id));
    const def = workflows[id];
    const op = operations[def.operation];
    requireValid(op.workflow === id && op.from === def.destination && op.to === def.source
      && (app === op.from || app === op.to));
  }
  if (ids.includes(activityId) || ids.includes(analyticsId)) requireValid(ids.includes(workflowId));
  return new Set(enabled === true ? ids : []);
}

// Derive at most one task per subscription. Nothing is appended on retry.
// Recompute from a freshly authorized observation each time the inbox is read.
export function reviewState(data, version) {
  inspection(data, { version });
  if (data.status === 'invalidated') return { state: 'changed', reviewDate: null };
  const { reviewDate } = data;
  if (data.status === 'expired') return { state: 'expired', reviewDate };
  const day = 86400000;
  const today = Math.floor(Date.now() / day);
  const due = reviewDate !== null && Date.parse(reviewDate) / day <= today + workflows[workflowId].reviewWindowDays;
  return { state: due ? 'due' : 'watching', reviewDate };
}

/** Same privacy projection for local sessions and remote readers. */
export function activityItem({ workspaceId, assetId, version }, data) {
  activity(data, { assetId, version });
  const { state, reviewDate } = reviewState(data.signal, version);
  return {
    workspaceId, assetId, version, state, reviewDate, title: data.title, releasedAt: data.releasedAt,
    changedAt: data.signal.event?.occurredAt ?? null, reads: data.reads,
  };
}
