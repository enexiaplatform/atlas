import { useState } from "react";
import { Field } from "./editor";
import { comparisonCsv } from "./comparison-model.mjs";
import {
  buildReport,
  citationKey,
  reportMarkdown,
  sections,
  type Report,
} from "./report-model.mjs";
import { downloadSnapshot, useSnapshotCheck } from "./snapshot-export";

export const blankReport = (): Report => ({
  title: "",
  objective: "",
  scope: "",
  date: "",
  audience: "",
  summary: "",
  findings: "",
  gaps: "",
  recommendations: "",
  assets: [],
  comparison: [],
  citations: [],
});

type Preview = ReturnType<typeof buildReport>;
const inputFields = [
  ["title", "Report title"],
  ["objective", "Research objective"],
  ["scope", "Research scope"],
  ["date", "Research date"],
  ["audience", "Audience"],
] as const;
const notes = [
  ["summary", "Executive summary"],
  ["findings", "Key findings"],
  ["gaps", "Data gaps and limitations"],
  ["recommendations", "Strategic recommendations"],
] as const;

export function ReportBuilder({
  base,
  report,
  change,
  browse,
  attached,
  attachToDecision,
}: {
  base: string;
  report: Report;
  change: (report: Report) => void;
  browse: (page: string) => void;
  attached: boolean;
  attachToDecision: () => void;
}) {
  const [approved, setApproved] = useState(false);
  const [preview, setPreview] = useState<{
    draft: Report;
    snapshot: Preview;
  }>();
  const validation = useSnapshotCheck(base, report);
  const snapshot =
    preview?.draft === report && !validation.error
      ? preview.snapshot
      : undefined;

  function checked(action: (value: Preview) => void) {
    if (!report.title.trim()) return;
    validation.check(
      [...report.assets, ...report.comparison],
      report.citations,
      () => {
        action(
          buildReport(
            report,
            base.split("/").at(-1)!,
            new Date().toISOString(),
          ),
        );
      },
    );
  }
  const save = (format: "md" | "json" | "csv") => {
    if (!snapshot || !approved) return;
    checked((value) => {
      if (format === "md")
        downloadSnapshot(
          reportMarkdown(value),
          "text/markdown;charset=utf-8",
          "atlas-competitive-report.md",
        );
      if (format === "json")
        downloadSnapshot(
          JSON.stringify(value, null, 2),
          "application/json",
          "atlas-competitive-report.json",
        );
      if (format === "csv")
        downloadSnapshot(
          comparisonCsv(report.comparison),
          "text/csv;charset=utf-8",
          "atlas-comparison.csv",
        );
    });
  };
  return (
    <section className="report-workspace">
      <div className="pagehead report-compose">
        <div>
          <h1>Competitive intelligence report</h1>
          <p>
            Workspace draft · available until you leave this workspace or reload
          </p>
        </div>
      </div>
      <div className="panel reader report-compose">
        <div className="report-fields">
          {inputFields.map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                type={key === "date" ? "date" : "text"}
                value={report[key]}
                maxLength={240}
                onChange={(event) =>
                  change({ ...report, [key]: event.target.value })
                }
              />
            </Field>
          ))}
        </div>
        <div className="options">
          <button onClick={() => browse("Intelligence database")}>
            Select records and comparison
          </button>
          <button onClick={() => browse("Knowledge assistant")}>
            Select evidence
          </button>
        </div>
        <details open>
          <summary>Selected sources</summary>
          {!report.assets.length &&
            !report.comparison.length &&
            !report.citations.length && <p>No sources selected.</p>}
          {report.assets.map((a) => (
            <div className="row" key={a.id}>
              <span>
                {a.title} · v{a.version}
              </span>
              <button
                aria-label={"Remove record " + a.title}
                onClick={() =>
                  change({
                    ...report,
                    assets: report.assets.filter((x) => x.id !== a.id),
                  })
                }
              >
                Remove
              </button>
            </div>
          ))}
          {report.comparison.length > 0 && (
            <div className="row">
              <span>
                Comparison ·{" "}
                {report.comparison
                  .map((a) => a.title + " v" + a.version)
                  .join(" / ")}
              </span>
              <button onClick={() => change({ ...report, comparison: [] })}>
                Remove comparison
              </button>
            </div>
          )}
          {report.citations.map((c) => (
            <div className="row" key={citationKey(c)}>
              <span>
                {c.title} · {c.source} · v{c.version}
              </span>
              <button
                aria-label={"Remove citation " + c.source}
                onClick={() =>
                  change({
                    ...report,
                    citations: report.citations.filter(
                      (x) => citationKey(x) !== citationKey(c),
                    ),
                  })
                }
              >
                Remove
              </button>
            </div>
          ))}
        </details>
        <div className="report-fields">
          {notes.map(([key, label]) => (
            <Field key={key} label={label}>
              <textarea
                rows={3}
                maxLength={6000}
                value={report[key]}
                onChange={(event) =>
                  change({ ...report, [key]: event.target.value })
                }
              />
            </Field>
          ))}
        </div>
        <div className="options">
          <button
            className="primary"
            disabled={!report.title.trim() || validation.busy}
            onClick={() =>
              checked((value) => setPreview({ draft: report, snapshot: value }))
            }
          >
            {validation.busy ? "Checking sources…" : "Preview report"}
          </button>
          <label>
            <input
              type="checkbox"
              checked={approved}
              disabled={validation.busy}
              onChange={(event) => setApproved(event.target.checked)}
            />{" "}
            I am authorized to share this snapshot
          </label>
        </div>
        {validation.error && <p role="alert">{validation.error}</p>}
        <div className="options">
          <button
            disabled={!snapshot || !approved || validation.busy}
            onClick={() => save("md")}
          >
            Export Markdown
          </button>
          <button
            disabled={!report.title.trim() || validation.busy}
            onClick={() => checked(attachToDecision)}
          >
            {attached
              ? "Replace decision sources"
              : "Use report in decision brief"}
          </button>
          {attached && (
            <small>
              Replacing the linked report resets evidence stances and action
              references.
            </small>
          )}
          <button
            disabled={!snapshot || !approved || validation.busy}
            onClick={() => save("json")}
          >
            Export report JSON
          </button>
          <button
            disabled={
              !snapshot ||
              !approved ||
              !report.comparison.length ||
              validation.busy
            }
            onClick={() => save("csv")}
          >
            Export matrix CSV
          </button>
          <button
            disabled={!snapshot || !approved || validation.busy}
            onClick={() => checked(() => window.print())}
          >
            Print report
          </button>
        </div>
      </div>
      {snapshot && <ReportPreview value={snapshot} printable={approved} />}
    </section>
  );
}

