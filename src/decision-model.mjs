import { buildReport } from "./report-model.mjs";

/** @typedef {{id:string,label:string,weight:string}} Criterion */
/** @typedef {{id:string,label:string,intent:string,outcome:string,tradeoffs:string,scores:Record<string,string>}} Option */
/** @typedef {{id:string,title:string,rationale:string,optionId:string,evidenceRefs:string[],owner:string,due:string,outcome:string,metric:string}} Action */
/** @typedef {{question:string,objective:string,context:string,assumptions:string,risks:string,recommendation:string,success:string,reviewDate:string,weighted:boolean,options:Option[],criteria:Criterion[],actions:Action[],stances:Record<string,string>,report:import("./report-model.mjs").Report|null}} Decision */

export const MEMOIRE_REVISION = "ba21eda1a16a0d1fd19c58cf9f73bb9c81c4f732";
export const DRAFT_SCHEMA = "atlas.decision-draft.v1";
export const ACTION_SCHEMA = "atlas.proposed-action-plan.v1";

/** @param {{assetId:string,sourceId:string,recordVersion:number}} source */
export const evidenceRef = (source) =>
  source.assetId + ":" + source.sourceId + ":v" + source.recordVersion;
/** @param {Option[]} options @param {Criterion[]} criteria @param {boolean} enabled */
export function scoreMatrix(options, criteria, enabled) {
  if (!enabled) return { status: "disabled", totals: [] };
  if (!criteria.length || !options.length)
    return { status: "incomplete", totals: [] };
  const invalidWeight = criteria.some(
    (c) =>
      c.weight.trim() &&
      (!/^\d{1,3}$/.test(c.weight) || Number(c.weight) > 100),
  );
  if (invalidWeight) return { status: "invalid-weights", totals: [] };
  if (criteria.some((c) => !c.weight.trim()))
    return { status: "incomplete", totals: [] };
  if (criteria.reduce((sum, c) => sum + Number(c.weight), 0) !== 100)
    return { status: "invalid-weights", totals: [] };
  if (
    options.some((o) =>
      criteria.some((c) => !o.scores[c.id] || !/^[0-5]$/.test(o.scores[c.id])),
    )
  )
    return { status: "incomplete", totals: [] };
  return {
    status: "complete",
    totals: options.map((o) => ({
      optionId: o.id,
      score: Number(
        (
          criteria.reduce(
            (sum, c) => sum + Number(c.weight) * Number(o.scores[c.id]),
            0,
          ) / 100
        ).toFixed(2),
      ),
    })),
  };
}

/** @param {Decision} draft */
export function decisionProblems(draft) {
  /** @type {string[]} */
  const errors = [];
  if (!draft.question.trim()) errors.push("Enter a decision question.");
  if (draft.options.some((x) => !x.label.trim()))
    errors.push("Name each decision option or remove it.");
  if (draft.criteria.some((x) => !x.label.trim()))
    errors.push("Name each criterion or remove it.");
  if (draft.actions.some((x) => !x.title.trim()))
    errors.push("Name each proposed action or remove it.");
  if (
    [draft.reviewDate, ...draft.actions.map((a) => a.due)].some(
      (date) => date && !validDate(date),
    )
  )
    errors.push("Use valid ISO dates for reviews and proposed actions.");
  const names = draft.actions
    .map((a) => a.title.trim().replace(/\s+/g, " ").toLowerCase())
    .filter(Boolean);
  if (new Set(names).size !== names.length)
    errors.push("Proposed action titles must be unique.");
  if (
    draft.actions.some(
      (a) => a.optionId && !draft.options.some((o) => o.id === a.optionId),
    )
  )
    errors.push("A proposed action refers to a missing option.");
  if (
    scoreMatrix(draft.options, draft.criteria, draft.weighted).status ===
    "invalid-weights"
  )
    errors.push("Enter whole-number weights from 0 to 100 that total 100%.");
  return errors;
}
function validDate(value) {
  const date = new Date(value + "T00:00:00Z");
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(+date) &&
    date.toISOString().slice(0, 10) === value
  );
}
const optional = (/** @type {string} */ value) => value.trim() || null;

