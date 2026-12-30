import { useEffect, useRef, useState } from 'react';
import { planSources, type AgentAction, type Run } from '../../enexia/agents.mjs';
import type { Answer } from '../../enexia/copilot.mjs';
import type { Report } from '../../enexia/insights.mjs';
import type { LinkScope } from './entities';
import { reviewWorkflow } from './insights';
import './agent.css';

type Props = {
  scope: LinkScope; report: Report; answer?: Answer; busy: boolean;
  setBusy: (busy: boolean) => void; unavailable: () => void;
};
const apps = { atlas: 'Atlas', memoire: 'Memoire' };
const focus = { brief: 'Priority brief', risks: 'Evidence gaps', deadlines: 'Review dates' };

function outcome(plan: Run) {
  const count = plan.steps.filter(step => !step.existing).length;
  const changes = count === 1 ? '1 watch' : count + ' watches';
  switch (plan.state) {
    case 'pending': return 'Add ' + changes + ' in Memoire? Approval expires at '
      + new Date(plan.expiresAt).toLocaleTimeString() + '.';
    case 'completed': return 'Added ' + changes + '. Refresh your Memoire watch list to see the current status.';
    case 'cancelled': return 'Proposal cancelled. No watches added.';
    case 'expired': return 'Proposal expired. Create a fresh preview.';
    case 'blocked': return 'This would exceed five watches. Remove a watch in Memoire and preview again.';
    case 'unchanged': return 'Already watching all selected versions. No changes needed.';
  }
}

export function ReviewAgent({ scope, report, answer, busy, setBusy, unavailable }: Props) {
  const job = useRef<AbortController | null>(null);
  const [plan, display] = useState<Run | null>();
  const selection = answer && { topic: answer.topic, records: answer.items.map(item => item.record) };
  const ready = selection && selection.records.length > 0 && planSources(report, selection).length > 0;

  useEffect(() => () => { job.current?.abort(); }, []);
  useEffect(() => {
    if (plan?.state !== 'pending') return;
    const timer = window.setTimeout(() => display({ ...plan, state: 'expired' }), Math.max(0, plan.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [plan]);

  async function send(action: AgentAction) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    try {
      const result = await reviewWorkflow(scope, report, action, controller.signal);
      if (!controller.signal.aborted) display(result);
    } catch {
      if (!controller.signal.aborted) unavailable();
    } finally {
      job.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="enx-agent" role="region" aria-label="Review agent" aria-busy={busy}>
    <strong>Review agent</strong>
    <p>Use a brief to plan personal watches for linked Atlas versions. Previewing replaces your previous proposal for this version.</p>
    <div className="ec-actions">
      {ready && selection && <button type="button" disabled={busy}
        onClick={() => void send({ action: 'propose', ...selection })}>Preview watches</button>}
      <button type="button" disabled={busy} onClick={() => void send({ action: 'status' })}>Check workflow status</button>
    </div>
    {busy && <p role="status">Checking access and linked versions…</p>}
    {answer && !ready && <p>No current versions match this brief.</p>}
    {plan === null && <p role="status">No matching workflow for this evidence review.</p>}
    {plan && <div className="ea-plan">
      <small>{focus[plan.topic]} · Proposed in {apps[plan.origin]}
        {plan.resolvedBy && ' · ' + (plan.state === 'completed' ? 'Approved' : 'Cancelled') + ' in ' + apps[plan.resolvedBy]}</small>
      <strong role="status">{outcome(plan)}</strong>
      <ol>{plan.steps.map(({ source, existing }) => {
        const doc = report.sources[source];
        const labels = plan.records.map(i => report.records[i]).filter(row =>
          row.label && row.evidence.some(edge => edge.source === source)).map(row => row.label);
        return <li key={source}>
          <strong>{doc.title} · v{doc.version}</strong>
          <small>{labels.join(' · ')}</small>
          <small>{existing ? 'Already watched at preview' : 'New watch'}{doc.reviewDate && ' · Review by ' + doc.reviewDate}</small>
        </li>;
      })}</ol>
      {plan.state === 'pending' && <>
        <p>Only these versions will be watched. No source records will change and no messages will be sent.</p>
        <div className="ec-actions">
          <button type="button" disabled={busy}
            onClick={() => void send({ action: 'cancel', id: plan.id })}>Cancel proposal</button>
          <button type="button" className="el-primary" disabled={busy}
            onClick={() => void send({ action: 'approve', approved: true, id: plan.id,
              records: plan.records, topic: plan.topic })}>Approve watches</button>
        </div>
      </>}
    </div>}
  </div>;
}
