import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDecision,
  scoreMatrix,
  proposedActionPlan,
  decisionMarkdown,
  decisionSections,
} from "../src/decision-model.mjs";
import { verifySnapshots } from "../src/report-model.mjs";

const options = [
  {
    id: "a",
    label: "Pilot",
    intent: "Run small pilot",
    outcome: "Learn",
    tradeoffs: "Less coverage",
    scores: { c: "0" },
  },
  {
    id: "b",
    label: "Wait",
    intent: "Collect more data",
    outcome: "Reduce uncertainty",
    tradeoffs: "Delay",
    scores: { c: "5" },
  },
];
const criteria = [{ id: "c", label: "Evidence confidence", weight: "100" }];
const action = {
  id: "p",
  title: "Check demand",
  rationale: "",
  optionId: "a",
  evidenceRefs: [],
  owner: "",
  due: "",
  outcome: "",
  metric: "",
};
const draft = {
  question: "Which approach?",
  objective: "Compare",
  context: "Fictional",
  assumptions: "",
  risks: "",
  recommendation: "",
  success: "",
  reviewDate: "",
  weighted: true,
  options,
  criteria,
  actions: [action],
  stances: {},
  report: null,
};
const time = "2026-12-03T00:00:00Z";
test("scoring requires explicit complete data and never selects an option", () => {
  assert.deepEqual(scoreMatrix(options, criteria, true), {
    status: "complete",
    totals: [
      { optionId: "a", score: 0 },
      { optionId: "b", score: 5 },
    ],
  });
  assert.equal(
    scoreMatrix(options, [{ ...criteria[0], weight: "60" }], true).status,
    "invalid-weights",
  );
  assert.equal(
    scoreMatrix(options, [{ ...criteria[0], weight: "-10" }], true).status,
    "invalid-weights",
  );
  assert.deepEqual(
    scoreMatrix([{ ...options[0], scores: {} }], criteria, true),
    { status: "incomplete", totals: [] },
  );
  const result = buildDecision(draft, "workspace", time);
  assert.equal(result.status, "proposed");
  for (const key of [
    "selectedOptionId",
    "accountId",
    "opportunityId",
    "basisSnapshot",
    "executionLinks",
  ])
    assert.equal(Object.hasOwn(result, key), false);
});
test("gaps remain unspecified and duplicate or unbound proposed actions fail", () => {
  const brief = buildDecision(draft, "workspace", time);
  const plan = proposedActionPlan(brief);
  assert.equal(plan.handoff.mode, "manual-review");
  assert.equal(plan.actions[0].owner, null);
  assert.equal(plan.actions[0].due, null);
  assert.equal(plan.actions[0].metric, null);
  assert.throws(
    () =>
      buildDecision(
        {
          ...draft,
          actions: [action, { ...action, id: "q", title: " check  DEMAND " }],
        },
        "workspace",
        time,
      ),
    /unique/,
  );
  assert.throws(
    () =>
      buildDecision(
        { ...draft, actions: [{ ...action, optionId: "missing" }] },
        "workspace",
        time,
      ),
    /missing option/,
  );
  assert.throws(
    () =>
      buildDecision(
        { ...draft, actions: [{ ...action, evidenceRefs: ["missing"] }] },
        "workspace",
        time,
      ),
    /unavailable evidence/,
  );
  assert.throws(
    () =>
      buildDecision({ ...draft, reviewDate: "2026-02-30" }, "workspace", time),
    /valid ISO dates/,
  );
  for (const section of decisionSections)
    assert.ok(decisionMarkdown(brief).includes("## " + section));
});
test("source checks fail closed on inaccessible, changed, archived and superseded records", async () => {
  const snapshot = {
    id: "source",
    version: 1,
    verification_status: "Verified",
  };
  const load = async (patch) => ({
    ...snapshot,
    lifecycle_status: "Draft",
    ...patch,
  });
  await assert.rejects(
    verifySnapshots([snapshot], () => load({ version: 2 })),
    /revision changed/,
  );
  await assert.rejects(
    verifySnapshots([snapshot], () => load({ lifecycle_status: "Archived" })),
    /unavailable or archived/,
  );
  await assert.rejects(
    verifySnapshots([snapshot], () => load({ lifecycle_status: "Superseded" })),
    /superseded/,
  );
  await assert.rejects(
    verifySnapshots([snapshot], async () => {
      throw Error("not found");
    }),
    /unavailable/,
  );
});