/** @param {Decision} draft @param {string} workspaceId @param {string} checkedAt */
export function buildDecision(draft, workspaceId, checkedAt) {
  const problems = decisionProblems(draft);
  if (problems.length) throw Error(problems[0]);
  const report = draft.report
    ? buildReport(draft.report, workspaceId, checkedAt)
    : null;
  const evidence = (report?.citations || []).map((c) => {
    const ref = evidenceRef(c);
    const stance = draft.stances[ref];
    return {
      ...c,
      ref,
      assessment:
        stance === "supporting" || stance === "conflicting"
          ? stance
          : "unclassified",
    };
  });
  if (
    draft.actions.some((a) =>
      a.evidenceRefs.some((ref) => !evidence.some((c) => c.ref === ref)),
    )
  )
    throw Error("A proposed action refers to unavailable evidence.");
  const { report: source, stances, ...text } = draft;
  return {
    ...text,
    schema: DRAFT_SCHEMA,
    status: "proposed",
    workspaceId,
    checkedAt,
    question: draft.question.trim(),
    reviewDate: optional(draft.reviewDate),
    report,
    evidence,
    scoring: scoreMatrix(draft.options, draft.criteria, draft.weighted),
    actions: draft.actions.map((action) => ({
      id: action.id,
      title: action.title.trim(),
      rationale: optional(action.rationale),
      optionId: optional(action.optionId),
      evidenceRefs: [...new Set(action.evidenceRefs)],
      owner: optional(action.owner),
      due: optional(action.due),
      outcome: optional(action.outcome),
      metric: optional(action.metric),
    })),
    handoff: {
      target: "Memoire",
      referenceRevision: MEMOIRE_REVISION,
      mode: "manual-review",
      requiredInMemoire: [
        "workspace-scoped account and opportunity",
        "current forecast basis and intervention target",
        "analyst selection and finalization",
        "existing execution records before linking",
      ],
    },
    notice:
      "Local snapshot for review. No approval or commitment is recorded. Exported copies cannot be revoked.",
  };
}

/** @param {ReturnType<typeof buildDecision>} brief */
export function proposedActionPlan(brief) {
  return {
    schema: ACTION_SCHEMA,
    status: brief.status,
    workspaceId: brief.workspaceId,
    question: brief.question,
    checkedAt: brief.checkedAt,
    notice: brief.notice,
    handoff: brief.handoff,
    options: brief.options.map((o) => ({ id: o.id, label: o.label })),
    actions: brief.actions,
    evidence: brief.evidence,
  };
}

export const decisionSections = [
  "Decision question and objective",
  "Business context",
  "Available options",
  "Decision criteria",
  "Supporting and conflicting evidence",
  "Assumptions and uncertainties",
  "Risks and trade-offs",
  "Analyst-authored recommendation",
  "Proposed action plan",
  "Success criteria and review date",
];

