# Offline competitive intelligence report builder

1. Open Report builder in a synthetic workspace and enter a title, objective, scope, date and audience.
2. In Intelligence database, check records in the comparison selector. Add records for the landscape, or add the selected comparison for both the landscape and matrix. Adding a comparison replaces the matrix explicitly. To change a selected record revision, remove the record and reselect it.
3. In Knowledge assistant, run a passage query, check excerpts, then use Add evidence to report. A source appears once per asset and source ID. The draft retains its originally selected revision.
4. Write findings, gaps and recommendations. Select Preview report to validate the current workspace membership, pinned revisions and citation source IDs. Remove unavailable or archived records before continuing. Reopen the sources to select current revisions deliberately.
5. Confirm export authorization and choose Markdown, JSON, matrix CSV or Print report. Each action checks the sources again. CSV uses the comparison workbench's existing spreadsheet-safe writer.

Record-level verification and evidence kind are separate fields. Recorded prices are copied from selected structured fields. Missing values stay missing. The report never synthesizes a recommendation. Each export is a local snapshot and cannot be revoked from the recipient's device.

One draft is available while you stay in the signed-in workspace. Reloading, signing out or switching workspaces discards it. Export important work before leaving. There are no new database migrations, application dependencies, or hosted operations.

## Verification

The O01 and O02 histories converge through a merge commit on a dedicated integration branch. The existing comparison and evidence regression flows remain in tests/browser.mjs. O03 adds source-check and formatting tests in tests/offline-report.test.mjs plus an end-to-end flow across both workbenches. Chromium checks actual Markdown, JSON and CSV downloads, prints a PDF, validates the mobile layout and exercises stale revisions, archive handling and workspace switching. Browser screenshots and print output are in test-results after npm run test:e2e.

O04 Market Intelligence Dashboard is the next milestone. O05 and O06 remain roadmap work.
