import { useState, type ReactNode } from "react";
import { Field } from "./editor";
import { useSnapshotCheck, downloadSnapshot } from "./snapshot-export";
import { type Report, buildReport } from "./report-model.mjs";
import {
  buildDecision,
  decisionBlocks,
  decisionMarkdown,
  decisionProblems,
  decisionSections,
  evidenceRef,
  proposedActionPlan,
  scoreMatrix,
  type Action,
  type Criterion,
  type Decision,
  type Option,
} from "./decision-model.mjs";

export const blankDecision = (): Decision => ({
  question: "",
  objective: "",
  context: "",
  assumptions: "",
  risks: "",
  recommendation: "",
  success: "",
  reviewDate: "",
  weighted: false,
  options: [],
  criteria: [],
  actions: [],
  stances: {},
  report: null,
});
export function linkDecisionReport(
  draft: Decision,
  report: Report | null,
): Decision {
  return {
    ...draft,
    report,
    stances: {},
    actions: draft.actions.map((a) => ({ ...a, evidenceRefs: [] })),
  };
}
const fields = [
  ["objective", "Decision objective"],
  ["context", "Business context"],
  ["assumptions", "Assumptions and uncertainties"],
  ["risks", "Risks and trade-offs"],
  ["recommendation", "Analyst recommendation"],
  ["success", "Success criteria"],
] as const;
const scoreStatus: Record<string, string> = {
  disabled: "Weighted scoring is off.",
  incomplete: "Scoring incomplete. Totals are withheld.",
  "invalid-weights":
    "Weights must be whole numbers from 0 to 100 and total 100%.",
  complete: "Scores reflect the analyst’s inputs.",
};
type Snapshot = ReturnType<typeof buildDecision>;
const recordIds = (report: Report | null) => [
  ...(report?.assets ?? []),
  ...(report?.comparison ?? []),
];
const newOption = (): Option => ({
  id: crypto.randomUUID(),
  label: "",
  intent: "",
  outcome: "",
  tradeoffs: "",
  scores: {},
});
const newCriterion = (): Criterion => ({
  id: crypto.randomUUID(),
  label: "",
  weight: "",
});
const newAction = (): Action => ({
  id: crypto.randomUUID(),
  title: "",
  rationale: "",
  optionId: "",
  evidenceRefs: [],
  owner: "",
  due: "",
  outcome: "",
  metric: "",
});
const changeItem = <T extends { id: string }>(
  items: T[],
  id: string,
  patch: Partial<T>,
) => items.map((item) => (item.id === id ? { ...item, ...patch } : item));

