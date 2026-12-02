import { useState } from "react";
import { evidenceSummary, selectedEvidence, evidencePack } from "./evidence-model.mjs";

export type Citation = {
  id: string;
  source_id: string;
  title: string;
  source: string;
  passage: string;
  claim: string;
  kind: string;
  version: number;
  verification_status: string;
};

export function EvidenceWorkbench({ citations, query, open }: {
  citations: Citation[];
  query: string;
  open: (id: string) => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [authorized, setAuthorized] = useState(false);
  const summary = evidenceSummary(citations);
  const chosen = selectedEvidence(citations, selected);
  function exportSelected() {
    if (!authorized || !chosen.length) return;
    const pack = evidencePack(chosen, query, new Date().toISOString());
    const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], {type: "application/json"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = "atlas-evidence-snapshot.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="panel reader">
    <h2>Cited passages</h2>
    {!citations.length ? <p>No supporting passage was found for this query.</p> : <>
      <p>{summary.total} excerpts · {summary.assets} records · {summary.verifiedRecords} excerpts from verified records</p>
      <p>Fact: {summary.counts.Fact} · Estimate: {summary.counts.Estimate} · Hypothesis: {summary.counts.Hypothesis} · Document: {summary.counts.Document} · Other: {summary.counts.Other}</p>
      <p className="notice">Source excerpts only, not independently verified claims. Select evidence you are authorized to export. No live publication or AI synthesis is performed.</p>
      <div className="options">
        <button onClick={() => setSelected(citations.map((_, i) => i))}>Select all excerpts</button>
        <button onClick={() => setSelected([])}>Clear excerpts</button>
        <span role="status">{chosen.length} selected</span>
      </div>
      <label><input type="checkbox" checked={authorized} onChange={e => setAuthorized(e.target.checked)} /> I am authorized to export selected excerpts</label>
      <div><button disabled={!authorized || !chosen.length} onClick={exportSelected}>Export evidence JSON</button></div>
      {citations.map((c, i) => <blockquote key={c.id + ":" + c.source_id + ":" + i}>
        <label><input type="checkbox" aria-label={"Select excerpt " + (i+1)} checked={selected.includes(i)} onChange={e => setSelected(old => e.target.checked ? [...old, i] : old.filter(x => x !== i))} /> Excerpt {i+1}</label>
        <b>{c.claim}</b>
        <p>{c.passage}</p>
        <button className="link" onClick={() => open(c.id)}>{c.source} · {c.title} · v{c.version}</button>
        <small>{c.kind} · Record: {c.verification_status}</small>
      </blockquote>)}
    </>}
  </section>;
}
