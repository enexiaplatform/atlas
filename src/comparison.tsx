import { useState } from "react";
import type { Asset } from "./data";
import { comparisonModel, comparisonCsv } from "./comparison-model.mjs";

export function Comparison({ items, open, clear }: {
  items: Asset[];
  open: (id: string) => void;
  clear: () => void;
}) {
  const [differencesOnly, setDifferencesOnly] = useState(false);
  const model = comparisonModel(items);
  const rows = model.rows.filter(r => !differencesOnly || r.kind !== "same");
  function download(content: string, type: string, filename: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="panel reader">
      <div className="panelhead">
        <h2>Record comparison</h2>
        <div>
          <button onClick={() => download(JSON.stringify(items, null, 2), "application/json", "atlas-selected-records.json")}>Export selected</button>{" "}
          <button onClick={() => download(comparisonCsv(items), "text/csv;charset=utf-8", "atlas-comparison.csv")}>Export comparison CSV</button>{" "}
          <button onClick={clear}>Clear selection</button>
        </div>
      </div>
      <p className="notice">Selected record snapshots only. Field coverage is not evidence verification. Exports may contain workspace information; share only when authorized.</p>
      <p>{model.different} differing fields · {model.missing} fields with missing values</p>
      <div className="tablewrap">
        <table aria-label="Field coverage">
          <thead><tr><th>Record</th><th>Fields recorded</th><th>Verification</th></tr></thead>
          <tbody>{model.coverage.map((c, i) => <tr key={c.id}><th>{c.title}</th><td>{c.recorded}/{c.total}</td><td>{items[i].verification_status}</td></tr>)}</tbody>
        </table>
      </div>
      <label><input type="checkbox" checked={differencesOnly} onChange={e => setDifferencesOnly(e.target.checked)} /> Show differences and missing fields only</label>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Field</th>{items.map(a => <th key={a.id}><button className="link" onClick={() => open(a.id)}>{a.title}</button></th>)}</tr></thead>
          <tbody>
            <tr><th>Authority</th>{items.map(a => <td key={a.id}>{a.verification_status} · v{a.version}</td>)}</tr>
            {rows.map(r => <tr key={r.field}><th>{r.field}<small> · {r.kind === "missing" ? "Missing" : r.kind === "different" ? "Different" : "Same"}</small></th>{items.map((a,i) => <td key={a.id}>{r.values[i] || "Not recorded"}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {!rows.length && <p>No matching structured fields.</p>}
      <p><small>CSV includes the complete selected comparison, including fields hidden by this filter. Empty CSV cells indicate missing data.</small></p>
    </section>
  );
}
