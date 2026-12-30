import { ChoiceGroup } from './Design';
import { Notifications } from './Notifications';
import { Goals } from './Goals';
import { useEffect, useRef, useState } from 'react';
import { analyze, compareActivity, measures, summary, type Advice, type Dashboard, type Period, type Scope } from '../../enexia/analytics.mjs';
import { explainMetrics, loadAnalytics, type AnalyticsSession } from './analytics';
import type { Home } from './workspace';
import './analytics.css';

export type AnalyticsSpace = { id: string; name: string };
type Props = AnalyticsSession & { home: Home; spaces: AnalyticsSpace[]; back: () => void };
const labels = ['Links added', 'Watches added', 'Approved', 'Cancelled'];
const kinds = { account: 'Accounts', contact: 'Contacts', stakeholder: 'Stakeholders',
  opportunity: 'Opportunities', knowledge: 'Knowledge notes' };
const count = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString('en-US');
const percent = (n: number | null) => n === null ? '—' : n + '%';
const delta = (n: number | null) => n === null ? '—' : (n > 0 ? '+' : '') + count(n);
const short = (date: string) => new Date(date).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', timeZone: 'UTC',
});

function Trends({ report }: { report: Dashboard }) {
  const [metric, choose] = useState(0);
  const [cursor, move] = useState(report.days - 1);
  const data = analyze(report);
  const { series, prior, current, previous, deltas, approvalRate } = data;
  const { coverage, comparison } = compareActivity(data, metric);
  const plotted = comparison ? [...series, ...prior] : series;
  const peak = Math.max(1, ...plotted.map(p => p.values?.[metric] ?? 0));
  const baseline = prior[cursor];
  const rate = comparison?.rate;
  const last = series.length - 1;
  const point = series[cursor];
  const covered = series.filter(p => p.values !== null).length;
  const range = short(series[0].date) + ' – ' + short(series[last].date);
  return <section className="eb-trends" aria-label="Activity trend">
    <div className="eb-row"><h3>Activity trend</h3><small>{range} · UTC</small></div>
    <ChoiceGroup label="Trend measure">
      {labels.map((name, i) => <button type="button" key={name} aria-pressed={i === metric}
        onClick={() => choose(i)}>{name}</button>)}
    </ChoiceGroup>
    <div className="eb-compare" aria-live="polite">
      <strong>{labels[metric]} · {coverage}/{2 * report.days} days captured</strong>
      {comparison ? <>
        <div>{count(current?.[metric])} vs {count(previous?.[metric])} · {delta(comparison.change)}
          {rate == null ? ' (prior total was zero)' :
            ' (' + rate.toLocaleString('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' }) + '%)'}</div>
        <small>Bars · {range} / Teal marks · {short(prior[0].date)} – {short(prior[last].date)}</small>
        {comparison.ranked.length ? <div className="eb-jumps">
          <small>Largest daily differences by position in each period</small>
          {comparison.ranked.slice(0, 3).map(({ index, change }) =>
            <button type="button" key={index} aria-pressed={index === cursor} onClick={() => move(index)}>
              {short(series[index].date)} · {delta(change)}
            </button>)}
        </div> : <div>All daily counts match the prior period.</div>}
      </> : <div>{2 * report.days - coverage} more complete days needed for comparison.</div>}
    </div>
    {covered ? <>
      <div className="eb-plot" aria-hidden="true">
        {series.map(({ date, values }, i) => <div key={date} onMouseEnter={() => move(i)}
          className={values ? '' : 'eb-gap'} data-focus={cursor === i}>
          {comparison && <i style={{ bottom: ((prior[i].values?.[metric] ?? 0) / peak * 100) + '%' }} />}
          {values && values[metric] > 0 && <span style={{ height: (values[metric] / peak * 100) + '%' }} />}
        </div>)}
      </div>
      <input type="range" min={0} max={last} value={cursor} aria-label="Inspect day"
        aria-valuetext={point.date + ' · ' + count(point.values?.[metric]) +
          (comparison ? ' vs ' + baseline.date + ' · ' + count(baseline.values?.[metric]) : '')}
        onChange={event => move(Number(event.target.value))} />
      <div className="eb-row"><small>{short(series[0].date)}</small>
        <b>{short(point.date)} · {point.values ? count(point.values[metric]) : 'Not captured'}</b>
        <small>{short(series[last].date)}</small></div>
      {comparison && <div role="status">Prior · {baseline.date} · {count(baseline.values?.[metric])}
        {' '}· Change {delta((point.values?.[metric] ?? 0) - (baseline.values?.[metric] ?? 0))}</div>}
    </> : <p className="eb-empty">Daily history starts after the first complete UTC day. Today’s activity is shown above.</p>}
    {!previous && <p>Tracking since {report.memoire.since} UTC. {covered} of {report.days} complete days available.
      Comparisons need two full periods.</p>}
    <table aria-label="Activity comparison">
      <thead><tr><th>Measure</th><th>Last {report.days}d</th><th>Prior {report.days}d</th><th>Change</th></tr></thead>
      <tbody>{labels.map((name, i) => <tr key={name} data-selected={i === metric}>
        <th scope="row">{name}</th><td>{count(current?.[i])}</td><td>{count(previous?.[i])}</td>
        <td>{delta(deltas[i])}</td></tr>)}</tbody>
    </table>
    <p>Approval rate · {percent(approvalRate)} of approved and cancelled proposals in the latest complete period.</p>
    {covered > 0 && <details><summary>Daily values · {labels[metric]}</summary>
      <div className="eb-list">{series.map(p => <div className="eb-row" key={p.date}>
        <span>{p.date}</span><strong>{count(p.values?.[metric])}</strong></div>)}</div></details>}
  </section>;
}

