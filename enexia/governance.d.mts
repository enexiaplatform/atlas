export type Governance = {
  organizationId: string; scope: string; pauseConnections: boolean; restrictAI: boolean;
  reviewedAt: string | null; reviewedRevision: number | null; current: boolean;
};
export type Evidence = {
  schema: 'enexia.governance.v1'; issuedAt: string; revision: number; status: Omit<Governance,'scope'>;
  assignments: { app: string; enabled: boolean; active: number }[];
  activeRoles: Record<'owner'|'admin'|'auditor'|'member',number>;
  audit: { sampleSize: number; continuous: boolean; oldestRevision: number | null; latestRevision: number | null };
};
export function validateEvidence(data: unknown, allowed: readonly string[], expected: string, revision: number): Evidence;
export function validateGovernance(data: unknown, revision: number, organizationId: string): Governance;
