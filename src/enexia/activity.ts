import type { ActiveApp } from './platform';

export type Kind = 'due' | 'expired' | 'changed';
type Receipt = { kind: Kind; at: string; source: ActiveApp };
export type Release = {
  workspaceId: string; assetId: string; version: number; title: string | null;
  releasedAt: string; changedAt: string | null; reviewDate: string | null;
  state: Kind | 'watching'; reads: Receipt[];
};
const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const kinds = ['due', 'expired', 'changed'];
const stamp = (s: string) => typeof s === 'string' && s.length === 24 && Number.isFinite(Date.parse(s))
  && new Date(s).toISOString() === s;
export const pinKey = (r: Release) => [r.workspaceId, r.assetId, r.version].join(':');
export const unread = (r: Release) => r.state !== 'watching' && !r.reads.some(x => x.kind === r.state);

export function snapshot(value: unknown, workspaceId?: string): Release[] {
  if (!Array.isArray(value) || value.length > (workspaceId ? 30 : 5)) throw Error('Invalid feed');
  const seen = new Set<string>();
  for (const r of value as Release[]) {
    if (!r || !id.test(r.workspaceId) || !id.test(r.assetId) || (workspaceId && workspaceId !== r.workspaceId)
        || !Number.isInteger(r.version) || r.version <= 0 || r.version > 2147483647 || seen.has(pinKey(r))
        || (r.state !== 'watching' && !kinds.includes(r.state)) || !stamp(r.releasedAt)
        || (r.state === 'changed' ? !r.changedAt || !stamp(r.changedAt) || r.reviewDate !== null : r.changedAt !== null)
        || (r.title !== null && (typeof r.title !== 'string' || r.title.length > 240
          || r.state === 'expired' || r.state === 'changed'))
        || (r.reviewDate === null ? r.state === 'due' || r.state === 'expired'
          : !/^\d{4}-\d{2}-\d{2}$/.test(r.reviewDate) || !stamp(r.reviewDate + 'T00:00:00.000Z')
            || (Date.now() >= Date.parse(r.reviewDate) + 86400000) !== (r.state === 'expired'))
        || !Array.isArray(r.reads) || r.reads.length > 3 || r.reads.some(x =>
          !kinds.includes(x.kind) || !stamp(x.at) || !['memoire', 'atlas'].includes(x.source))
        || new Set(r.reads.map(x => x.kind)).size !== r.reads.length) throw Error('Invalid activity');
    seen.add(pinKey(r));
  }
  return value;
}

const labels = { due: 'Review due soon', expired: 'Review overdue', changed: 'Version changed' };
export type Entry = { row: Release; label: string; app: ActiveApp; at: string };

export function entries(items: Release[], history: boolean): Entry[] {
  const result: Entry[] = [];
  for (const row of items) {
    if (history) {
      result.push({ row, label: 'Version published', app: 'atlas', at: row.releasedAt });
      if (row.changedAt) result.push({ row, label: labels.changed, app: 'atlas', at: row.changedAt });
      for (const read of row.reads) result.push({
        row, label: 'Read · ' + labels[read.kind], app: read.source, at: read.at,
      });
    } else if (row.state !== 'watching') {
      result.push({ row, label: labels[row.state], app: 'atlas', at: row.changedAt ?? row.reviewDate ?? row.releasedAt });
    }
  }
  return result.sort((a, b) => history ? b.at.localeCompare(a.at)
    : Number(unread(b.row)) - Number(unread(a.row)) || a.at.localeCompare(b.at));
}
