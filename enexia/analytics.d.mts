import type { Kind } from './entities.mjs';
export const analyticsId: 'enexia.analytics.v1';
export const measures: readonly ['links', 'watches', 'approvals', 'cancellations'];
export type Scope = 'personal' | 'team';
export type Period = 7 | 30 | 90;
export type Selection = { workspaceId: string; revision: number; days: Period; scope: Scope };
type Base = Selection & { schema: typeof analyticsId };
type Query = Base & ({ action: 'report' } | { action: 'brief'; digest: string; consent: true });
export type Advice = { metric: 'reviews' | 'links' | 'workflows'; suggestion: string };
export type Dashboard = Base & {
  asOf: string; canBrief: boolean;
  atlas: { asOf: string; releases: number; due: number; undated: number; evidence: number };
  memoire: {
    asOf: string; since: string; scope: Scope; days: Period;
    links: number; challenged: number; watches: number; kinds: Record<Kind, number>;
    activity: [string, number, number, number, number][];
  };
};
export function analyticsRequest(input: unknown): Query;
export function analyticsReport(input: Query, data: unknown): Dashboard;
export function analyze(report: Dashboard): {
  prior: { date: string; values: number[] | null }[];
  series: { date: string; values: number[] | null }[];
  current: number[] | null; previous: number[] | null; today: number[];
  deltas: (number | null)[]; approvalRate: number | null; reviewRate: number | null; linked: number;
};
export function compareActivity(data: ReturnType<typeof analyze>, metric: number): {
  coverage: number;
  comparison: null | { change: number; rate: number | null; ranked: { index: number; change: number }[] };
};
export function summary(report: Dashboard): Record<string, unknown>;
export function reportDigest(report: Dashboard): Promise<string>;
export function recommendation(value: unknown): Advice;
export function briefReply(input: Query, data: unknown): Advice;