export function DecisionBrief({
  base,
  draft,
  change,
  browse,
}: {
  base: string;
  draft: Decision;
  change: (draft: Decision) => void;
  browse: () => void;
}) {
  const [approved, setApproved] = useState(false);
  const [preview, setPreview] = useState<{
    draft: Decision;
    value: Snapshot;
  }>();
  const validation = useSnapshotCheck(base, draft);
  const snapshot =
    preview?.draft === draft && !validation.error ? preview.value : undefined;
  const scoring = scoreMatrix(draft.options, draft.criteria, draft.weighted);
  const problems = decisionProblems(draft);
  const sourceReport = draft.report
    ? buildReport(draft.report, base.split("/").at(-1)!, "")
    : null;
  const sources = sourceReport?.citations || [];
  const canReview = !problems.length && !validation.busy;

  function checked(done: (value: Snapshot) => void) {
    if (!canReview) return;
    validation.check(
      recordIds(draft.report),
      draft.report?.citations || [],
      () => {
        done(
          buildDecision(
            draft,
            base.split("/").at(-1)!,
            new Date().toISOString(),
          ),
        );
      },
    );
  }
  function exportBrief(format: "json" | "md" | "actions" | "print") {
    if (!approved || !snapshot) return;
    checked((value) => {
      if (format === "print") window.print();
      else if (format === "md")
        downloadSnapshot(
          decisionMarkdown(value),
          "text/markdown;charset=utf-8",
          "atlas-decision-brief.md",
        );
      else if (format === "json")
        downloadSnapshot(
          JSON.stringify(value, null, 2),
          "application/json",
          "atlas-decision-draft.json",
        );
      else
        downloadSnapshot(
          JSON.stringify(proposedActionPlan(value), null, 2),
          "application/json",
          "atlas-proposed-action-plan.json",
        );
    });
  }
  function removeOption(id: string) {
    change({
      ...draft,
      options: draft.options.filter((a) => a.id !== id),
      actions: draft.actions.map((a) =>
        a.optionId === id ? { ...a, optionId: "" } : a,
      ),
    });
  }
  const setAction = (id: string, patch: Partial<Action>) =>
    change({ ...draft, actions: changeItem(draft.actions, id, patch) });
  return (
    <section className="report-workspace">
      <div className="pagehead report-compose">
        <div>
          <h1>Decision brief</h1>
          <p>
            Proposed · Draft clears when you reload, sign out or switch
            workspaces.
          </p>
        </div>
      </div>
      <div className="report-compose">
        <section className="panel reader">
          <h2>Decision context</h2>
          <Field label="Decision question">
            <input
              maxLength={500}
              value={draft.question}
              onChange={(e) => change({ ...draft, question: e.target.value })}
            />
          </Field>
          <div className="report-fields">
            {fields.slice(0, 2).map(([key, label]) => (
              <Field label={label} key={key}>
                <textarea
                  rows={3}
                  value={draft[key]}
                  maxLength={2000}
                  onChange={(e) => change({ ...draft, [key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        </section>
        <section className="panel reader">
          <h2>Options and criteria</h2>
          <div className="decision-options">
            {draft.options.map((o, i) => (
              <fieldset key={o.id}>
                <legend>Option {i + 1}</legend>
                {(
                  [
                    ["label", "Option name"],
                    ["intent", "Approach"],
                    ["outcome", "Expected consequence"],
                    ["tradeoffs", "Trade-offs"],
                  ] as const
                ).map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      aria-label={label + " " + (i + 1)}
                      value={o[key]}
                      maxLength={1000}
                      onChange={(e) =>
                        change({
                          ...draft,
                          options: changeItem(draft.options, o.id, {
                            [key]: e.target.value,
                          }),
                        })
                      }
                    />
                  </Field>
                ))}
                <button onClick={() => removeOption(o.id)}>
                  Remove option {i + 1}
                </button>
              </fieldset>
            ))}
          </div>
          <button
            disabled={draft.options.length >= 10}
            onClick={() =>
              change({ ...draft, options: [...draft.options, newOption()] })
            }
          >
            Add option
          </button>
          <div className="options decision-scoring">
            <label>
              <input
                type="checkbox"
                checked={draft.weighted}
                onChange={(e) =>
                  change({ ...draft, weighted: e.target.checked })
                }
              />{" "}
              Enable weighted scoring
            </label>
            <span role="status">{scoreStatus[scoring.status]}</span>
          </div>
          <div
            className="tablewrap"
            role="region"
            aria-label="Scrollable decision criteria"
            tabIndex={0}
          >
            <table aria-label="Decision criteria matrix">
              <thead>
                <tr>
                  <th scope="col">Criterion</th>
                  {draft.weighted && <th scope="col">Weight %</th>}
                  {draft.options.map((o, i) => (
                    <th scope="col" key={o.id}>
                      {o.label || "Option " + (i + 1)}
                    </th>
                  ))}
                  <th scope="col">Manage</th>
                </tr>
              </thead>
              <tbody>
                {draft.criteria.map((c, i) => (
                  <tr key={c.id}>
                    <td>
                      <input
                        aria-label={"Criterion " + (i + 1)}
                        value={c.label}
                        maxLength={160}
                        onChange={(e) =>
                          change({
                            ...draft,
                            criteria: changeItem(draft.criteria, c.id, {
                              label: e.target.value,
                            }),
                          })
                        }
                      />
                    </td>
                    {draft.weighted && (
                      <td>
                        <input
                          aria-label={"Weight " + (i + 1)}
                          inputMode="numeric"
                          value={c.weight}
                          maxLength={4}
                          onChange={(e) =>
                            change({
                              ...draft,
                              criteria: changeItem(draft.criteria, c.id, {
                                weight: e.target.value,
                              }),
                            })
                          }
                        />
                      </td>
                    )}
                    {draft.options.map((o, j) => (
                      <td key={o.id}>
                        {draft.weighted ? (
                          <select
                            aria-label={
                              "Score for criterion " +
                              (i + 1) +
                              " option " +
                              (j + 1)
                            }
                            value={o.scores[c.id] || ""}
                            onChange={(e) =>
                              change({
                                ...draft,
                                options: changeItem(draft.options, o.id, {
                                  scores: {
                                    ...o.scores,
                                    [c.id]: e.target.value,
                                  },
                                }),
                              })
                            }
                          >
                            <option value="">Unspecified</option>
                            {[0, 1, 2, 3, 4, 5].map((score) => (
                              <option key={score}>{score}</option>
                            ))}
                          </select>
                        ) : (
                          "Unscored"
                        )}
                      </td>
                    ))}
                    <td>
                      <button
                        aria-label={"Remove criterion " + (i + 1)}
                        onClick={() =>
                          change({
                            ...draft,
                            criteria: draft.criteria.filter(
                              (x) => x.id !== c.id,
                            ),
                          })
                        }
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            disabled={draft.criteria.length >= 12}
            onClick={() =>
              change({
                ...draft,
                criteria: [...draft.criteria, newCriterion()],
              })
            }
          >
            Add criterion
          </button>
        </section>
        <section className="panel reader">
          <h2>Evidence and intelligence</h2>
          <button onClick={browse}>Open report builder</button>{" "}
          {sourceReport && (
            <button onClick={() => change(linkDecisionReport(draft, null))}>
              Remove linked report
            </button>
          )}
          {sourceReport ? (
            <p>
              {sourceReport.title} / {sourceReport.records.length} records /{" "}
              {sourceReport.comparison.assetIds.length} compared /{" "}
              {sourceReport.marketSizing.length} sizing estimates
            </p>
          ) : (
            <p>
              Use the Report Builder to attach selected records, comparisons and
              excerpts.
            </p>
          )}
          {!sources.length && <p>No evidence excerpts are attached.</p>}
          {sources.map((c, i) => {
            const ref = evidenceRef(c);
            return (
              <div className="decision-evidence" key={ref}>
                <div>
                  <strong>{c.claim}</strong>
                  <p>{c.excerpt}</p>
                  <small>
                    {c.kind} / {c.source} / v{c.recordVersion} /{" "}
                    {c.recordVerification}
                  </small>
                </div>
                <Field label={"Evidence stance " + (i + 1)}>
                  <select
                    aria-label={"Evidence stance " + (i + 1)}
                    value={draft.stances[ref] || "unclassified"}
                    onChange={(e) =>
                      change({
                        ...draft,
                        stances: { ...draft.stances, [ref]: e.target.value },
                      })
                    }
                  >
                    <option value="unclassified">Unclassified</option>
                    <option value="supporting">Supporting</option>
                    <option value="conflicting">Conflicting</option>
                  </select>
                </Field>
              </div>
            );
          })}
        </section>
        <section className="panel reader">
          <h2>Analyst judgment</h2>
          <div className="report-fields">
            {fields.slice(2).map(([key, label]) => (
              <Field label={label} key={key}>
                <textarea
                  rows={3}
                  value={draft[key]}
                  maxLength={2000}
                  onChange={(e) => change({ ...draft, [key]: e.target.value })}
                />
              </Field>
            ))}
            <Field label="Review date">
              <input
                type="date"
                value={draft.reviewDate}
                onChange={(e) =>
                  change({ ...draft, reviewDate: e.target.value })
                }
              />
            </Field>
          </div>
        </section>
        <section className="panel reader">
          <h2>Proposed actions</h2>
          {!draft.actions.length && <p>No actions proposed.</p>}
          {draft.actions.map((a, i) => (
            <fieldset className="decision-action" key={a.id}>
              <legend>Action {i + 1}</legend>
              <div className="report-fields">
                {(
                  [
                    ["title", "Action title"],
                    ["rationale", "Action rationale"],
                    ["owner", "Proposed owner"],
                    ["due", "Proposed due date"],
                    ["outcome", "Expected outcome"],
                    ["metric", "Success metric"],
                  ] as const
                ).map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      aria-label={label + " " + (i + 1)}
                      type={key === "due" ? "date" : "text"}
                      value={a[key]}
                      maxLength={500}
                      onChange={(e) =>
                        setAction(a.id, { [key]: e.target.value })
                      }
                    />
                  </Field>
                ))}
                <Field label="Related option">
                  <select
                    aria-label={"Related option " + (i + 1)}
                    value={a.optionId}
                    onChange={(e) =>
                      setAction(a.id, { optionId: e.target.value })
                    }
                  >
                    <option value="">Unspecified</option>
                    {draft.options.map((o, j) => (
                      <option key={o.id} value={o.id}>
                        {o.label || "Option " + (j + 1)}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {sources.length > 0 && (
                <details>
                  <summary>Evidence for action {i + 1}</summary>
                  {sources.map((c, j) => {
                    const ref = evidenceRef(c);
                    return (
                      <label className="decision-ref" key={ref}>
                        <input
                          type="checkbox"
                          aria-label={
                            "Action " + (i + 1) + " evidence " + (j + 1)
                          }
                          checked={a.evidenceRefs.includes(ref)}
                          onChange={(e) =>
                            setAction(a.id, {
                              evidenceRefs: e.target.checked
                                ? [...a.evidenceRefs, ref]
                                : a.evidenceRefs.filter((x) => x !== ref),
                            })
                          }
                        />
                        {c.claim}
                      </label>
                    );
                  })}
                </details>
              )}
              <button
                onClick={() =>
                  change({
                    ...draft,
                    actions: draft.actions.filter((x) => x.id !== a.id),
                  })
                }
              >
                Remove action {i + 1}
              </button>
            </fieldset>
          ))}
          <button
            disabled={draft.actions.length >= 20}
            onClick={() =>
              change({ ...draft, actions: [...draft.actions, newAction()] })
            }
          >
            Add action
          </button>
        </section>
        <section className="panel reader">
          <h2>Review and export</h2>
          <p>
            Memoire handoff requires manual review and live account, opportunity
            and forecast context. Exported files stay local and cannot be
            revoked.
          </p>
          {!!problems.length && (
            <ul aria-label="Draft issues">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {validation.error && <p role="alert">{validation.error}</p>}
          <div className="options">
            <button
              className="primary"
              disabled={!canReview}
              onClick={() => checked((value) => setPreview({ draft, value }))}
            >
              {validation.busy ? "Checking sources…" : "Preview decision brief"}
            </button>
            <label>
              <input
                type="checkbox"
                disabled={validation.busy}
                checked={approved}
                onChange={(e) => setApproved(e.target.checked)}
              />{" "}
              I am authorized to export this decision brief
            </label>
          </div>
          <div className="options">
            {(
              [
                ["md", "Export decision Markdown"],
                ["json", "Export decision JSON"],
                ["actions", "Export proposed action plan"],
                ["print", "Print decision brief"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                disabled={
                  !approved ||
                  !snapshot ||
                  validation.busy ||
                  (key === "actions" && !draft.actions.length)
                }
                onClick={() => exportBrief(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      </div>
      {snapshot && <DecisionPreview value={snapshot} printable={approved} />}
    </section>
  );
}

function DecisionPreview({
  value,
  printable,
}: {
  value: Snapshot;
  printable: boolean;
}) {
  const blocks = decisionBlocks(value);
  const matrix: ReactNode = value.options.length > 0 &&
    value.criteria.length > 0 && (
      <div
        className="tablewrap report-matrix"
        role="region"
        aria-label="Scrollable decision comparison"
        tabIndex={0}
      >
        <table aria-label="Decision option comparison">
          <thead>
            <tr>
              <th scope="col">Criterion</th>
              {value.options.map((o) => (
                <th scope="col" key={o.id}>
                  {o.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {value.criteria.map((c) => (
              <tr key={c.id}>
                <th scope="row">
                  {c.label}
                  {value.weighted && " / " + (c.weight || "Unspecified") + "%"}
                </th>
                {value.options.map((o) => (
                  <td key={o.id}>
                    {value.weighted
                      ? o.scores[c.id] || "Unspecified"
                      : "Unscored"}
                  </td>
                ))}
              </tr>
            ))}
            {value.scoring.status === "complete" && (
              <tr>
                <th scope="row">Weighted score / 5</th>
                {value.scoring.totals.map((t) => (
                  <td key={t.optionId}>{t.score}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    );
  return (
    <article
      className={
        "panel reader report-preview decision-preview" +
        (printable ? " report-printable" : "")
      }
    >
      <h2>{value.question}</h2>
      <p className="notice">Proposed brief / {value.notice}</p>
      <div
        className="options decision-indicators"
        aria-label="Decision evidence and uncertainty summary"
      >
        <span className="pill">
          {value.evidence.filter((c) => c.assessment === "supporting").length}{" "}
          supporting
        </span>
        <span className="pill">
          {value.evidence.filter((c) => c.assessment === "conflicting").length}{" "}
          conflicting
        </span>
        <span className="pill">
          {value.assumptions.trim()
            ? "Assumptions documented"
            : "Assumptions unspecified"}
        </span>
        <span className="pill">
          {value.risks.trim() ? "Risks documented" : "Risks unspecified"}
        </span>
      </div>
      {decisionSections.map((label, i) => (
        <section key={label}>
          <h3>{label}</h3>
          {!blocks[i].length ? (
            <p>Unspecified</p>
          ) : (
            <ul>
              {blocks[i].map((line, j) => (
                <li key={j}>{line}</li>
              ))}
            </ul>
          )}
          {i === 3 && (
            <>
              <p>{scoreStatus[value.scoring.status]}</p>
              {matrix}
            </>
          )}
          {i === 4 && !value.evidence.length && (
            <p>
              No evidence excerpts attached. Record selections provide context.
            </p>
          )}
        </section>
      ))}
    </article>
  );
}
