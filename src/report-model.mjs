import { comparisonModel } from "./comparison-model.mjs";
import { sizingFor } from "./market-model.mjs";
import { evidencePack } from "./evidence-model.mjs";

/** @typedef {import("./data").Asset} Asset */
/** @typedef {import("./data").Detail} Detail */
/** @typedef {import("./evidence-workbench").Citation} Citation */
/** @typedef {{title:string,objective:string,scope:string,date:string,audience:string,summary:string,findings:string,gaps:string,recommendations:string,assets:Asset[],comparison:Asset[],citations:Citation[]}} Report */

/** @template T @param {T[]} existing @param {T[]} incoming @param {(item:T)=>string} key */
export function addSnapshots(existing, incoming, key) {
  const unique = new Map(existing.map((item) => [key(item), item]));
  for (const item of incoming)
    if (!unique.has(key(item))) unique.set(key(item), item);
  return Array.from(unique.values());
}

/** @param {Citation} item */
export const citationKey = (item) => item.id + ":" + item.source_id;

/** @param {Asset[] | Citation[]} items @param {(id:string)=>Promise<Detail>} load */
export async function verifySnapshots(items, load) {
  const ids = [...new Set(items.map((item) => item.id))];
  const loaded = await Promise.allSettled(ids.map(load));
  const sources = new Map(ids.map((id, i) => [id, loaded[i]]));
  for (const item of items) {
    const source = sources.get(item.id);
    if (
      source?.status !== "fulfilled" ||
      source.value.id !== item.id ||
      ["Archived", "Superseded"].includes(source.value.lifecycle_status)
    ) {
      throw Error(
        "A selected source is unavailable or archived, or has been superseded. Remove it before continuing.",
      );
    }
    const record = source.value;
    if (
      record.version !== item.version ||
      record.verification_status !== item.verification_status
    ) {
      throw Error(
        "A selected source revision changed. Remove it and select a current revision explicitly.",
      );
    }
    if (
      "source_id" in item &&
      !record.evidence.some((e) => e.id === item.source_id) &&
      !record.attachments.some((f) => f.id === item.source_id)
    ) {
      throw Error(
        "A selected citation is no longer available. Remove it before continuing.",
      );
    }
  }
}

/** @param {Report} report @param {string} workspaceId @param {string} checkedAt */
export function buildReport(report, workspaceId, checkedAt) {
  const { assets, comparison, citations, ...text } = report;
  const records = addSnapshots(assets, comparison, (item) => item.id);
  return {
    schema: "atlas.competitive-report.v1",
    workspaceId,
    checkedAt,
    notice:
      "Local snapshot. Record verification does not verify individual claims. User-authored sections are interpretations. Previously exported files cannot be revoked.",
    ...text,
    records: records.map((a) => ({
      assetId: a.id,
      title: a.title,
      type: a.asset_type,
      recordVersion: a.version,
      recordVerification: a.verification_status,
      lifecycle: a.lifecycle_status,
      classification: a.classification,
    })),
    comparison: {
      assetIds: comparison.map((a) => a.id),
      ...comparisonModel(comparison),
    },
    marketSizing: records.flatMap((a) => {
      const sizing = sizingFor(a);
      return sizing ? [sizing] : [];
    }),
    pricing: records.flatMap((a) =>
      Object.entries(a.structured_content)
        .filter(
          ([field, value]) =>
            /\b(price|pricing|currency|quotation)\b/i.test(field) &&
            value.trim(),
        )
        .map(([field, value]) => ({
          assetId: a.id,
          recordVersion: a.version,
          field,
          value,
        })),
    ),
    citations: evidencePack(citations, "", checkedAt).citations,
  };
}

export const sections = [
  "Executive Summary",
  "Research Objective & Scope",
  "Competitor Landscape",
  "Product Comparison Matrix",
  "Pricing Intelligence",
  "Key Findings",
  "Evidence Register",
  "Data Gaps & Limitations",
  "Strategic Recommendations",
  "Source References",
];

/** @param {unknown} value */
const text = (value) =>
  String(value || "Not recorded")
    .replace(/[\r\n]+/g, " ")
    .replace(
      /[\\|<>&\x60*_\[\]#~]/g,
      (char) => "&#" + char.charCodeAt(0) + ";",
    );

/** @param {ReturnType<typeof buildReport>} report */
export function reportMarkdown(report) {
  const matrix = report.comparison.rows.length
    ? [
        "| Field | " +
          report.comparison.assetIds
            .map((id) =>
              text(report.records.find((r) => r.assetId === id)?.title),
            )
            .join(" | ") +
          " |",
        "| " +
          ["---", ...report.comparison.assetIds.map(() => "---")].join(" | ") +
          " |",
        ...report.comparison.rows.map(
          (row) =>
            "| " + [row.field, ...row.values].map(text).join(" | ") + " |",
        ),
      ].join("\n")
    : "";
  const recordReferences = report.records.map(
    (r) =>
      "- " +
      text(r.title) +
      " · " +
      r.assetId +
      " · v" +
      r.recordVersion +
      " · Record: " +
      text(r.recordVerification),
  );
  const citationReferences = report.citations.map(
    (c) =>
      "- " +
      text(c.source) +
      " · Asset " +
      c.assetId +
      " · Source " +
      c.sourceId +
      " · v" +
      c.recordVersion +
      " · Record: " +
      text(c.recordVerification),
  );
  const content = [
    "Analyst interpretation: " + text(report.summary),
    [
      "**Objective:** " + text(report.objective),
      "**Scope:** " + text(report.scope),
      ...report.marketSizing.map(
        (m) =>
          "**Recorded sizing estimate:** " +
          text(m.title) +
          " \u00b7 " +
          m.assetId +
          " \u00b7 v" +
          m.version +
          " \u00b7 " +
          text(m.verification) +
          " \u00b7 " +
          text(m.date) +
          " \u00b7 " +
          text(m.unit) +
          "\n\n" +
          m.values.map((v) => v.label + " " + text(v.input)).join(" \u00b7 ") +
          "\n\nMethodology: " +
          text(m.methodology) +
          "\n\nAssumptions: " +
          text(m.assumptions) +
          "\n\nSources: " +
          text(m.sources),
      ),
    ].join("\n\n"),
    recordReferences.join("\n"),
    matrix,
    report.pricing
      .map(
        (p) =>
          "- " +
          text(p.field) +
          ": " +
          text(p.value) +
          " · " +
          p.assetId +
          " · v" +
          p.recordVersion,
      )
      .join("\n"),
    "Analyst interpretation: " + text(report.findings),
    report.citations
      .map(
        (c) =>
          "- " +
          text(c.kind) +
          " · " +
          text(c.claim) +
          " · " +
          text(c.excerpt) +
          " · Source " +
          c.sourceId +
          " · v" +
          c.recordVersion,
      )
      .join("\n"),
    text(report.gaps),
    "Analyst recommendation: " + text(report.recommendations),
    [...recordReferences, ...citationReferences].join("\n"),
  ];
  return (
    "# " +
    text(report.title) +
    "\n\nAudience: " +
    text(report.audience) +
    " · Research date: " +
    text(report.date) +
    "\n\n" +
    report.notice +
    "\n\n" +
    sections
      .map(
        (section, i) =>
          "## " + section + "\n\n" + (content[i] || "Not recorded"),
      )
      .join("\n\n") +
    "\n"
  );
}
