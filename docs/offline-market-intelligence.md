# O04 Market intelligence

Open Market intelligence from the workspace navigation. The dashboard reads active Atlas records in the selected workspace. Search and the geography, segment, record type and verification filters apply together. Click a count or a bar to see the records behind that group. Open a record to inspect its evidence and relationships. Add a record to the O03 draft after its revision is checked. Report preview and exports continue to recheck workspace access and source revisions.

## Reading the dashboard

- Segment and geography distributions count Atlas records. Missing fields appear as Not recorded. Multiple records may describe the same institution, business or product.
- Institution profiles, competitor portfolios and product classifications come from their recorded fields. The dashboard does not deduplicate organizations or infer market share.
- Pricing coverage uses Pricing Intelligence records. An interpretable price or estimate counts toward amount coverage. Complete coverage also requires an explicit currency, ISO date and recorded source. Amounts are neither aggregated across currencies nor presented as confirmed if stored as estimates.
- Linked evidence counts come from evidence records. Record verification is shown independently. The dashboard surfaces missing evidence, geography and incomplete sizing.
- A sizing chart is drawn per record and requires a valid as-of date, documented methodology, explicit assumptions and sources, and three amounts in one unit with TAM ≥ SAM ≥ SOM and positive TAM. Numeric zero is valid for SAM or SOM. Enter a shared Currency or Unit field, or annotate each value with the same three-letter currency. K, M and B suffixes and comma-separated thousands are supported. Charts preserve the literal recorded values and are estimates. Earlier sizing templates can add the Assumptions or Unit field through the editor. Raw sources stay attached to the estimate, with record verification displayed separately.
- O03 preserves sizing record IDs, versions, dates, units, methodology, assumptions and sources in preview, JSON and Markdown. It does not sum estimates.

The authenticated endpoint uses existing workspace roles and row policies. Archived and superseded records are excluded, and consumers cannot query the endpoint. A single local snapshot avoids pagination drift. The dashboard reports an error over 1,000 active market records rather than presenting a partial total. Filters and drill-down selections are in memory and clear on navigation or workspace changes.

Browser verification creates fictional Aster records in a disposable pilot, checks filtered counts and drill-down, verifies the O03 download and saves desktop and mobile screenshots. Existing workspace records and infrastructure are outside the fixture.

## O05 proposal

Build the Decision Brief Generator on the accepted O04 branch. Reuse O03's source-revision checks and O04 record selection. Capture the decision context, options, evidence, assumptions, risks, trade-offs, an analyst-authored recommendation and proposed actions. Export a versioned Memoire-compatible draft locally, with stable source IDs and no transport activation. Exercise missing evidence, stale snapshots and cross-workspace denial. O06 remains separate.
