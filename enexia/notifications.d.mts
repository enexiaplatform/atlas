export const notificationId: 'enexia.notifications.v1';
export const rules: readonly ['reviews','conflicts','checkin'];
export type Rule = typeof rules[number];
export type Setting = { rule: Rule; version: number; operation: 'threshold'|'read'|'mute'|'resume'|'snooze'; value: number };
export type NoticeQuery = { schema: typeof notificationId; workspaceId: string; revision: number; scope: 'personal'|'team' }
  & ({ action: 'notifications' } | ({ action: 'configure' } & Setting));
export type Inbox = { asOf: string; items: { rule: Rule; version: number; threshold: number; value: number;
  state: 'clear'|'new'|'read'|'mute'|'snooze' }[] };
export function notificationRequest(input: unknown): NoticeQuery;
export function notificationReply(input: unknown): Inbox;
