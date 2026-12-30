import { ChoiceGroup } from './Design';
import { useState } from 'react';
import type { Report, Signal } from '../../enexia/insights.mjs';
import './insights.css';

const guidance: Record<Signal, [string, string]> = {
  mixed: ['Conflicting links', 'Compare the supporting and contradicting links before relying on this record.'],
  challenged: ['Contradiction', 'Check the flagged claim against the original Memoire record.'],
  changed: ['Record unavailable', 'Review the original in Memoire and replace the link if the record changed.'],
  due: ['Review due soon', 'Recheck the supporting document by its review date, within the next seven days.'],
  context: ['Context only', 'Check whether this document provides direct support or just background.'],
  supported: ['Supporting link', 'Confirm the source still fits the decision you are making.'],
};
const verbs = { related: 'Related', supports: 'Supports', contradicts: 'Contradicts' };

export function InsightReview({ report, refresh }: { report: Report; refresh: () => void }) {
  const [focus, filter] = useState(false);
  const { records, sources } = report;
  const urgent = records.filter(row => row.signal !== 'supported');
  const visible = focus ? urgent : records;
  return <div className="enx-review" role="region" aria-label="Evidence review">
    <div className="er-top"><strong>Evidence review</strong>
      <button type="button" onClick={refresh}>Recheck</button></div>
    <p>Based on your links to this version and up to three recent related releases. Labels reflect your choices.</p>
    <dl>
      <div><dt>Records</dt><dd>{records.length}</dd></div>
      <div><dt>Documents</dt><dd>{sources.length}</dd></div>
      <div><dt>To check</dt><dd>{urgent.length}</dd></div>
    </dl>
    {records.length > 0 && <ChoiceGroup label="Filter records">
      <button type="button" aria-pressed={!focus} onClick={() => filter(false)}>All records</button>
      <button type="button" aria-pressed={focus} onClick={() => filter(true)}>Needs review</button>
    </ChoiceGroup>}
    {!visible.length && <p role="status">{records.length ? 'No flagged links in this review.' : 'No current links.'}</p>}
    {visible.map((row, index) => <details key={row.kind + '-' + index} data-signal={row.signal}>
      <summary><span>{guidance[row.signal][0]}</span>
        <strong>{row.label ?? 'Changed or missing record'}</strong>
        <small>{row.kind === 'knowledge' ? 'Knowledge note' : row.kind}</small>
      </summary>
      <p>{guidance[row.signal][1]}</p>
      <ul>{row.evidence.map(item => {
        const doc = sources[item.source];
        return <li key={item.source + item.relation}>
          <strong>{verbs[item.relation]}</strong> · {doc.title} · v{doc.version}
          <small>{doc.evidenceCount} evidence {doc.evidenceCount === 1 ? 'item' : 'items'}
            {doc.reviewDate ? ' · Review by ' + doc.reviewDate : ' · No review date'}</small>
        </li>;
      })}</ul>
    </details>)}
    <p>Checked {report.asOf} UTC · Read only</p>
  </div>;
}
