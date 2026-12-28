import { exact, requireValid, uuid } from './contracts.mjs';
export const notificationId = 'enexia.notifications.v1';
export const rules = Object.freeze(['reviews', 'conflicts', 'checkin']);
const positive = n => Number.isInteger(n) && n >= 1 && n <= 99;
const version = n => Number.isSafeInteger(n) && n >= 0;
const day = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);
export function notificationRequest(q) {
  const write = q?.action === 'configure';
  exact(q, ['schema','workspaceId','revision','scope','action', ...(write ? ['rule','version','operation','value'] : [])]);
  uuid(q.workspaceId);
  requireValid(q.schema === notificationId && version(q.revision) && q.revision > 0
    && ['personal','team'].includes(q.scope) && (write || q.action === 'notifications'));
  if (write) {
    requireValid(rules.includes(q.rule) && version(q.version));
    requireValid(q.operation === 'threshold' ? positive(q.value)
      : q.operation === 'read' ? version(q.value) : ['mute','resume','snooze'].includes(q.operation) && q.value === 0);
  }
  return q;
}
export function notifications(rows, asOf, counts) {
  requireValid(Array.isArray(rows) && rows.length <= rules.length && day(asOf));
  const settings = new Map();
  for (const row of rows) {
    exact(row, ['rule','version','threshold','mode','until','seen']);
    requireValid(rules.includes(row.rule) && !settings.has(row.rule) && version(row.version) && positive(row.threshold)
      && ['on','mute','snooze','read'].includes(row.mode) && day(row.until) && version(row.seen));
    settings.set(row.rule, row);
  }
  return { asOf, items: rules.map(rule => {
    const row = settings.get(rule);
    const threshold = row?.threshold ?? (rule === 'checkin' ? 7 : 1);
    const value = counts[rule];
    requireValid(version(value));
    const mode = row && (row.mode === 'mute' || row.until > asOf) ? row.mode : 'on';
    const state = mode === 'mute' || mode === 'snooze' ? mode : value < threshold ? 'clear'
      : mode === 'read' && row.seen === value ? 'read' : 'new';
    return { rule, version: row?.version ?? 0, threshold, value, state };
  }) };
}
export function notificationReply(result) {
  exact(result, ['asOf','items']);
  requireValid(day(result.asOf) && Array.isArray(result.items) && result.items.length === rules.length);
  result.items.forEach((item, i) => {
    exact(item,['rule','version','threshold','value','state']);
    requireValid(item.rule === rules[i] && version(item.version) && positive(item.threshold)
      && version(item.value) && ['clear','new','read','mute','snooze'].includes(item.state));
  });
  return result;
}
