# Reference reviews in Memoire

After a successful [Atlas preview](EXCHANGE.md) in the personal Vault, choose
**Watch this version**. A watch tracks one explicit version. Memoire checks
watches on opening the list, regaining focus, returning to the tab, manual
refresh and every minute while visible. The list stops polling when hidden or
closed. Only identifiers are saved. Nothing runs under an administrator's
identity while the person is away.

## Rules for atlas.reference.review.v1

Each sync rebuilds the queue from authorized observations. There is one entry
per watch, even after retries or multiple observed edits.

| Atlas observation | Memoire action |
| --- | --- |
| Current with no date or more than seven days left | Keep watching |
| Review date is today through seven days ahead, UTC | Request review |
| Previously eligible and now past its inclusive UTC review date | Request review as overdue |
| First later revision or withdrawal | Request review as changed, never follow the new revision automatically |
| Access lost, missing source or upstream failure | Hide the pin and preview, allow removal by local watch ID only |

Changed, due and overdue entries appear first. **Preview version** rechecks the
original metadata and invalidations. **Acknowledge & stop** or **Stop watching**
removes only this person's subscription. It does not approve a document or
change Plan, Atlas, other users, emails or external systems.

## Provision an isolated test organization

1. Complete [SSO](README.md) and [exchange](EXCHANGE.md) setup. Use the existing
   local user membership and provider binding. Do not enable this on production.
2. On both servers, add `"workflows":["atlas.reference.review.v1"]` to the
   intended workspace entry in `ENEXIA_EXCHANGE_ROUTES`. Do not grant other routes
   implicitly. Atlas needs no new tables.
3. In the dedicated Memoire staging database, use the existing Phase 2 membership
   source. Only on a new database without that source, the administrator can
   install `scripts/staging/enexia-membership-bootstrap.sql` from Memoire and
   provision test members. Install `scripts/staging/enexia-reference-watches.sql`
   once as the database owner. These are separate from production migrations.
4. Generate a unique random 32-byte unpadded base64url store key for each
   organization. On the Memoire server only set `ENEXIA_WORKFLOW_STORE_KEYS`
   to a JSON object mapping canonical organization UUIDs to those keys. Never
   reuse exchange or SSO credentials. Redact the private headers in logs.
5. As the administrator, provision the two rows below using bound parameters.
   Bind the local Memoire organization UUID to $1, provider UUID to $2, SHA-256
   digest of the UTF-8 store key string (32 raw bytes) to $3 and Atlas workspace
   UUID to $4. Install the organization once and one route per enabled workspace.

```sql
insert into enexia_private.organizations (org_id, provider_id, store_key_sha256)
values ($1, $2, $3);
insert into enexia_private.routes (org_id, provider_id, workflow_id, workspace_id)
values ($1, $2, 'atlas.reference.review.v1', $4);
```

6. Set server-only `ENEXIA_WORKFLOWS_ENABLED=true` on both hosts. Exercise the
   workflow with two organizations, two people and synthetic data. Remove a
   membership and verify the next sync clears the view. Disable both flags to
   pause. Existing subscriptions remain until removed. Deleting an admin route
   cascades to its watches. Rotate the database digest and server key together.

## Authorization and execution

Memoire derives owner, provider and organization from the live SAML session.
It checks membership under caller RLS. Its POST-only `enexia-workflow` adapter
accepts only a watch pin, sync or removal by ID. The database RPC requires
the caller token and the per-organization store key, checks the provider,
membership and allowed workspace, and exposes no table privileges to clients.
A transaction lock and unique key prevent duplicates and enforce the five-watch
limit per person, organization and workflow. A delayed repeat removal targeting
a previous ID cannot remove a newly created subscription.

Atlas authorizes its own consumer and person for each signed
`POST /api/enexia/v1/inspect` request. A single scoped query checks the
original published release, live version and first invalidating event.
[OpenAPI](openapi.json) describes the possible observations. No title, original
content or later private revision history enters the watch store. A missed
refresh cannot create duplicate work. A rendered status may persist until
the next refresh. There is no background worker or guaranteed push delivery.

## Extending the registry

Register a new explicit source, destination, operation and evaluator in
`workflows.mjs`. Add an independent wire validator in `contracts.mjs`, a matching
OpenAPI schema and both host adapters. Provision distinct credentials and
tenant grants. Give the destination its own owner-scoped storage and idempotency
rules. New effects need explicit policy and authorization. Never treat a
reference, a launcher link or a different workflow grant as permission.
Run shared tests, both host suites and compare pinned releases before rollout.
