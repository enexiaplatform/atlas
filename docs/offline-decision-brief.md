# O05 offline decision brief

Open Decision brief in the active Atlas workspace. Enter a question and objective, record the business context, and add up to ten options and twelve criteria. Weighted scoring is optional. Enter an integer weight for each criterion, totaling 100%, and an explicit 0–5 score for every option/criterion cell. Incomplete scores produce no totals. Totals do not select an option.

In Report Builder, use the current report in the decision brief. O01 comparisons, O02 excerpts and O04 records or sizing estimates enter the brief through this single revision-checked handoff. Replacing or removing the report clears analyst evidence stances and action references. An evidence stance is an analyst assessment. The original evidence kind, the cited revision and its record verification remain separate. Supporting and conflicting evidence may coexist.

Write the recommendation, assumptions, risks, trade-offs and success criteria. Add up to twenty proposed actions. Assign an option and supporting references where available. Owner, date, outcome and metric are optional. Duplicate action titles are rejected after case and whitespace normalization.

Preview, download and print revalidate workspace membership and every attached asset and citation revision. Resolve changed, archived, superseded and unavailable selections in the linked report, then attach it again. Each export requires a separate authorization checkbox after opening the brief. The workspace keeps one in-memory draft. Reloading, signing out or switching workspaces clears it. Downloads are local copies.

## Draft formats

| Format | Fields and invariants |
|---|---|
| atlas.decision-draft.v1 | Proposed status, workspace ID, checked-at timestamp, decision question, objective, context, assumptions, risks, recommendation, success criteria and optional review date. Analyst-supplied options and criteria have local stable IDs. The scoring state is disabled, incomplete, invalid or complete during editing. Invalid weights block export. Complete totals are out of five. |
| Attached report | The O03 snapshot includes source records, versions and record verification, comparison fields and sourced sizing estimates. Evidence references are asset ID, source ID and record version. Stored kind and analyst stance remain separate. |
| Proposed actions | ID, title, rationale, optional related option ID, evidence references, proposed owner and due date, expected outcome and success metric. Unspecified values serialize as null. No execution links or approval are generated. |
| atlas.proposed-action-plan.v1 | Proposed status, workspace and question, checked timestamp, action rows, option IDs and labels, referenced evidence and manual handoff requirements. |
| Markdown and print | The same proposed brief sections, criteria, provenance and action details. The print layout excludes editing and navigation controls. |

## Memoire compatibility at ba21eda1a16a0d1fd19c58cf9f73bb9c81c4f732

| Atlas data | Memoire concept | Manual boundary |
|---|---|---|
| Question, business context and authored recommendation | CommercialDecision question, context and rationale | Memoire requires a valid active workspace, account and opportunity. Atlas IDs cannot substitute for any Memoire identity. |
| Option label, approach, expected consequence and trade-offs | CommercialOption label, interventionIntent, expectedConsequence and tradeoffs | Memoire requires a selected option and a valid intervention target, then finalizes against its own opportunity. Atlas records a proposal without a selection or finalization. |
| Report, evaluation criteria, evidence, sizing and uncertainty | Analyst context for Memoire’s DecisionBasisSnapshot | The snapshot is captured from a live Memoire forecast and requirements. It cannot be derived from the Atlas brief. Atlas source references remain external context. |
| Proposed action title, rationale, date, owner, outcome, metric and evidence references | Candidate Plan action or commercial commitment | A human reviews the destination, assigns the real scope and decides whether to create an execution record. Memoire links only an existing action or commitment in the matching opportunity. Atlas keeps owner text and local option/evidence IDs as proposals. |
| Local draft or action JSON | No native import binding | The isolated integration calls the actual frozen isCommercialDecision validator and verifies rejection of both draft envelopes. The Plan write intent function rejects a drafting proposal. The receiver accepts released knowledge references and has no draft import path. |
| Optional Plan Paste | Date header and action label in the currently displayed week | O05 leaves Plan Paste export out. Its parser depends on the active period, cannot preserve the full action context, and may mark duplicates. No native import compatibility is claimed. |

The review inspected commercialDecision.ts, decisionCommands.ts, planPasteImport.ts, planWriteIntent.ts and the frozen receiver. No Memoire source or infrastructure was changed.

## Proposed O06 acceptance scenarios

1. Synthetic product benchmark. Compare two products, include a conflicting excerpt, score the options and export an explicitly proposed brief.
2. Pricing decision. Filter a fictional quotation, keep missing currency or date visible, and leave an action owner and due date unspecified.
3. Institution research. Select research profiles from two synthetic workspaces and confirm the second workspace cannot retrieve the first brief or its cited records.
4. Market-entry approach. Attach a sourced sizing estimate, preserve its assumptions and revision, and verify that incomplete sizing is absent from the chart and brief sizing section.
5. Technical workflow. Link a fictional technical evidence excerpt, verify archived or changed records block export, then resolve the selection and review the local Memoire action-plan handoff.

O06 remains a separate acceptance milestone.
