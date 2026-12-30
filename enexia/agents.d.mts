import type { Report, ReviewRequest } from './insights.mjs';
import type { Topic } from './copilot.mjs';

export const reviewAgent: 'enexia.agent.review.v1';
type Selection = { topic: Topic; records: number[] };
export type AgentAction =
  | { action: 'status' }
  | { action: 'cancel'; id: string }
  | ({ action: 'propose' } & Selection)
  | ({ action: 'approve'; id: string; approved: true } & Selection);
export type AgentRequest = AgentAction & Pick<ReviewRequest, 'workspaceId' | 'document'> & {
  schema: typeof reviewAgent; digest: string;
};
export type Run = Selection & {
  id: string;
  state: 'pending' | 'cancelled' | 'completed' | 'expired' | 'blocked' | 'unchanged';
  steps: { source: number; existing: boolean }[];
  expiresAt: number;
  origin: 'memoire' | 'atlas';
  resolvedBy: 'memoire' | 'atlas' | null;
};
type Receipt = { schema: typeof reviewAgent; digest: string; run: Run | null };
export function agentRequest(input: unknown): AgentRequest;
export function planSources(report: Report, selection: Selection): number[];
export function agentReply(input: AgentRequest, report: Report, data: unknown): Promise<Receipt>;
