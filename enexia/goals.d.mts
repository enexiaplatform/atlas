export const goalsId: 'enexia.goals.v1';
export type Plan = { title: string; results: { name: string; start: number; target: number; actual: number }[] };
export type Entry = { version: number; day: string; plan: Plan };
export type GoalQuery = { schema: typeof goalsId; workspaceId: string; revision: number; scope: 'personal'|'team'; cycle: string }
  & ({ action: 'goals' } | { action: 'checkin'; version: number; plan: Plan });
export function goalRequest(q: unknown): GoalQuery;
export function goalReply(q: GoalQuery, rows: unknown): Entry[];
export function progress(plan: Plan): { scores: number[]; total: number };