/** @param {ReturnType<typeof buildDecision>} brief */
export function decisionBlocks(brief) {
  const matrix = brief.options.map((o) => {
    const scores = brief.criteria
      .map(
        (c) =>
          c.label +
          ": " +
          (brief.weighted ? o.scores[c.id] || "Unspecified" : "Unscored"),
      )
      .join(", ");
    return [o.label, o.intent, o.outcome, scores].filter(Boolean).join(" / ");
  });
  const action = brief.actions.map((a) =>
    [
      a.title,
      "Rationale: " + (a.rationale || "Unspecified"),
      "Option: " +
        (brief.options.find((o) => o.id === a.optionId)?.label ||
          "Unspecified"),
      "Evidence: " + (a.evidenceRefs.join(", ") || "Unspecified"),
      "Owner: " + (a.owner || "Unspecified"),
      "Due: " + (a.due || "Unspecified"),
      "Outcome: " + (a.outcome || "Unspecified"),
      "Metric: " + (a.metric || "Unspecified"),
    ].join(" / "),
  );
  return [
    [brief.question, brief.objective],
    [brief.context],
    matrix,
    brief.criteria.map(
      (c) =>
        c.label +
        (brief.weighted ? " / Weight: " + (c.weight || "Unspecified") : ""),
    ),
    [
      ...brief.evidence.map(
        (c) =>
          c.assessment +
          " / " +
          c.kind +
          " / " +
          c.claim +
          " / " +
          c.excerpt +
          " / " +
          c.source +
          " / " +
          c.ref +
          " / Record: " +
          c.recordVerification,
      ),
      ...(brief.report?.records.map(
        (r) =>
          r.title +
          " / " +
          r.assetId +
          " / v" +
          r.recordVersion +
          " / Record: " +
          r.recordVerification,
      ) || []),
      ...(brief.report?.findings
        ? ["Report analyst interpretation: " + brief.report.findings]
        : []),
      ...(brief.report?.comparison.rows.map(
        (row) =>
          "Comparison: " +
          row.field +
          " / " +
          row.values
            .map((value, index) => {
              const id = brief.report.comparison.assetIds[index];
              const a = brief.report.records.find((r) => r.assetId === id);
              return (a?.title ?? id) + " = " + (value || "Not recorded");
            })
            .join(" / "),
      ) || []),
      ...(brief.report?.marketSizing.map(
        (m) =>
          m.title +
          " / " +
          m.assetId +
          " / v" +
          m.version +
          " / " +
          m.values.map((v) => v.label + " " + v.input).join(", ") +
          " / " +
          m.date +
          " / " +
          m.methodology +
          " / " +
          m.assumptions +
          " / " +
          m.sources,
      ) || []),
    ],
    [brief.assumptions],
    [
      brief.risks,
      ...brief.options
        .filter((o) => o.tradeoffs)
        .map((o) => o.label + ": " + o.tradeoffs),
    ],
    [brief.recommendation],
    action,
    [brief.success, "Review date: " + (brief.reviewDate || "Unspecified")],
  ].map((lines) => lines.filter((x) => x.trim()));
}

/** @param {string} value */
const safeMarkdown = (value) =>
  value
    .replace(/[\r\n]+/g, " ")
    .replace(/[\\|<>&\x60*_\[\]#~]/g, (c) => "&#" + c.charCodeAt(0) + ";");
/** @param {ReturnType<typeof buildDecision>} brief */
export function decisionMarkdown(brief) {
  const blocks = decisionBlocks(brief);
  const sections = decisionSections.map(
    (title, index) =>
      "## " +
      title +
      "\n\n" +
      (blocks[index].length
        ? blocks[index].map((line) => "- " + safeMarkdown(line)).join("\n")
        : "Unspecified"),
  );
  const table = [
    "| Criterion | " +
      brief.options.map((o) => safeMarkdown(o.label)).join(" | ") +
      " |",
    "| " + ["---", ...brief.options.map(() => "---")].join(" | ") + " |",
    ...brief.criteria.map(
      (c) =>
        "| " +
        [
          safeMarkdown(c.label),
          ...brief.options.map((o) =>
            brief.weighted && /^[0-5]$/.test(o.scores[c.id])
              ? o.scores[c.id]
              : "Unspecified",
          ),
        ].join(" | ") +
        " |",
    ),
  ];
  if (brief.options.length && brief.criteria.length)
    sections[3] += "\n\n" + table.join("\n");
  return (
    "# " +
    safeMarkdown(brief.question) +
    "\n\nProposed decision · " +
    brief.notice +
    "\n\nScoring: " +
    brief.scoring.status +
    "\n\n" +
    sections.join("\n\n") +
    "\n"
  );
}
