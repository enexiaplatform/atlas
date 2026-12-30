import { useEffect, useRef, useState } from 'react';
import { candidates, topics, type Answer, type Mode, type Topic } from '../../enexia/copilot.mjs';
import type { Report, Signal } from '../../enexia/insights.mjs';
import type { LinkScope } from './entities';
import { ReviewAgent } from './ReviewAgent';
import { askCopilot } from './insights';
import './copilot.css';

const titles = { brief: 'Priority brief', risks: 'Evidence gaps', deadlines: 'Review dates' };
const steps: Record<Signal, string> = {
  mixed: 'Compare both positions before using this record.',
  challenged: 'Verify the contradiction against the original record.',
  changed: 'Reopen the original in Memoire and check whether the link still applies.',
  due: 'Review the supporting evidence before its deadline.',
  context: 'Look for direct support before drawing a conclusion.',
  supported: 'Check that the linked evidence still applies.',
};

function brief(report: Report, answer: Answer) {
  return answer.items.map(({ record, comment }) => {
    const row = report.records[record];
    const subject = (row.label ?? 'Unavailable record') + ' · ' + row.kind;
    const citations = row.evidence.map(({ source, relation }) => {
      const doc = report.sources[source];
      return doc.title + ' · v' + doc.version + ' · ' + relation + (doc.reviewDate ? ' · ' + doc.reviewDate : '');
    });
    return { record, subject, comment, step: steps[row.signal], citations };
  });
}

type Props = { agents?: boolean; scope: LinkScope; report: Report; mode: Mode; unavailable: () => void };

export function Copilot({ agents, scope, report, mode, unavailable }: Props) {
  const pending = useRef<AbortController | null>(null);
  const [topic, setTopic] = useState<Topic>('brief');
  const [question, ask] = useState('');
  const [consent, allow] = useState(false);
  const [busy, wait] = useState(false);
  const [answer, show] = useState<Answer>();
  const [acting, setActing] = useState(false);
  const [preview, review] = useState(false);
  const [notice, say] = useState('');
  const count = candidates(report, topic).length;
  const rows = answer ? brief(report, answer) : [];
  const draft = rows.map(row => [row.subject, row.step, row.comment && 'AI suggestion · ' + row.comment,
    ...row.citations].filter(Boolean).join('\n')).join('\n\n');

  useEffect(() => () => { pending.current?.abort(); }, []);

  function reset() {
    show(undefined);
    allow(false);
    review(false);
    say('');
  }

  async function run(external: boolean) {
    if (pending.current || (external && (mode !== 'groq' || !consent))) return;
    const controller = new AbortController();
    pending.current = controller;
    reset();
    wait(true);
    try {
      const result = await askCopilot(scope, report, {
        topic, mode: external ? 'groq' : 'local', consent: external, question: external ? question.trim() : '',
      }, controller.signal);
      if (!controller.signal.aborted) show(result);
    } catch {
      if (!controller.signal.aborted) unavailable();
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) wait(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(draft);
      review(false);
      say('Draft copied. No records changed.');
    } catch {
      say('Clipboard unavailable. Select the draft to copy it manually.');
    }
  }

  return <div className="enx-copilot" role="region" aria-label="Enexia Copilot">
    <strong>Enexia Copilot</strong>
    <p>Prioritize up to five records using your links and review dates. Source content stays in its app.</p>
    <div className="ec-actions" role="group" aria-label="Choose focus">
      {topics.map(key => <button type="button" key={key} aria-pressed={key === topic} disabled={busy || acting}
        onClick={() => { reset(); setTopic(key); }}>{titles[key]}</button>)}
    </div>
    {!count ? <p role="status">No matching links in this review.</p> : <>
      <button type="button" className="el-primary" disabled={busy || acting} onClick={() => void run(false)}>
        Create local brief
      </button>
      {mode === 'groq' && <details onToggle={event => { if (!event.currentTarget.open) allow(false); }}>
        <summary>Ask AI about these links</summary>
        <p>Groq will receive your question and link metadata for {count} records including types, signals,
          relationships, counts and dates. Names and titles are excluded. Keep private details out of your question.</p>
        <label>Question
          <input type="text" autoComplete="off" maxLength={240} value={question} disabled={busy || acting}
            placeholder="Which items need a second opinion?"
            onChange={event => { reset(); ask(event.target.value); }} />
        </label>
        <label className="ec-check"><input type="checkbox" checked={consent} disabled={busy || acting}
          onChange={event => allow(event.target.checked)} />Share once with Groq</label>
        <button type="button" disabled={busy || acting || !consent || question.trim().length < 3}
          onClick={() => void run(true)}>Ask Copilot</button>
      </details>}
    </>}
    {agents && !busy && <ReviewAgent scope={scope} report={report} answer={answer}
      busy={acting} setBusy={setActing} unavailable={unavailable} />}
    {busy && <p role="status">Rechecking access and evidence…</p>}
    {answer && <div className="ec-result" aria-live="polite">
      <strong>{answer.mode === 'groq' ? 'AI suggestions · verify before use' : 'Local brief · no external AI'}</strong>
      <ol>{rows.map(row => <li key={row.record}>
        <strong>{row.subject}</strong>
        <p>{row.step}</p>
        {row.comment && <p className="ec-note">{row.comment}</p>}
        {row.citations.map((citation, index) => <small key={index}>{citation}</small>)}
      </li>)}</ol>
      {preview ? <>
        <p>Review before copying. This draft includes record names and document titles.</p>
        <textarea readOnly aria-label="Follow-up draft" rows={6} value={draft} />
        <div className="ec-actions">
          <button type="button" onClick={() => { review(false); say(''); }}>Cancel copy</button>
          <button type="button" className="el-primary" onClick={() => void copy()}>Confirm copy</button>
        </div>
      </> : <button type="button" onClick={() => { say(''); review(true); }}>Review follow-up draft</button>}
      {notice && <p role="status">{notice}</p>}
    </div>}
  </div>;
}
