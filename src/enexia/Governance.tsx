import type { Snapshot } from './admin';

type Change = { body: Record<string, unknown>; summary: string };
export function Governance({ data, propose, download }: {
  data: Snapshot; propose: (change: Change) => void; download: () => void;
}) {
  const g = data.governance;
  const owner = data.role === 'owner';
  const expected = g.organizationId;
  const active = data.members.filter(member => member.active);
  const privileged = active.filter(member => member.role === 'owner' || member.role === 'admin');
  const controls = [
    { key: 'pauseConnections', label: 'Cross-app connections', on: 'Paused', off: 'Allowed by policy',
      apply: 'Pause connections', undo: 'Resume connections',
      detail: 'Pausing stops managed launches and connected workflows. Each app keeps its own access controls.' },
    { key: 'restrictAI', label: 'External AI and review agents', on: 'Blocked', off: 'Allowed by policy',
      apply: 'Restrict AI', undo: 'Lift AI restriction',
      detail: 'Blocks external generation and review agents. Local summaries still require their usual permissions.' },
  ] as const;
  return <div className="ena-governance">
    <h3>Organization safeguards</h3>
    <p>Restrictions override application settings. Lifting one restores only previously configured permissions.</p>
    {controls.map(item => {
      const enabled = g[item.key];
      const action = enabled ? item.undo : item.apply;
      return <div key={item.key} className="ena-rule">
        <strong>{item.label} · {enabled ? item.on : item.off}</strong>
        <p>{item.detail}</p>
        {owner && <button type="button" onClick={() => propose({
          body: { action: 'guard', expected, key: item.key, enabled: !enabled },
          summary: action + ' for ' + data.organization + '? ' + (enabled
            ? 'Existing grants will take effect subject to the remaining controls.' : item.detail),
        })}>{action}</button>}
      </div>;
    })}
    <h3>Access review · {g.current ? 'Current' : 'Review due'}</h3>
    <p>{active.length} active · {privileged.length} owners and administrators · {active.filter(m => m.role === 'auditor').length} auditors</p>
    <p>{g.reviewedAt ? 'Last confirmed ' + new Date(g.reviewedAt).toUTCString() + ' at revision ' + g.reviewedRevision
      : 'No review recorded.'} Review every 90 days and after policy or membership changes.</p>
    {owner && !g.current && <button type="button" onClick={() => propose({
      body: { action: 'attest', expected, confirmed: true, scope: g.scope },
      summary: 'I reviewed the member roles, app assignments and organization safeguards for ' + data.organization
        + ' at revision ' + data.revision + '. Record this review in the audit log?',
    })}>Record access review</button>}
    {!owner && <p>Only owners may change safeguards or confirm a review.</p>}
    <h3>Review evidence</h3>
    <p>JSON includes the organization ID, policy status, active role and app assignment counts,
      and revision coverage for up to 50 recent changes. Store it in an approved location.</p>
    <button type="button" onClick={download}>Download evidence</button>
  </div>;
}
