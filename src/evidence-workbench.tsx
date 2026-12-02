import { downloadSnapshot, useSnapshotCheck } from "./snapshot-export";
import { useState } from "react";
import {
  evidenceSummary,
  selectedEvidence,
  evidencePack,
} from "./evidence-model.mjs";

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

export function EvidenceWorkbench({
  base,
  citations,
  query,
  open,
  addEvidence,
}: {
  base: string;
  addEvidence: (items: Citation[]) => void;
  citations: Citation[];
  query: string;
  open: (id: string) => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [authorized, setAuthorized] = useState(false);
  const summary = evidenceSummary(citations);
  const chosen = selectedEvidence(citations, selected);
  const validation = useSnapshotCheck(base, selected);
  function exportSelected() {
    if (!authorized || !chosen.length) return;
    validation.check([], chosen, () => {
      const pack = evidencePack(chosen, query, new Date().toISOString());
      downloadSnapshot(
        JSON.stringify(pack, null, 2),
        "application/json",
        "atlas-evidence-snapshot.json",
      );
    });
  }
  return (
    <section className="panel reader">
      <h2>Cited passages</h2>
      {!citations.length ? (
        <p>No supporting passage was found for this query.</p>
      ) : (
        <>
          <p>
            {summary.total} excerpts · {summary.assets} records ·{" "}
            {summary.verifiedRecords} excerpts from verified records
          </p>
          <p>
            Fact: {summary.counts.Fact} · Estimate: {summary.counts.Estimate} ·
            Hypothesis: {summary.counts.Hypothesis} · Document:{" "}
            {summary.counts.Document} · Other: {summary.counts.Other}
          </p>
          <p className="notice">
            Source excerpts only, not independently verified claims. Select
            evidence you are authorized to export. No live publication or AI
            synthesis is performed.
          </p>
          <div className="options">
            <button onClick={() => setSelected(citations.map((_, i) => i))}>
              Select all excerpts
            </button>
            <button onClick={() => setSelected([])}>Clear excerpts</button>
            <span role="status">{chosen.length} selected</span>
          </div>
          <label>
            <input
              type="checkbox"
              disabled={validation.busy}
              checked={authorized}
              onChange={(e) => setAuthorized(e.target.checked)}
            />{" "}
            I am authorized to export selected excerpts
          </label>
          <div className="options">
            <button
              disabled={!authorized || !chosen.length || validation.busy}
              onClick={exportSelected}
            >
              Export evidence JSON
            </button>
            <button
              disabled={!chosen.length || validation.busy}
              onClick={() =>
                validation.check([], chosen, () => addEvidence(chosen))
              }
            >
              Add evidence to report
            </button>
          </div>
          {validation.error && <p role="alert">{validation.error}</p>}
          {citations.map((c, i) => (
            <blockquote key={c.id + ":" + c.source_id + ":" + i}>
              <label>
                <input
                  type="checkbox"
                  aria-label={"Select excerpt " + (i + 1)}
                  checked={selected.includes(i)}
                  onChange={(e) =>
                    setSelected((old) =>
                      e.target.checked
                        ? [...old, i]
                        : old.filter((x) => x !== i),
                    )
                  }
                />{" "}
                Excerpt {i + 1}
              </label>
              <b>{c.claim}</b>
              <p>{c.passage}</p>
              <button className="link" onClick={() => open(c.id)}>
                {c.source} · {c.title} · v{c.version}
              </button>
              <small>
                {c.kind} · Record: {c.verification_status}
              </small>
            </blockquote>
          ))}
        </>
      )}
    </section>
  );
}