function Snapshot({ report }: { report: Dashboard }) {
  const { atlas, memoire } = report;
  const { linked, reviewRate, today } = analyze(report);
  return <>
    <section aria-label="Current snapshot" className="eb-summary">
      <div><small>Atlas releases</small><strong>{count(atlas.releases)}</strong>
        <span>{count(atlas.evidence)} evidence items</span></div>
      <div><small>Review by day 7</small><strong>{count(atlas.due)}</strong>
        <span>{percent(reviewRate)} of releases</span></div>
      <div><small>Linked records</small><strong>{count(linked)}</strong>
        <span>{count(memoire.links)} saved links</span></div>
      <div><small>Watches</small><strong>{count(memoire.watches)}</strong>
        <span>Saved versions</span></div>
    </section>
    <div className="eb-today"><strong>Today · UTC</strong>{measures.map((key, i) =>
      <span key={key}>{labels[i]} <b>{count(today[i])}</b></span>)}</div>
    <div className="eb-body">
      <Trends report={report} />
      <div>
        <section aria-label="Record mix">
          <h3>Linked records</h3>
          {Object.entries(kinds).map(([kind, label]) => {
            const n = memoire.kinds[kind as keyof typeof kinds];
            return <div className="eb-kind" key={kind}>
              <span>{label}</span><div><i style={{ width: (linked ? n / linked * 100 : 0) + '%' }} /></div>
              <b>{count(n)}</b>
            </div>;
          })}
        </section>
        <section className="eb-focus" aria-label="Review priorities">
          <h3>Review priorities</h3>
          {atlas.due > 0 && <p><b>{count(atlas.due)} due</b> today through the next seven days. Check these releases first in Atlas.</p>}
          {memoire.challenged > 0 && <p><b>{count(memoire.challenged)} contradicting links.</b> Compare the evidence before relying on these records.</p>}
          {atlas.undated > 0 && <p><b>{count(atlas.undated)} releases</b> have no review date. Check their review schedule.</p>}
          {!atlas.releases && <p>No current shareable releases with verified evidence.</p>}
          {atlas.releases > 0 && !linked && <p>Add a verified Atlas reference to a Memoire record to start tracking links.</p>}
          {atlas.releases > 0 && linked > 0 && !atlas.due && !atlas.undated && !memoire.challenged &&
            <p>No upcoming reviews or contradicting links in this snapshot.</p>}
        </section>
      </div>
    </div>
  </>;
}

