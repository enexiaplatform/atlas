# Atlas reference API v1

Memoire reads one explicitly selected version in the personal Vault. A reference
has the form `atlas:<workspace UUID>:<asset UUID>:<positive version>`. It is
an identifier. Possession alone grants no rights. The user copies it from the
detail page of an eligible asset. No automatic import or write takes place.

## Staging setup

1. Complete [organization sign-in](README.md) in both isolated hosts. Keep
   different local organization IDs if necessary. Enable both apps explicitly
   for the same canonical organization and SAML provider. Use a test person
   with a current Memoire organization membership and an Atlas membership
   (viewer, editor or reviewer) in the chosen workspace.
2. Provision a dedicated Atlas consumer principal and consumer membership for
   that one workspace. Protect its bearer key like any other Atlas service
   credential. Provision a separate random 32-byte unpadded base64url signing
   key per route, independent of both SSO secrets and service credentials.
3. Set server-only `ENEXIA_EXCHANGE_ROUTES` to a JSON array with one object
   per workspace. Use these field names on each host.

| Field | Value |
| --- | --- |
| organizationId | Canonical Enexia UUID from the directory |
| workspaceId | Atlas workspace UUID inside that organization's local mapping |
| atlasOrigin | Exact HTTPS Atlas origin without a path or trailing slash |
| consumerId | Dedicated Atlas consumer principal UUID |
| secret | Signing key for this route on both servers |
| consumerKey | Memoire server only, the Atlas bearer key |

4. Enable `ENEXIA_EXCHANGE_ENABLED=true` on both servers. Phase 2 staging and
   SSO checks still apply. Disable the flag to stop serving reads, revoke the
   consumer credential to cut access and replace keys on both hosts to rotate.
   Never include these settings in client builds, logs, test snapshots or URLs.

The optional [review workflow](WORKFLOWS.md) adds the separately gated
inspection route and durable subscriptions. Ordinary previews still save nothing.

## Authorization and freshness

The [OpenAPI definition](openapi.json) documents the signed server protocol.
The browser only calls Memoire's same-origin commercial adapter. It checks the
bearer token with Auth, resolves the SAML organization and reads the membership
under caller RLS on each request. The client cannot choose an organization, user,
service, role or destination. Named Memoire workspaces and demos have no reader.

Atlas validates the operation, configured route, signature and time window,
then checks the actual service credential and both current memberships inside
the mapped organization. Only the scoped workspace can supply data. A signature
authenticates a trusted server's delegation of the human identity. The Atlas
adapter does not receive the user's session. Use dedicated per-route credentials
and protect both servers accordingly.

| POST | Read result |
| --- | --- |
| /api/enexia/v1/resolve | Current published, verified and shareable version with evidence and a valid review date. Only title, domain, asset type, evidence count and review date are returned. |
| /api/enexia/v1/events | At most the first invalidation of a previously eligible version from the Atlas outbox. No edit contents or later private history. |

For `/api/enexia/v1/inspect`, see [the v4 setup](WORKFLOWS.md).

An event is `atlas.reference.invalidated.v1`. Treat it as a terminal condition
for this pin. Deduplicate by organization, workspace, asset, version and event ID.
Start `after` at the string `"0"` and only advance to the validated `next` after
handling the event. Sequences are decimal strings to preserve PostgreSQL bigint
precision. An empty page never moves the cursor. It does not guarantee access.
A review date can pass without a new event. Resolve again before using a pin.

Memoire rechecks from zero after each resolve, suppresses the result if a
withdrawal intervenes and keeps successful previews in memory for up to a
minute. Focus or a manual check refreshes access. This is pull-based and a
previously displayed preview can persist briefly after a grant changes.
A signed read may be retried within its 30-second maximum lifetime. The receiver
reauthorizes each read. Responses are bound to the unique request. No write
operation or exactly-once processing is defined.

## Adding a consumer or operation

Register the app in both the shell and identity allowlists. Add a versioned
operation with explicit source, target, input and output validators, a matching
OpenAPI path and tests. Supply its own server-side route and membership adapter
and provision separate credentials for each organization and workspace.
The current v1 operations only permit Memoire to read Atlas. Never infer an API
grant from a launcher link. Introduce a new version for incompatible shapes,
test old and new adapters during migration, then retire old grants explicitly.

Run `node --test scripts/enexia-contract.mjs` and the host suites. Check release
parity as described in [the release guide](../ENEXIA.md). Before enabling a
hosted pilot, verify both a successful read and denial after revoking the test
person and service separately, using synthetic assets in two organizations.
