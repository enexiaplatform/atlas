import test from "node:test";
import assert from "node:assert/strict";
import {
  buckets,
  field,
  filterMarket,
  marketModel,
  sizingFor,
} from "../src/market-model.mjs";
import { buildReport, reportMarkdown } from "../src/report-model.mjs";

const record = (id, type, structured_content = {}, extra = {}) => ({
  id,
  title: id,
  asset_type: type,
  structured_content,
  lifecycle_status: "Draft",
  version: 3,
  verification_status: "Unverified",
  evidence_count: 0,
  ...extra,
});
const figures = {
  TAM: "USD 1.2M",
  SAM: "USD 420,000",
  SOM: "USD 0",
  "As of": "2026-12-03",
  Assumptions: "Fictional cohort stays constant",
  Methodology: "Synthetic survey with a documented cohort",
  Sources: "Fictional field notes, appendix 2",
};
const sizing = record("sizing", "Market Sizing", figures);
test("sizing requires comparable, documented and ordered values", () => {
  const value = sizingFor(sizing);
  assert.deepEqual(
    value.values.map((v) => v.value),
    [1200000, 420000, 0],
  );
  assert.equal(value.unit, "USD");
  assert.equal(value.verification, "Unverified");
  for (const change of [
    { Sources: "TBD" },
    { Methodology: "" },
    { Assumptions: "Pending" },
    { SOM: "" },
    { SAM: "EUR 420,000" },
    { SOM: "USD 600,000" },
    { "As of": "2026-02-30" },
    { TAM: "100", SAM: "80", SOM: "20" },
    { TAM: "USD 8,6,00" },
    { TAM: "USD -34" },
  ]) {
    assert.equal(
      sizingFor({ ...sizing, structured_content: { ...figures, ...change } }),
      null,
    );
  }
  assert.equal(sizingFor({ ...sizing, lifecycle_status: "Superseded" }), null);
});
test("filters intersect recorded dimensions and keep explicit gaps", () => {
  const institution = record("North Lab", "Customer / Institution Profile", {
    Geography: "North",
    "Institution type": "University",
  });
  const market = record("South market", "Market Landscape", {
    Geography: "South",
    Segment: "Universities",
  });
  const records = [institution, market, sizing];
  const filters = {
    query: "",
    geography: "",
    segment: "",
    type: "",
    verification: "",
  };
  assert.deepEqual(
    filterMarket(records, {
      ...filters,
      geography: "North",
      query: "university",
    }),
    [institution],
  );
  assert.deepEqual(
    filterMarket(records, {
      ...filters,
      segment: "Not recorded",
      type: "Market Sizing",
    }),
    [sizing],
  );
  assert.deepEqual(
    buckets(records, (a) => field(a, "Geography")).map((g) => g.label),
    ["North", "Not recorded", "South"],
  );
  assert.equal(
    filterMarket(records, { ...filters, verification: "Verified" }).length,
    0,
  );
});
test("coverage uses scoped records and leaves incomplete pricing uncounted", () => {
  const pricing = record(
    "quote",
    "Pricing Intelligence",
    {
      "Confirmed price": "USD 800",
      Currency: "USD",
      Date: "2026-12-03",
      Source: "Fictional quote",
    },
    { evidence_count: 2 },
  );
  const expected = record("pending", "Pricing Intelligence", {
    Estimate: "Awaiting FY2026 quote",
  });
  const wrong = record("different currency", "Pricing Intelligence", {
    Estimate: "EUR 800",
    Currency: "USD",
    Date: "2026-12-03",
    Source: "Fictional quote",
  });
  const model = marketModel([pricing, expected, wrong, sizing]);
  assert.deepEqual(model.sourcedPricing, [pricing]);
  assert.deepEqual(model.withPrice, [pricing, wrong]);
  assert.deepEqual(model.withEvidence, [pricing]);
  assert.equal(model.sizing.length, 1);
});
test("report exports a sourced estimate with its selected revision", () => {
  const report = buildReport(
    { title: "Review", assets: [sizing], comparison: [], citations: [] },
    "workspace",
    "2026-12-03T00:00:00Z",
  );
  assert.equal(report.marketSizing[0].assetId, "sizing");
  assert.equal(report.marketSizing[0].version, 3);
  assert.match(reportMarkdown(report), /Fictional field notes/);
});
