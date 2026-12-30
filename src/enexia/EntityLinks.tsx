import './foundation.css';
import { useEffect, useId, useRef, useState } from 'react';
import { Link2 } from 'lucide-react';
import { entityTypes, relations, type Action, type Candidate, type Edge, type Kind, type Relation } from '../../enexia/entities.mjs';
import { loadEntities, type LinkScope } from './entities';
import { Copilot } from './Copilot';
import type { Mode } from '../../enexia/copilot.mjs';
import { InsightReview } from './InsightReview';
import { loadInsights } from './insights';
import type { Report } from '../../enexia/insights.mjs';
import './entities.css';

const labels: Record<Kind, string> = { account: 'Account', contact: 'Contact', stakeholder: 'Stakeholder',
  opportunity: 'Opportunity', knowledge: 'Knowledge note' };
const verbs: Record<Relation, string> = { related: 'is related to', supports: 'supports', contradicts: 'contradicts' };
type Proposal = { text: string; action: Action };

export function EntityLinks(scope: LinkScope & { title: string; insights?: boolean; copilot?: Mode; agents?: boolean }) {
  const region = useId();
  const current = useRef<AbortController | null>(null);
  const [open, expand] = useState(false);
  const [report, display] = useState<Report>();
  const [edges, show] = useState<Edge[]>([]);
  const [choices, offer] = useState<Candidate[]>([]);
  const [proposal, confirm] = useState<Proposal>();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('account');
  const [relation, setRelation] = useState<Relation>('related');
  const [busy, wait] = useState(false);
  const [message, say] = useState('');
  const [error, fail] = useState(false);
  const canFind = scope.host === 'memoire';
  const term = query.trim();
  const valid = (term.match(/[\p{N}\p{L}]/gu)?.length ?? 0) >= 2;

  function clear() {
    current.current?.abort();
    current.current = null;
    display(undefined);
    show([]);
    offer([]);
    confirm(undefined);
    setQuery('');
    say('');
    fail(false);
    wait(false);
    expand(false);
  }
  useEffect(() => {
    function hide() { if (document.hidden) clear(); }
    window.addEventListener('pagehide', clear);
    document.addEventListener('visibilitychange', hide);
    return () => {
      current.current?.abort();
      window.removeEventListener('pagehide', clear);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(clear, 60000);
    return () => window.clearTimeout(timer);
  }, [open]);

  async function run(action: Action | { action: 'insights' }) {
    if (current.current) return;
    const job = new AbortController();
    current.current = job;
    expand(true);
    wait(true);
    display(undefined);
    fail(false);
    confirm(undefined);
    offer([]);
    say('Checking access…');
    try {
      if (action.action === 'insights') {
        show([]);
        setQuery('');
        const review = await loadInsights(scope, job.signal);
        if (job.signal.aborted) return;
        display(review);
        say('');
        return;
      }
      const rows = await loadEntities(scope, action, job.signal);
      if (job.signal.aborted) return;
      if (action.action === 'find') {
        offer(rows as Candidate[]);
        say(rows.length ? 'Select a record to review the link.' : 'No matching records.');
      } else {
        show(rows as Edge[]);
        setQuery('');
        say(action.action === 'attach' ? 'Record linked.' : action.action === 'remove' ? 'Link removed.' : '');
      }
    } catch (cause) {
      if (job.signal.aborted) return;
      show([]);
      fail(true);
      setQuery('');
      say(cause instanceof Error && cause.message === 'limit'
        ? 'This version has 20 links. Refresh and remove a link before adding another.'
        : 'Could not verify this version or your access. Refresh and try again.');
    } finally {
      if (current.current === job) { current.current = null; wait(false); }
    }
  }

  return <div className="enx-links">
    <button type="button" aria-expanded={open} aria-controls={region}
      onClick={() => open ? clear() : void run({ action: 'list' })}>
      <Link2 size={15} aria-hidden="true" />{open ? 'Close record links' : 'Linked Memoire records'}
    </button>
    {open && <section id={region} aria-label="My record links">
      <div className="el-head"><h3>My links · v{scope.version}</h3>
        <button type="button" disabled={busy} onClick={() => void run({ action: 'list' })}>{report ? 'Back to links' : 'Refresh links'}</button></div>
      <p>Only you can see these links in this organization.</p>
      <p role={error ? 'alert' : 'status'}>{message}</p>
      {report && scope.insights && scope.copilot && report.records.length > 0 &&
        <Copilot agents={scope.agents} scope={scope} mode={scope.copilot} report={report} unavailable={() => {
          display(undefined);
          fail(true);
          say('Could not verify the result. Refresh links and check workflow status before repeating an action.');
        }} />}
      {report && scope.insights && <InsightReview report={report} refresh={() => void run({ action: 'insights' })} />}
      {!busy && !error && !report && (proposal ? <div className="el-review">
        <strong>{proposal.text}</strong>
        <p>{proposal.action.action === 'attach'
          ? 'Only the record type and current name appear in Atlas. The original stays in Memoire.'
          : 'Both original records will remain in place.'}</p>
        <button type="button" onClick={() => confirm(undefined)}>Cancel</button>{' '}
        <button type="button" className="el-primary" onClick={() => void run(proposal.action)}>
          {proposal.action.action === 'attach' ? 'Confirm link' : 'Confirm removal'}</button>
      </div> : <>
        {scope.insights && edges.length > 0 && <button type="button" className="el-primary"
          onClick={() => void run({ action: 'insights' })}>Review linked evidence</button>}
        {!edges.length && <p>No records linked to this version.</p>}
        {edges.map(row => <div className="el-item" key={row.id}>
          <div><small>Document {verbs[row.relation]} · {labels[row.kind]}</small>
            <strong>{row.label ?? 'Record changed or unavailable'}</strong></div>
          <button type="button" onClick={() => confirm({ text: 'Remove this link?',
            action: { action: 'remove', linkId: row.id } })}>Remove link</button>
        </div>)}
        {canFind && <div className="el-find">
          <label>Record type<select value={kind} onChange={e => {
            setKind(e.target.value as Kind); offer([]); say('');
          }}>{entityTypes.memoire.map(k => <option key={k} value={k}>{labels[k]}</option>)}</select></label>
          <label>Document relationship<select value={relation} onChange={e => setRelation(e.target.value as Relation)}>
            {relations.map(r => <option key={r} value={r}>{verbs[r]}</option>)}</select></label>
          <label>Record name<input type="search" autoComplete="off" spellCheck={false} maxLength={96}
            placeholder="At least 2 characters" value={query}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); if (valid) void run({ action: 'find', query: term, kind }); }
            }}
            onChange={e => { setQuery(e.target.value); offer([]); say(''); }} /></label>
          <button type="button" disabled={!valid} onClick={() => void run({ action: 'find', query: term, kind })}>
            Find records</button>
        </div>}
        {choices.map(item => <div className="el-item" key={item.ref}>
          <div><small>{labels[item.kind]} · {item.ref.slice(0, 6)}</small><strong>{item.label}</strong></div>
          <button type="button" onClick={() => confirm({
            text: scope.title + ' (v' + scope.version + ') ' + verbs[relation] + ' ' + item.label + '.',
            action: { action: 'attach', record: { app: item.app, kind: item.kind, ref: item.ref }, relation },
          })}>Review link</button>
        </div>)}
      </>)}
    </section>}
  </div>;
}
