import type { Command, Kind, Relation } from './entities.mjs';

export const insightSchema: 'enexia.insights.v1';
export type ReviewRequest = Pick<Command, 'workspaceId' | 'document'> & { schema: typeof insightSchema };
export type Signal = 'mixed' | 'challenged' | 'changed' | 'due' | 'context' | 'supported';
type Observation = { assetId: string; version: number; relation: Relation };
type Graph = { kind: Kind; label: string | null; observations: Observation[] }[];
type Metadata = { title: string; reviewDate: string | null; evidenceCount: number };
export type Report = ReviewRequest & {
  asOf: string;
  sources: (Metadata & { version: number })[];
  records: { kind: Kind; label: string | null; signal: Signal; evidence: { source: number; relation: Relation }[] }[];
};
export function insightRequest(input: unknown): ReviewRequest;
export function insightGraph(input: ReviewRequest, rows: unknown): Graph;
export function insightReply(input: ReviewRequest, data: unknown): Report;
export function reviewLinks(input: ReviewRequest, readers: {
  read: (input: ReviewRequest) => Promise<Graph>;
  resolve: (pin: { workspaceId: string; assetId: string; version: number }) =>
    Promise<Metadata & { domain: string; assetType: string }>;
}): Promise<Report>;
