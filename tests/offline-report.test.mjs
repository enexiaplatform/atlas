import test from "node:test";
import assert from "node:assert/strict";
import {
  addSnapshots,
  citationKey,
  verifySnapshots,
  buildReport,
  reportMarkdown,
  sections,
} from "../src/report-model.mjs";

const asset = {
  id: "asset-a",
  title: "Aster | Scanner",
  version: 3,
  verification_status: "Verified",
  lifecycle_status: "Published",
  classification: "Shareable",
  asset_type: "Product Intelligence",
  structured_content: { "Confirmed price": "", Model: "Aster" },
};
const citation = {
  id: asset.id,
  source_id: "source-a",
  version: 3,
  verification_status: "Verified",
  title: asset.title,
  source: "Synthetic study",
  claim: "Throughput estimate",
  kind: "Estimate",
  passage: "The analyst estimates throughput.",
};
const current = {
  ...asset,
  evidence: [{ id: citation.source_id }],
  attachments: [],
};

test("snapshot selections retain the first revision and distinct source IDs", () => {
  assert.deepEqual(
    addSnapshots([asset], [{ ...asset, version: 4 }], (item) => item.id),
    [asset],
  );
  assert.equal(
    addSnapshots(
      [citation],
      [citation, { ...citation, source_id: "other" }],
      citationKey,
    ).length,
    2,
  );
});

test("valid sources pass and changed, archived, unavailable or withdrawn citations fail", async () => {
  await verifySnapshots([citation], async () => current);
  await assert.rejects(
    verifySnapshots([citation], async () => ({ ...current, version: 4 })),
    /revision changed/,
  );
  await assert.rejects(
    verifySnapshots([citation], async () => ({
      ...current,
      verification_status: "Unverified",
    })),
    /revision changed/,
  );
  await assert.rejects(
    verifySnapshots([citation], async () => ({
      ...current,
      lifecycle_status: "Archived",
    })),
    /archived/,
  );
  await assert.rejects(
    verifySnapshots([citation], async () => {
      throw Error("Forbidden");
    }),
    /unavailable/,
  );
  await assert.rejects(
    verifySnapshots([citation], async () => ({ ...current, evidence: [] })),
    /citation is no longer available/,
  );
  await verifySnapshots([citation], async () => ({
    ...current,
    evidence: [],
    attachments: [{ id: citation.source_id }],
  }));
});

test("exports retain provenance and do not infer missing price or claim verification", () => {
  const draft = {
    title: "Synthetic report",
    objective: "Benchmark",
    scope: "Test",
    date: "2026-12-02",
    audience: "Research",
    summary: "",
    findings: "<script>test</script>",
    gaps: "Price unavailable",
    recommendations: "",
    assets: [asset],
    comparison: [asset],
    citations: [citation],
  };
  const r = buildReport(draft, "workspace-a", "2026-12-02T02:00:00Z");
  assert.equal(r.records.length, 1);
  assert.deepEqual(r.pricing, []);
  assert.equal(r.records[0].recordVerification, "Verified");
  assert.deepEqual(
    r.citations.map((c) => [c.assetId, c.sourceId, c.recordVersion, c.kind]),
    [[asset.id, citation.source_id, 3, "Estimate"]],
  );
  const md = reportMarkdown(r);
  for (const section of sections) assert.ok(md.includes("## " + section));
  assert.match(md, /Aster &#124; Scanner/);
  assert.doesNotMatch(md, /<script>/);
  assert.match(md, /Pricing Intelligence\n\nNot recorded/);
});
