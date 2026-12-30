import { validateGovernance, type Governance } from '../../enexia/governance.mjs';
import type { ActiveApp } from './platform';

export type Role = 'owner' | 'admin' | 'auditor' | 'member';
export type Access = { organization: string; revision: number; role: Role; features: string[] };
export type Member = {
  id: string; name: string; active: boolean; role: Role;
  department: string | null; apps: ActiveApp[]; connected: boolean;
};
type Audit = {
  actor: string; revision: number; changed_at: string; operation: string;
  app: ActiveApp; target: string; previous: unknown; updated: unknown;
};
export type Snapshot = Access & {
  governance: Governance; actor: string; apps: ActiveApp[]; members: Member[];
  departments: { id: string; name: string }[]; audit: Audit[];
};

export async function adminRequest(host: ActiveApp, token: string | undefined,
  body: Record<string, unknown>, signal: AbortSignal) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (host === 'memoire') {
    if (!token) throw Error('Sign in again');
    headers.set('Authorization', 'Bearer ' + token);
  }
  const response = await fetch(host === 'atlas' ? '/api/enexia/admin' : '/api/commercial?resource=enexia-admin', {
    method: 'POST', credentials: host === 'atlas' ? 'same-origin' : 'omit',
    headers, cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
    body: JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (!response.ok) throw Error(response.status === 409 ? 'conflict' : 'denied');
  const data = await response.json();
  if (body.action === 'access' && host === 'memoire' && data.disabled === true) return null;
  if (signal.aborted || !['owner', 'admin', 'auditor', 'member'].includes(data.role)
      || typeof data.organization !== 'string' || !Number.isSafeInteger(data.revision)
      || !Array.isArray(data.features)) throw Error('Invalid policy');
  if (body.action !== 'access' && (data.role === 'member'
      || ![data.audit, data.members, data.departments, data.apps].every(Array.isArray))) throw Error('Invalid roster');
  if (body.action !== 'access') {
    validateGovernance(data.governance, data.revision, typeof body.expected === "string" ? body.expected : data.governance.organizationId);
  }
  return data as Snapshot;
}
