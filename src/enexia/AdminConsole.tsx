import { ChoiceGroup, FilterField, PanelHeading } from './Design';
import { matchesFilter } from './interaction';
import { Governance } from './Governance';
import { workspaceRequest } from './workspace';
import { validateEvidence } from '../../enexia/governance.mjs';
import { useEffect, useId, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apps, type ActiveApp } from './platform';
import { adminRequest, type Snapshot, type Member } from './admin';
import './admin.css';

const tabs = ['Members', 'Organization', 'Applications', 'Governance', 'Audit'] as const;
const integrations = { references: 'Reference previews', automation: 'Review watches',
  activity: 'Activity center', discovery: 'Unified search', links: 'Entity links', insights: 'Cross-app insights',
  copilot: 'Copilot · local briefs', generation: 'Copilot · external AI (Groq)',
  agents: 'Review agent · personal watches', analytics: 'Analytics · personal activity',
  teamAnalytics: 'Analytics · workspace totals' };
const products = (Object.keys(apps) as (keyof typeof apps)[])
  .filter((key): key is ActiveApp => apps[key].available);
type Change = { body: Record<string, unknown>; summary: string };

export function AdminConsole({ host, token }: { host: ActiveApp; token?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<AbortController | null>(null);
  const heading = useId();
  const [tab, setTab] = useState<typeof tabs[number]>('Members');
  const [data, setData] = useState<Snapshot | null>(null);
  const [pending, confirm] = useState<Change | null>(null);
  const [status, say] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');

  function erase() {
    current.current?.abort();
    current.current = null;
    setData(null);
    setBusy(false);
    confirm(null);
    setFilter('');
    say('');
  }
  async function download() {
    if (!data || current.current) return;
    const job = new AbortController();
    current.current = job;
    setBusy(true);
    say('Verifying evidence…');
    try {
      const expected = data.governance.organizationId;
      const revision = data.revision;
      const response = await workspaceRequest(host, token, { action: 'evidence', expected, revision }, job.signal);
      const report = validateEvidence(response, products, expected, revision);
      if (job.signal.aborted || current.current !== job) return;
      const link = document.createElement('a');
      link.download = 'enexia-review-' + revision + '.json';
      link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
      try { link.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(link.href), 1000); }
      say('Evidence prepared at revision ' + revision + '.');
    } catch {
      if (!job.signal.aborted) {
        setData(null);
        say('Unable to verify this report. Refresh before downloading again.');
      }
    } finally {
      if (current.current === job) { current.current = null; setBusy(false); }
    }
  }
  async function request(change?: Change) {
    if (current.current) return;
    const job = new AbortController();
    current.current = job;
    confirm(null);
    setBusy(true);
    setData(null);
    say(change ? 'Saving…' : 'Checking access…');
    try {
      const result = await adminRequest(host, token, change
        ? { ...change.body, revision: data?.revision } : { action: 'snapshot' }, job.signal);
      if (!job.signal.aborted && result) {
        setData(result);
        say(change ? 'Saved and recorded in the audit log.' : '');
      }
    } catch (error) {
      if (!job.signal.aborted) say(error instanceof Error && error.message === 'conflict'
        ? 'The organization changed. Refresh before editing again.'
        : 'Unable to verify this request. Refresh to check access and the latest changes.');
    } finally {
      if (current.current === job) { current.current = null; setBusy(false); }
    }
  }
  useEffect(() => {
    const close = () => { erase(); dialog.current?.close(); };
    close();
    const hide = () => { if (document.hidden) close(); };
    window.addEventListener('pagehide', close);
    document.addEventListener('visibilitychange', hide);
    return () => {
      current.current?.abort();
      window.removeEventListener('pagehide', close);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [host, token]);
  useEffect(() => {
    if (!data) return;
    const timer = window.setTimeout(() => {
      erase();
      say('This view expired. Refresh to check access.');
    }, 60000);
    return () => window.clearTimeout(timer);
  }, [data]);
  const matches = data?.members.filter(m => matchesFilter(m.name, filter)) ?? [];
  const owner = data?.role === 'owner';
  const manage = owner || data?.role === 'admin';
  return <>
    <button type="button" className="enx-control" aria-haspopup="dialog" title="Enexia administration"
      aria-label="Enexia administration" onClick={() => {
        setTab('Members'); dialog.current?.showModal(); void request();
      }}><ShieldCheck size={18} aria-hidden="true" /></button>
    <dialog className="enx-admin" ref={dialog} aria-labelledby={heading} onClose={erase}
      onKeyDown={e => e.stopPropagation()}>
      <PanelHeading id={heading} title="Enexia administration" close={() => dialog.current?.close()}>
        <button type="button" disabled={busy} onClick={() => void request()}>Refresh</button>
      </PanelHeading>
      <p role="status">{status}</p>
      {data && <>
        <p><strong>{data.organization}</strong> · {data.role} · Revision {data.revision}</p>
        {(data.governance.pauseConnections || data.governance.restrictAI) && <p className="ena-notice">
          {data.governance.pauseConnections && 'Cross-app connections paused. '}
          {data.governance.restrictAI && 'External AI and review agents blocked. '}
          See Governance for details.</p>}
        <ChoiceGroup label="Administration sections">{tabs.map(t => <button type="button" key={t} aria-pressed={tab === t}
          onClick={() => { setTab(t); confirm(null); say(''); }}>{t}</button>)}</ChoiceGroup>
        {busy ? null : pending ? <section>
          <h3>Confirm change</h3>
          <p>{pending.summary}</p>
          <div className="ena-line">
            <button type="button" onClick={() => confirm(null)}>Cancel</button>
            <button type="button" className="ena-apply" onClick={() => void request(pending)}>Confirm</button>
          </div>
        </section> : <section key={data.revision}>
          {tab === 'Members' && <>
            <FilterField label="Find members" placeholder="Filter by name or email" value={filter} change={setFilter} />
            <p role="status">{filter.trim() ? matches.length ? matches.length + ' matching members' : 'No matching members.'
              : data.members.filter(m => m.active).length + ' active · ' + data.members.length + ' directory members'}</p>
            {matches.map(m =>
              <MemberRow key={m.id} member={m} data={data} propose={confirm} />)}
          </>}
          {tab === 'Organization' && <>
            {owner && <NameForm label="Organization name" action="rename" propose={confirm} />}
            <h3>Departments</h3>
            {manage && <NameForm label="New department" action="department" propose={confirm} />}
            {!data.departments.length && <p>No departments yet.</p>}
            {data.departments.map(d => {
              const count = data.members.filter(m => m.department === d.id).length;
              return <div key={d.id} className="ena-line"><strong>{d.name} · {count}</strong>
                {manage && <button type="button" disabled={count > 0}
                  onClick={() => confirm({ body: { action: 'removeDepartment', id: d.id },
                    summary: 'Remove empty department ' + d.name + '?' })}>Remove</button>}</div>;
            })}
          </>}
          {tab === 'Applications' && <>
            <p>Organization limits apply to all members. Use the other app to disable this host.
              Activity requires review watches. Insights require entity links and reference previews.
              Copilot requires insights. External AI also requires Copilot, a server key and consent for each question.
              Groq receives the question and link statistics. The review agent needs local Copilot and review watches.
              Members, admins and owners can approve their own watches on enrolled workspaces.
              Analytics requires links, references and watches. It counts daily activity on enrolled workspaces.
              Workspace totals require analytics and are available to owners, admins and auditors.</p>
            {[...products.map(key => ({ key, label: apps[key].name, active: data.apps.includes(key) })),
              ...Object.entries(integrations).map(([key, label]) => ({ key, label, active: data.features.includes(key) }))]
              .map(({ key, label, active }) => <div key={key} className="ena-line ena-rule">
                <strong>{label} · {active ? 'Enabled' : 'Disabled'}</strong>
                {owner && key !== host && <button type="button" onClick={() => confirm({
                  body: { action: 'toggle', key, enabled: !active },
                  summary: (active ? 'Disable ' : 'Enable ') + label + ' for ' + data.organization + '?',
                })}>{active ? 'Disable' : 'Enable'} {label}</button>}
              </div>)}
          </>}
          {tab === 'Governance' && <Governance data={data} propose={confirm} download={() => void download()} />}
          {tab === 'Audit' && <>
            <p>Latest 50 changes · UTC</p>
            {!data.audit.length && <p>No changes recorded.</p>}
            {data.audit.map(a => {
              const person = (id: string) => data.members.find(m => m.id === id)?.name ?? id;
              return <details key={a.revision}>
                <summary>#{a.revision} · {a.operation} · {person(a.target)}</summary>
                <p>{person(a.actor)} · {apps[a.app].name} · {new Date(a.changed_at).toUTCString()}</p>
                <p>Before · {JSON.stringify(a.previous)}</p><p>After · {JSON.stringify(a.updated)}</p>
              </details>;
            })}
          </>}
        </section>}
      </>}
    </dialog>
  </>;
}

function NameForm({ action, label, propose }: { action: string; label: string; propose: (change: Change) => void }) {
  return <form className="ena-line" onSubmit={e => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name')).trim();
    if (name) propose({ body: { action, name }, summary: label + ' · ' + name });
  }}>
    <input aria-label={label} placeholder={label} name="name" maxLength={80} required />
    <button type="submit">{action === 'rename' ? 'Rename' : 'Add department'}</button>
  </form>;
}

function MemberRow({ member, data, propose }: { member: Member; data: Snapshot; propose: (c: Change) => void }) {
  const editable = member.id !== data.actor && member.role !== 'owner'
    && (data.role === 'owner' || (data.role === 'admin' && member.role === 'member'));
  const department = data.departments.find(d => d.id === member.department)?.name ?? 'Unassigned';
  return <details>
    <summary>{member.name} · {member.role} · {member.active ? 'Active' : 'Suspended'}</summary>
    <p>{department} · {member.apps.join(', ') || 'No apps'} · {member.connected ? 'Linked' : 'Standalone'}</p>
    {editable && <form onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      const selected = fields.getAll('apps').map(String);
      const role = String(fields.get('role') ?? member.role);
      const dept = fields.get('department') || null;
      const active = fields.has('active');
      const connected = fields.has('connected');
      propose({ body: { action: 'member', id: member.id, department: dept, role, apps: selected, active, connected },
        summary: [member.name, role, data.departments.find(d => d.id === dept)?.name ?? 'Unassigned',
          active ? 'Active' : 'Suspended', selected.join(', ') || 'No apps', connected ? 'Linked' : 'Standalone'].join(' · ') });
    }}>
      <div className="ena-line">
        {data.role === 'owner' && <select name="role" aria-label="Organization role" defaultValue={member.role}>
          {['member', 'auditor', 'admin'].map(role => <option key={role}>{role}</option>)}
        </select>}
        <select name="department" aria-label="Department" defaultValue={member.department ?? ''}>
          <option value="">Unassigned</option>
          {data.departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>
      <div className="ena-line">
        <label><input type="checkbox" name="active" defaultChecked={member.active} />Active</label>
        {products.map(app => <label key={app}><input type="checkbox" name="apps" value={app}
          defaultChecked={member.apps.includes(app)} />{apps[app].name}</label>)}
        <label><input type="checkbox" name="connected" defaultChecked={member.connected} />Cross-app</label>
        <button type="submit">Review changes</button>
      </div>
    </form>}
  </details>;
}
