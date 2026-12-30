import { analyticsId, analyticsReport, analyticsRequest, briefReply, reportDigest,
  type Dashboard, type Selection } from '../../enexia/analytics.mjs';
import type { ActiveApp } from './platform';

export type AnalyticsSession = { host: ActiveApp; token?: string };
async function post({ host, token }: AnalyticsSession, body: unknown, signal: AbortSignal, send: typeof fetch) {
  signal.throwIfAborted();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (host === 'memoire') {
    if (!token) throw Error('Login required');
    headers.set('authorization', 'Bearer ' + token);
    headers.set('x-memoire-data-workspace', 'default');
  } else if (host !== 'atlas') throw Error('Unknown application');
  const url = host === 'atlas' ? '/api/enexia/analytics' : '/api/commercial?resource=enexia-analytics';
  const response = await send(url, {
    method: 'POST', headers, body: JSON.stringify(body), credentials: host === 'atlas' ? 'same-origin' : 'omit',
    cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  });
  if (!response.ok) throw Error('Analytics unavailable');
  const data: unknown = await response.json();
  signal.throwIfAborted();
  return data;
}

export async function loadAnalytics(session: AnalyticsSession, selection: Selection, signal: AbortSignal, send = fetch) {
  const input = analyticsRequest({ ...selection, action: 'report', schema: analyticsId });
  return analyticsReport(input, await post(session, input, signal, send));
}

export async function explainMetrics(session: AnalyticsSession, report: Dashboard, consent: boolean,
  signal: AbortSignal, send = fetch) {
  if (!consent || !report.canBrief) throw Error('Consent required');
  const { workspaceId, days, scope, revision } = report;
  const input = analyticsRequest({ schema: analyticsId, action: 'brief', workspaceId, days, scope,
    revision, consent, digest: await reportDigest(report) });
  analyticsReport(input, report);
  return briefReply(input, await post(session, input, signal, send));
}

import { goalReply, goalRequest, type GoalQuery } from '../../enexia/goals.mjs';
export async function goals(session: AnalyticsSession, query: GoalQuery, signal: AbortSignal) {
  return goalReply(query, await post(session, goalRequest(query), signal, fetch));
}

import { notificationReply, notificationRequest, type NoticeQuery } from '../../enexia/notifications.mjs';
export async function notices(session: AnalyticsSession, query: NoticeQuery, signal: AbortSignal) {
  return notificationReply(await post(session, notificationRequest(query), signal, fetch));
}
