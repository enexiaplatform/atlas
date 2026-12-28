import { notificationId, notificationRequest } from './notifications.mjs';
import { goalRequest, goalsId } from './goals.mjs';
import { analyticsId, exact, portfolio, requireValid, uuid } from './contracts.mjs';
import { entityTypes } from './entities.mjs';

export { analyticsId };
export const measures = ['links', 'watches', 'approvals', 'cancellations'];
const day = 86400000;
const dateAt = (date, offset) => new Date(Date.parse(date) + offset * day).toISOString().slice(0, 10);
const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
const base = ['schema', 'workspaceId', 'revision', 'scope', 'days'];

export function analyticsRequest(value) {
  if (value?.schema === notificationId) return notificationRequest(value);
  if (value?.schema === goalsId) return goalRequest(value);
  const brief = value?.action === 'brief';
  exact(value, [...base, 'action', ...(brief ? ['digest', 'consent'] : [])]);
  uuid(value.workspaceId);
  requireValid(value.schema === analyticsId && ['personal', 'team'].includes(value.scope)
    && count(value.revision) && value.revision > 0 && [7, 30, 90].includes(value.days));
  if (brief) requireValid(value.consent === true && value.scope === 'personal'
    && typeof value.digest === 'string' && /^[a-f0-9]{64}$/.test(value.digest));
  else requireValid(value.action === 'report');
  return value;
}

export function analyticsReport(input, data) {
  analyticsRequest(input);
  exact(data, [...base, 'asOf', 'memoire', 'atlas', 'canBrief']);
  requireValid(base.every(k => input[k] === data[k]) && typeof data.canBrief === 'boolean'
    && (!data.canBrief || input.scope === 'personal'));
  const { asOf, days, memoire: m } = data;
  portfolio(data.atlas, { asOf });
  exact(m, ['asOf', 'since', 'scope', 'days', 'links', 'challenged', 'watches', 'kinds', 'activity']);
  requireValid(m.asOf === asOf && m.scope === input.scope && m.days === days
    && typeof m.since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.since)
    && m.since === dateAt(m.since, 0) && m.since <= asOf);
  exact(m.kinds, entityTypes.memoire);
  requireValid([m.links, m.challenged, m.watches, ...Object.values(m.kinds)].every(count)
    && m.challenged <= m.links && (m.scope === 'team' || m.watches <= 5));
  const linked = Object.values(m.kinds).reduce((a, b) => a + b, 0);
  requireValid(linked <= m.links && Boolean(linked) === Boolean(m.links));
  requireValid(Array.isArray(m.activity) && m.activity.length <= days * 2 + 1);
  let previous = '';
  for (const row of m.activity) {
    requireValid(Array.isArray(row) && row.length === 5 && row.slice(1).every(count));
    const date = row[0];
    requireValid(typeof date === 'string' && date === dateAt(date, 0) && date > previous
      && date <= asOf && date >= m.since && date >= dateAt(asOf, -2 * days));
    previous = date;
  }
  return data;
}

// Compare equal, complete UTC windows. The first capture day and today are
// partial. Missing rows inside coverage are zero, earlier dates are unknown.
export function analyze(report) {
  const { asOf, days, memoire: m, atlas } = report;
  const index = new Map(m.activity.map(row => [row[0], row.slice(1)]));
  const points = Array.from({ length: days * 2 }, (_, i) => {
    const date = dateAt(asOf, i - 2 * days);
    return { date, values: date <= m.since ? null : index.get(date) ?? [0, 0, 0, 0] };
  });
  const today = index.get(asOf) ?? [0, 0, 0, 0];
  const totals = range => range.some(p => p.values === null) ? null
    : measures.map((_, i) => range.reduce((n, p) => n + p.values[i], 0));
  const series = points.slice(days);
  const current = totals(series);
  const prior = points.slice(0, days);
  const previous = totals(prior);
  const decisions = current && current[2] + current[3];
  return {
    series, prior, today, current, previous,
    deltas: measures.map((_, i) => current && previous ? current[i] - previous[i] : null),
    approvalRate: decisions ? Math.round(100 * current[2] / decisions) : null,
    reviewRate: atlas.releases ? Math.round(100 * atlas.due / atlas.releases) : null,
    linked: Object.values(m.kinds).reduce((sum, n) => sum + n, 0),
  };
}

// Compare ordinal days only when both windows are complete.
export function compareActivity({ series, prior, current, previous }, metric) {
  const coverage = [...prior, ...series].filter(p => p.values !== null).length;
  if (!current || !previous) return { coverage, comparison: null };
  const base = previous[metric];
  const change = current[metric] - base;
  const ranked = series.map((point, index) => ({
    index, change: point.values[metric] - prior[index].values[metric],
  })).filter(row => row.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || b.index - a.index);
  return { coverage, comparison: {
    change, rate: base ? 100 * change / base : null, ranked,
  } };
}

// Only the summary visible in the consent preview can reach the model.
export function summary(report) {
  const { current, previous, today, linked } = analyze(report);
  const { releases, due, undated, evidence } = report.atlas;
  const { links, watches, challenged } = report.memoire;
  return { days: report.days, releases, due, undated, evidence, linked, links, watches, challenged,
    measures: [...measures], today, current, previous };
}

export async function reportDigest(report) {
  const canonical = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value;
  const bytes = new TextEncoder().encode(JSON.stringify(report, canonical));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

export function recommendation(value) {
  exact(value, ['metric', 'suggestion']);
  requireValid(['reviews', 'links', 'workflows'].includes(value.metric)
    && typeof value.suggestion === 'string' && value.suggestion.trim() === value.suggestion
    && value.suggestion.length >= 8 && value.suggestion.length <= 300
    && !/[\p{Cc}\p{Cf}\p{Cs}\p{N}<>@[\]{}]|:\/\/|www\./iu.test(value.suggestion));
  return value;
}

export function briefReply(input, data) {
  analyticsRequest(input);
  exact(data, ['schema', 'digest', 'advice']);
  requireValid(input.action === 'brief' && data.schema === analyticsId && data.digest === input.digest);
  return recommendation(data.advice);
}
