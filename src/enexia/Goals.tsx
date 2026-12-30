import { useEffect, useRef, useState } from 'react';
import { goalsId, progress, type Plan, type Entry } from '../../enexia/goals.mjs';
import { goals, type AnalyticsSession } from './analytics';
import type { Dashboard } from '../../enexia/analytics.mjs';

type Props = { report: Dashboard; session: AnalyticsSession; editable: boolean };
const blank = () => ({ name: '', start: 0, target: 100, actual: 0 });

export function Goals(props: Props) {
  const date = new Date(props.report.asOf);
  const q = date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3);
  const cycles = Array.from({ length: 13 }, (_, i) => q + 4 - i)
    .map(n => Math.floor(n / 4) + '-Q' + (n % 4 + 1));
  const [cycle, select] = useState(cycles[4]);
  const [open, toggle] = useState(false);
  return <section className="eg" aria-label="Quarterly goals">
    <div className="eb-row"><h3>Goals &amp; OKRs</h3>
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>
        {open ? 'Close goals' : 'Open goals'}</button></div>
    {open && <>
      <div className="eb-row"><strong>{props.report.scope === 'team' ? 'Workspace goal' : 'My goal'}</strong>
        <select aria-label="Goal quarter" value={cycle} onChange={e => select(e.target.value)}>
          {cycles.map(c => <option key={c}>{c}</option>)}</select></div>
      <Editor key={cycle} {...props} cycle={cycle} />
    </>}
  </section>;
}

function Editor({ report, session, editable, cycle }: Props & { cycle: string }) {
  const { workspaceId, revision, scope } = report;
  const [entries, show] = useState<Entry[]>();
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const [draft, edit] = useState<Plan>();
  const active = useRef<AbortController | null>(null);
  const { host, token } = session;
  useEffect(() => {
    const request = new AbortController();
    void goals({ host, token }, { schema: goalsId, action: 'goals', workspaceId, revision, scope, cycle }, request.signal)
      .then(rows => { if (!request.signal.aborted) show(rows); })
      .catch(() => { if (!request.signal.aborted) fail('Unable to load goals. Refresh data to check access.'); });
    return () => { request.abort(); active.current?.abort(); };
  }, [host, token, workspaceId, revision, scope, cycle]);
  const latest = entries?.[0];
  async function save(plan: Plan) {
    if (active.current || !editable || !entries) return;
    const controller = new AbortController();
    active.current = controller;
    wait(true);
    fail('');
    try {
      const rows = await goals(session, { schema: goalsId, workspaceId, revision, scope, cycle,
        action: 'checkin', plan, version: latest?.version ?? 0 }, controller.signal);
      if (!controller.signal.aborted) { show(rows); edit(undefined); }
    } catch {
      if (!controller.signal.aborted) {
        show(undefined);
        edit(undefined);
        fail('Save not confirmed. Refresh data to verify access and the latest version before retrying.');
      }
    } finally { active.current = null; if (!controller.signal.aborted) wait(false); }
  }
  if (!entries) return <p role="status">{error || 'Loading goals…'}</p>;
  const score = latest && progress(latest.plan);
  return <>
    {latest && score ? <>
      <div className="eb-row"><strong>{latest.plan.title}</strong><b>{score.total}% achieved</b></div>
      {latest.plan.results.map((r,i) => <div key={r.name}>
        <div className="eb-row"><span>{r.name}</span><b>{score.scores[i]}%</b></div>
        <progress max="100" value={score.scores[i]} aria-label={r.name} />
        <small>Start {r.start} · Actual {r.actual} · Target {r.target}</small>
      </div>)}
      <p>Each result counts equally. Progress is capped at 100% per result.</p>
      <details><summary>Recent check-ins · UTC</summary>{entries.map(e =>
        <div key={e.version}><strong>#{e.version} · {e.day} · {progress(e.plan).total}% · {e.plan.title}</strong>
          {e.plan.results.map(r => <p key={r.name}>{r.name} · {r.start} → {r.actual} / {r.target}</p>)}</div>)}</details>
    </> : <p>No objective set for this quarter.</p>}
    {editable && !draft && <button type="button" onClick={() => edit(latest?.plan ?? { title: '', results: [blank()] })}>
      {latest ? 'Update results' : 'Set objective'}</button>}
    {draft && <form onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      const results = draft.results.map((_,i) => ({ name: String(data.get('name'+i)).trim(),
        start: Number(data.get('start'+i)), target: Number(data.get('target'+i)), actual: Number(data.get('actual'+i)) }));
      const title = String(data.get('title')).trim();
      if (!title || results.some(r => !r.name || r.start === r.target) ||
        new Set(results.map(r => r.name.toLowerCase())).size !== results.length) {
        fail('Use a title, unique result names and targets different from the starting values.');
        return;
      }
      void save({ title, results });
    }}>
      <label>Objective<input required name="title" maxLength={60} defaultValue={draft.title} /></label>
      {draft.results.map((r,i) => <fieldset key={i}><legend>Key result {i+1}</legend>
        <label>Measure and unit<input name={'name'+i} required maxLength={60} defaultValue={r.name} /></label>
        <div className="eg-values">{(['start','target','actual'] as const).map(key =>
          <label key={key}>{key}<input required type="number" step="0.01" min="-1000000000" max="1000000000"
            name={key+i} defaultValue={r[key]} /></label>)}</div>
      </fieldset>)}
      <div className="eb-row">
        {draft.results.length < 4 && <button type="button" onClick={() => edit({ ...draft, results: [...draft.results, blank()] })}>Add result</button>}
        {draft.results.length > 1 && <button type="button" onClick={() => edit({ ...draft, results: draft.results.slice(0,-1) })}>Remove last</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="eb-row"><button type="button" disabled={busy} onClick={() => { edit(undefined); fail(''); }}>Cancel</button>
        <button disabled={busy} type="submit">{scope === 'team' ? 'Save workspace goal' : 'Save my goal'}</button></div>
    </form>}
  </>;
}