function ReportPreview({
  value: r,
  printable,
}: {
  value: Preview;
  printable: boolean;
}) {
  const sources = r.records.map((a) => (
    <li key={a.assetId}>
      {a.title} · {a.assetId} · v{a.recordVersion} · {a.recordVerification}
    </li>
  ));
  const absent = <p>Not recorded</p>;
  const content = [
    <p>Analyst interpretation · {r.summary || "Not recorded"}</p>,
    <>
      <p>Objective · {r.objective || "Not recorded"}</p>
      <p>Scope · {r.scope || "Not recorded"}</p>
      {r.marketSizing.map((m) => (
        <div key={m.assetId}>
          <p>
            <strong>Recorded sizing estimate: {m.title}</strong> (v{m.version},{" "}
            {m.verification}, {m.date}, {m.unit})
          </p>
          <p>{m.values.map((v) => v.label + " " + v.input).join(" | ")}</p>
          <p>Methodology: {m.methodology}</p>
          <p>Assumptions: {m.assumptions}</p>
          <p>Sources: {m.sources}</p>
        </div>
      ))}
    </>,
    sources.length ? <ul>{sources}</ul> : absent,
    r.comparison.rows.length ? (
      <div
        className="tablewrap report-matrix"
        role="region"
        aria-label="Scrollable comparison matrix"
        tabIndex={0}
      >
        <table aria-label="Report comparison matrix">
          <thead>
            <tr>
              <th scope="col">Field</th>
              {r.comparison.assetIds.map((id) => (
                <th key={id} scope="col">
                  {r.records.find((a) => a.assetId === id)?.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.comparison.rows.map((row) => (
              <tr key={row.field}>
                <th scope="row">{row.field}</th>
                {row.values.map((v, i) => (
                  <td key={r.comparison.assetIds[i]}>{v || "Not recorded"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      absent
    ),
    r.pricing.length ? (
      <ul>
        {r.pricing.map((p) => (
          <li key={p.assetId + ":" + p.field}>
            {p.field} · {p.value} ·{" "}
            {r.records.find((a) => a.assetId === p.assetId)?.title} v
            {p.recordVersion}
          </li>
        ))}
      </ul>
    ) : (
      absent
    ),
    <p>Analyst interpretation · {r.findings || "Not recorded"}</p>,
    r.citations.length ? (
      <ul>
        {r.citations.map((c) => (
          <li key={c.assetId + ":" + c.sourceId}>
            <strong>
              {c.kind} · {c.claim}
            </strong>
            <p>{c.excerpt}</p>
            <small>
              {c.source} · v{c.recordVersion} · Record: {c.recordVerification}
            </small>
          </li>
        ))}
      </ul>
    ) : (
      absent
    ),
    <p>{r.gaps || "Not recorded"}</p>,
    <p>Analyst recommendation · {r.recommendations || "Not recorded"}</p>,
    sources.length || r.citations.length ? (
      <ul>
        {sources}
        {r.citations.map((c) => (
          <li key={c.assetId + ":" + c.sourceId}>
            {c.source} · Asset {c.assetId} · Source {c.sourceId} · v
            {c.recordVersion} · {c.recordVerification}
          </li>
        ))}
      </ul>
    ) : (
      absent
    ),
  ];
  return (
    <article
      className={
        "panel reader report-preview" + (printable ? " report-printable" : "")
      }
    >
      <h2>{r.title}</h2>
      <p>
        {r.audience || "Audience not recorded"} ·{" "}
        {r.date || "Date not recorded"}
      </p>
      <p className="notice">{r.notice}</p>
      {sections.map((name, i) => (
        <section key={name}>
          <h3>{name}</h3>
          {content[i]}
        </section>
      ))}
    </article>
  );
}
