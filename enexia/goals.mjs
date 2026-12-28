import { exact, requireValid, uuid } from './contracts.mjs';

export const goalsId = 'enexia.goals.v1';
const label = s => typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= 60 && !/[\p{Cc}\p{Cf}]/u.test(s);
function plan(value) {
  exact(value, ['title', 'results']);
  const { title, results } = value;
  requireValid(label(title) && Array.isArray(results) && results.length >= 1 && results.length <= 4);
  for (const row of results) {
    exact(row, ['name', 'start', 'target', 'actual']);
    requireValid(label(row.name) && row.start !== row.target &&
      [row.start, row.target, row.actual].every(n => Number.isFinite(n) && Math.abs(n) <= 1e9 && Number(n.toFixed(2)) === n));
  }
  requireValid(new Set(results.map(r => r.name.toLowerCase())).size === results.length);
}
export function goalRequest(q) {
  const save = q?.action === 'checkin';
  exact(q, ['schema','workspaceId','revision','scope','cycle','action', ...(save ? ['version','plan'] : [])]);
  uuid(q.workspaceId);
  requireValid(q.schema === goalsId && (save || q.action === 'goals') && ['personal','team'].includes(q.scope)
    && Number.isSafeInteger(q.revision) && q.revision > 0 && typeof q.cycle === 'string' && /^20\d\d-Q[1-4]$/.test(q.cycle));
  if (save) {
    requireValid(Number.isSafeInteger(q.version) && q.version >= 0);
    plan(q.plan);
  }
  return q;
}
export function goalReply(q, rows) {
  requireValid(Array.isArray(rows) && rows.length <= 5);
  rows.forEach((row, i) => {
    exact(row, ['version','plan','day']);
    requireValid(Number.isSafeInteger(row.version) && row.version > 0 && row.version === rows[0].version - i
      && typeof row.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(row.day));
    plan(row.plan);
  });
  if (q.action === 'checkin') requireValid(rows[0]?.version === q.version + 1);
  return rows;
}
export function progress({ results }) {
  const scores = results.map(r => Math.max(0, Math.min(1, (r.actual - r.start) / (r.target - r.start))));
  const pct = n => n === 1 ? 100 : Math.min(99, Math.round(n * 100));
  return { scores: scores.map(pct), total: pct(scores.reduce((a,b) => a+b, 0) / scores.length) };
}