function Brief({ report, session, failed }: { report: Dashboard; session: AnalyticsSession; failed: () => void }) {
  const [approved, allow] = useState(false);
  const [advice, show] = useState<Advice>();
  const [busy, wait] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);
  async function generate() {
    if (!approved || active.current) return;
    const request = new AbortController();
    active.current = request;
    allow(false);
    wait(true);
    show(undefined);
    try {
      const result = await explainMetrics(session, report, true, request.signal);
      if (!request.signal.aborted) show(result);
    } catch {
      if (!request.signal.aborted) failed();
    } finally {
      active.current = null;
      if (!request.signal.aborted) wait(false);
    }
  }
  return <details className="eb-ai" onToggle={e => { if (!e.currentTarget.open) allow(false); }}>
    <summary>Ask Copilot for a next step</summary>
    <p>Groq will receive these aggregate counts, including shared Atlas release totals. No member names, IDs or document content.</p>
    <pre>{JSON.stringify(summary(report), null, 2)}</pre>
    <label><input type="checkbox" checked={approved} disabled={busy} onChange={e => allow(e.target.checked)} />
      Share these counts once with Groq</label>
    <button type="button" disabled={!approved || busy} onClick={() => void generate()}>
      {busy ? 'Generating…' : 'Generate suggestion'}</button>
    {advice && <p role="status"><strong>AI suggestion · {advice.metric}</strong> {advice.suggestion} Verify before use.</p>}
  </details>;
}

export function Analytics({ host, token, home, spaces, back }: Props) {
  const [workspaceId, select] = useState(spaces[0].id);
  const [scope, view] = useState<Scope>('personal');
  const [days, period] = useState<Period>(7);
  const [revision, refresh] = useState(0);
  const [result, set] = useState<{ report: Dashboard; time: string; key: string }>();
  const [error, fail] = useState(false);
  const key = JSON.stringify([host, home.active, workspaceId, home.revision, days, scope, revision]);
  const canTeam = home.role !== 'member' && home.features.includes('teamAnalytics');
  useEffect(() => {
    const request = new AbortController();
    set(undefined);
    fail(false);
    void loadAnalytics({ host, token }, { workspaceId, days, scope, revision: home.revision }, request.signal)
      .then(report => {
        if (!request.signal.aborted) set({ key, report, time: new Date().toISOString().slice(11, 19) });
      }).catch(() => { if (!request.signal.aborted) fail(true); });
    return () => request.abort();
  }, [host, token, workspaceId, days, scope, home.revision, key]);
  return <div className="enx-bi">
    <div className="eb-row">
      <button type="button" onClick={back}>← Home</button>
      <strong>{home.organization}</strong>
      <button type="button" onClick={() => refresh(n => n + 1)}>Refresh data</button>
    </div>
    <div className="eb-controls">
      <select value={workspaceId} aria-label="Analytics workspace" onChange={e => select(e.target.value)}>
        {spaces.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <ChoiceGroup label="Activity scope">
        <button type="button" aria-pressed={scope === 'personal'} onClick={() => view('personal')}>My activity</button>
        {canTeam && <button type="button" aria-pressed={scope === 'team'} onClick={() => view('team')}>Workspace totals</button>}
      </ChoiceGroup>
      <ChoiceGroup label="Reporting period">
        {([7, 30, 90] as const).map(value => <button type="button" key={value}
          aria-pressed={days === value} onClick={() => period(value)}>{value}d</button>)}
      </ChoiceGroup>
    </div>
    {error ? <p role="alert">Could not verify this snapshot. Refresh data or reopen Enexia Home to check access.</p>
      : result?.key !== key ? <p role="status">Checking both applications…</p>
      : <div key={key}>
        <p>Updated {result.report.asOf} at {result.time} UTC · Manual refresh · Atlas totals cover this workspace.
          {' '}{scope === 'personal' ? 'Your links and workflows only.' : 'Totals across active, connected members.'}</p>
        {home.features.includes("activity") && <Notifications report={result.report} session={{ host, token }} />}
        <Goals report={result.report} session={{ host, token }} editable={home.role !== "auditor" && (scope === "personal" || home.role === "owner" || home.role === "admin")} />
        <Snapshot report={result.report} />
        {result.report.canBrief && <Brief report={result.report} session={{ host, token }}
          failed={() => { set(undefined); fail(true); }} />}
        <details><summary>How these figures are counted</summary>
          <p>Atlas counts current published, verified and shareable releases with evidence. Memoire counts distinct
            saved record references per person. Links and watches can outlive a source version.</p>
          <p>Daily additions include items later removed. Approval and cancellation counts are decisions, not watch counts.
            Today is partial. A dash means insufficient history or no denominator. Values use UTC.</p>
        </details>
      </div>}
  </div>;
}
