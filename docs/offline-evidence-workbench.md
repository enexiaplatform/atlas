# Offline evidence and citation workbench

Independent product experiment from the frozen M03 Atlas candidate, not a replacement release candidate and not an infrastructure change. The Knowledge assistant uses its existing authorized workspace passage API; no new API, model or dependency is introduced.

Search, inspect the count of excerpts and distinct records, distinguish stored claim kinds, select individual excerpts, acknowledge export authorization, and download a JSON snapshot. It includes the literal returned excerpts (which may be truncated), source ID, asset ID, title, claim, kind, record version and record-level verification. It does not prove the claim or source authenticity, infer verification, publish records, retrieve original files or persist selected citations. Selection and acknowledgement reset when the query, filters, workspace or refresh changes. Old responses are discarded and stale export controls disappear while the new result loads. Record scope is enforced by the existing backend; export is a snapshot of the current authorized response, not a fresh authorization check or revocable copy. Do not distribute snapshots without permission.

Run `node --test tests/offline-evidence.test.mjs` and the normal browser suite. Use synthetic records only. M03 and M04.1 remain unchanged; no hosted deployment authorized.
