# Offline comparison workbench

This product experiment branches from frozen M03 Atlas #4, independently of M04.1 infrastructure tooling. It adds field coverage, differing/missing markers, an optional filter, and a browser-generated Excel-readable CSV for the existing selection of up to four Atlas records. No model, external API, new hosting, database change or dependency is required. Existing JSON export remains unchanged. Use the synthetic pilot to exercise this feature.

The comparison is textual and exact after trimming whitespace. A missing field is blank or absent; no matching of units, semantic equivalence, field-level evidence or price normalization is inferred. Record-level verification and version are preserved. CSV contains selected structured values and selected record metadata, not attachment bytes or owner IDs. Formula-like cells are prefixed with an apostrophe; CSV values are quoted. Review classification before sharing, and treat the output as a snapshot, not a live or approved publication. The filter changes display only, not export scope. No production or customer data was used.

Run `node --test tests/offline-comparison.test.mjs` and the normal Atlas browser/build suites. M03 and M04.1 remain frozen. No hosted deployment is authorized.
