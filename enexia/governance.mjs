// A host supplies its own allowlist. No directory or audit payload crosses
// the evidence boundary. Accept only the declared fields of the projection.
import { exact, requireValid, uuid } from './contracts.mjs';

export const governanceSchema = 'enexia.governance.v1';
export const controls = Object.freeze(['pauseConnections', 'restrictAI']);
const roles = ['owner', 'admin', 'auditor', 'member'];
const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const stamp = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(s)
  && Number.isFinite(Date.parse(s));

export function governanceCommand(q) {
  const keys = ['action','revision','expected'];
  requireValid(positive(q?.revision));
  uuid(q.expected);
  if (q.action === 'guard') {
    exact(q, [...keys,'key','enabled']);
    requireValid(controls.includes(q.key) && typeof q.enabled === 'boolean');
  } else if (q.action === 'attest') {
    exact(q, [...keys,'scope','confirmed']);
    requireValid(q.confirmed === true && typeof q.scope === 'string' && /^[a-f0-9]{64}$/.test(q.scope));
  } else {
    exact(q, keys);
    requireValid(q.action === 'evidence');
  }
  return q;
}

function checkStatus(g, revision) {
  uuid(g.organizationId);
  requireValid(positive(revision) && controls.every(key => typeof g[key] === 'boolean')
    && typeof g.current === 'boolean' && (g.reviewedAt === null
      ? g.reviewedRevision === null && !g.current
      : stamp(g.reviewedAt) && positive(g.reviewedRevision) && g.reviewedRevision <= revision
        && (!g.current || g.reviewedRevision === revision)));
}

const statusFields = ['organizationId', ...controls, 'reviewedAt','reviewedRevision','current'];
export function validateGovernance(g, revision, organizationId) {
  exact(g, [...statusFields,'scope']);
  checkStatus(g, revision);
  requireValid(g.organizationId === organizationId && typeof g.scope === 'string' && /^[a-f0-9]{64}$/.test(g.scope));
  return g;
}

export function validateEvidence(report, allowed, expected, revision) {
  exact(report, ['schema','issuedAt','revision','status','assignments','activeRoles','audit']);
  requireValid(report.schema === governanceSchema && stamp(report.issuedAt) && report.revision === revision);
  exact(report.status, statusFields);
  checkStatus(report.status, revision);
  requireValid(report.status.organizationId === expected);
  const count = n => Number.isSafeInteger(n) && n >= 0;
  exact(report.activeRoles, roles);
  requireValid(roles.every(k => count(report.activeRoles[k])));
  const total = Object.values(report.activeRoles).reduce((a,b) => a+b, 0);
  requireValid(Array.isArray(report.assignments) && report.assignments.length === allowed.length
    && new Set(report.assignments.map(row => row.app)).size === allowed.length);
  for (const row of report.assignments) {
    exact(row, ['app','enabled','active']);
    requireValid(allowed.includes(row.app) && typeof row.enabled === 'boolean' && count(row.active) && row.active <= total);
  }
  exact(report.audit, ['sampleSize','oldestRevision','latestRevision','continuous']);
  const a = report.audit;
  requireValid(count(a.sampleSize) && a.sampleSize <= 50 && typeof a.continuous === 'boolean'
    && (a.sampleSize === 0 ? a.oldestRevision === null && a.latestRevision === null
      : positive(a.oldestRevision) && positive(a.latestRevision)
        && a.oldestRevision <= a.latestRevision && a.latestRevision <= revision));
  return report;
}

export function evidence(snapshot, allowed, expected, revision) {
  const { role, members, apps, audit, governance: g } = snapshot;
  requireValid(roles.slice(0,3).includes(role) && snapshot.revision === revision);
  validateGovernance(g, revision, expected);
  const status = Object.fromEntries(statusFields.map(key => [key, g[key]]));
  const activeRoles = { owner: 0, admin: 0, auditor: 0, member: 0 };
  const validApps = list => Array.isArray(list) && list.every(id => allowed.includes(id)) && new Set(list).size === list.length;
  requireValid(validApps(apps));
  const assignments = allowed.map(app => ({ app, enabled: apps.includes(app), active: 0 }));
  for (const person of members) {
    requireValid(roles.includes(person.role) && typeof person.active === 'boolean' && validApps(person.apps));
    if (!person.active) continue;
    activeRoles[person.role]++;
    for (const row of assignments) if (person.apps.includes(row.app)) row.active++;
  }
  const sampleSize = audit.length;
  const continuous = sampleSize === Math.min(revision - 1, 50)
    && audit.every((entry, index) => entry.revision === revision - index);
  return validateEvidence({
    schema: governanceSchema, issuedAt: new Date().toISOString(), revision, status, activeRoles, assignments,
    audit: { sampleSize, continuous, oldestRevision: audit.at(-1)?.revision ?? null, latestRevision: audit[0]?.revision ?? null },
  }, allowed, expected, revision);
}
