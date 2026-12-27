import type { Report, ReviewRequest } from './insights.mjs';

export const copilotSchema: 'enexia.copilot.v1';
export type Topic = 'brief' | 'risks' | 'deadlines';
export const topics: Topic[];
export type Mode = 'local' | 'groq';
export type Prompt = { topic: Topic; mode: Mode; question: string; consent: boolean };
export type Request = Prompt & Pick<ReviewRequest, 'workspaceId' | 'document'> & {
  schema: typeof copilotSchema; digest: string;
};
export type Answer = Pick<Request, 'schema' | 'mode' | 'topic' | 'digest'> & {
  items: { record: number; comment: string | null }[];
};
export function reviewFor(input: Pick<ReviewRequest, 'workspaceId' | 'document'>): ReviewRequest;
export function copilotRequest(input: unknown): Request;
export function fingerprint(report: Report): Promise<string>;
export function candidates(report: Report, topic: Topic): number[];
export function copilotReply(input: Request, report: Report, data: unknown): Promise<Answer>;
