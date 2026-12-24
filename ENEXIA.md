# Enexia v4 · organization-scoped workflows and automation

Memoire owns the source for this small release. Atlas vendors the same files so a
checkout needs neither a package token nor a network call to the other app.
Each host owns its own src/enexiaContext.ts adapter, sign-in, data scope, role
checks, domain model and deployment. Shared components see only a display
label, session mode, current app and allowed destinations. Do not put IDs,
customer content, credentials or role decisions in launch URLs. App links
grant no API rights. Every destination resolves its own session and membership.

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
