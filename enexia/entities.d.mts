export const schema: 'enexia.entities.v1';
export const entityTypes: {
  readonly memoire: readonly ['account', 'contact', 'stakeholder', 'opportunity', 'knowledge'];
  readonly atlas: readonly ['document'];
};
export const relations: readonly ['related', 'supports', 'contradicts'];
export type Kind = typeof entityTypes.memoire[number];
export type Relation = typeof relations[number];
export type Candidate = { app: 'memoire'; kind: Kind; label: string; ref: string };
export type Edge = { app: 'memoire'; kind: Kind; label: string | null; relation: Relation; id: string };
export type Action = { action: 'list' } | { action: 'find'; kind: Kind; query: string }
  | { action: 'attach'; record: Omit<Candidate, 'label'>; relation: Relation }
  | { action: 'remove'; linkId: string };
export type Command = Action & {
  schema: typeof schema; workspaceId: string;
  document: { app: 'atlas'; kind: 'document'; id: string; version: number };
};
export function entityCommand(host: string, input: unknown): Command;
export function entityReply(host: string, input: Command, result: unknown): {
  schema: typeof schema; items: Edge[] | Candidate[];
};
