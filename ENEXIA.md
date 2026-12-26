# Enexia v5 · notifications and activity

Memoire owns the source for this small release. Atlas vendors the same files so a
checkout needs neither a package token nor a network call to the other app.
Each host owns its own src/enexiaContext.ts adapter, sign-in, data scope, role
checks, domain model and deployment. The app switcher sees only a display
label, session mode, current app and allowed destinations. Do not put IDs,
customer content, credentials or role decisions in launch URLs. App links
grant no API rights. Every destination resolves its own session and membership.

## Activity center in staging

Enable the existing SSO, exchange and review workflow prerequisites. Migrate Atlas
through 005_activity.sql. On both servers explicitly add `atlas.activity.v1`
alongside `atlas.reference.review.v1` in the chosen workspace route's workflows.
Remove the activity grant to disable the center without deleting watches.
No production activation, email, push delivery or background worker is included.

The Atlas session endpoint lists the latest 30 eligible releases in the selected
workspace. Memoire uses its own bearer only at its same-origin adapter, loading
up to five personal watches from the active organization. Its signed requests
operate on one release at a time. The server checks both live memberships.
An unavailable watch contributes no identifiers, receipt or title. The center
refreshes on focus, on demand and every minute while visible. A title is shown
only for a current version. Dates follow UTC.

A notification is due within seven days, overdue after the review date, or
changed on the first invalidation. Marking it read inserts one personal receipt
under the Atlas principal and workspace for that version and state. The first
reader app and time survive retries. Read status never stops a watch or
approves a review. A new state requires a separate acknowledgment. The timeline
shows publication, first change and the current user's receipts for the visible
set. It is a bounded working view. Source audit history stays in its owner app.

To integrate another app, register its identity and explicit route operation,
validate the signed input and output, and map authorized events to the shared
view model. Extend the source allowlists, SQL constraint and parity tests before
granting the app access. Never accept a client-supplied actor or receipt source.

## Identity in staging

[Identity setup and verification](enexia/README.md) covers the two host adapters,
the directory format and the tests. The shared server module lives outside the
browser bundle. Its app allowlist must match the active registry in
src/enexia/platform.ts. The lock now includes identity, the protocol fixture
and its tests. Each host retains its own session and authorization logic.

## Shared API and events

[Exchange setup and boundaries](enexia/EXCHANGE.md) describes the staging-only
Atlas reference reader. Both hosts pin the same [OpenAPI contract](enexia/openapi.json),
validators, transport and protocol tests. The API version evolves separately
from the shared code release.

## Workflows in staging

[Reference reviews](enexia/WORKFLOWS.md) adds a separate per-route permission,
a signed inspection and a personal review queue. This opt-in extension uses
the existing identity and exchange checks. Older resolve and events clients
can continue operating with no workflow configuration.

## Run the local pair

Use separate clean checkouts with Node 24, synthetic data and no hosted environment
configuration. Install dependencies in each with `npm ci`. Run `npm run setup` once
in Atlas. Leave PORT unset. In separate terminals run `npm run enexia:local` in
each checkout. Open Memoire at http://localhost:4924 and Atlas at
http://127.0.0.1:4173. The hostnames deliberately differ to isolate host cookies.
Open a workspace in each app and select the grid beside the product name.
Switching opens a new tab at the destination root. An app may ask for sign-in.
The launcher does not probe availability. Both local servers must be running.

Normal builds are standalone. Only an enexia-local build at its exact
development origin enables the links. Rebuild with `npm run build` to return
to standalone. Never publish the local dist. The local launcher does not provision identity,
grant API access or enable the staging adapters.

## Release and add an app

1. In Memoire, update the registry, explicit origin policy and tests. Activate
   an entry only when the target is implemented. Scope each host allowlist
   separately. Keep server authorization in the target.
2. Bump the version in src/enexia/platform.ts. Generate the lock with
   `node scripts/enexia-release.mjs --print-lock > enexia.lock.json`.
3. Copy the files listed in that lock and the lock itself into each consumer
   at the same relative paths. Each consumer supplies an adapter and mounts
   AppSwitcher within its workspace shell. Do not copy the host adapter.
4. Run `npm run enexia:check -- ../atlas` from Memoire for a sibling Atlas
   checkout. Each app also checks the pinned files during npm test.
   A local lock detects accidental drift. Compare both checkouts before
   promoting a release. Run each host's full CI and browser checks.
