# Enexia v20 · Unified design system and UX

The Enexia surfaces in Memoire and Atlas share the same design files. The
native CRM and knowledge vault retain their own layouts. The v19 issuer,
workflow grants, roles and session checks are unchanged.

## Using the shared interface

- Home groups analytics and Marketplace together, hides empty shortcuts and
  counts the apps that this host can display. Changing a signed-in session
  closes an open Home panel.
- Use Left, Right, Home and End within a choice group to move focus. Enter
  or Space activates the focused button. Tab and Escape retain their native
  behavior. Arrow navigation reverses for right-to-left groups.
- Filter members and apps with words in any order, including unaccented
  Vietnamese. Clearing the filter returns focus to its field. Canceling an
  installation change returns focus to the originating action.
- The controls inside Enexia panels use a larger target on small screens
  and coarse pointers. Focus rings, text labels, reduced motion and forced
  colors support keyboard and high-contrast use.

## Adding a host

Use the relative paths listed in enexia.lock.json. Import the React
components from src/enexia/Design.tsx and use an enx-surface boundary for
a new panel. Existing dialogs already define their own token boundaries.
No document-wide rules, font downloads, storage or platform clients are
required by the presentation helpers.

| Component | Responsibility |
| --- | --- |
| PanelHeading | Use the title ID for the native dialog's aria-labelledby and provide a close handler |
| ChoiceGroup | Pass direct native buttons with aria-pressed, explicit labels and click handlers |
| FilterField | Keep the query in local component state and filter only the authorized collection |
| AppMark | Supply the display name from the reviewed registry |
| StatusBadge | Pair a tone with descriptive status text |

Example for an independent React surface

```tsx
import { useState } from 'react';
import { ChoiceGroup, StatusBadge } from './enexia/Design';

export function ViewPicker() {
  const [view, select] = useState('List');
  return <section className="enx-surface" aria-label="View settings">
    <ChoiceGroup label="Layout">
      {['List', 'Board'].map(name => <button key={name} type="button"
        aria-pressed={view === name} onClick={() => select(name)}>{name}</button>)}
    </ChoiceGroup>
    <StatusBadge tone="current">{view}</StatusBadge>
  </section>;
}
```

A host may set --enx-brand and --enx-font on its wrapper. Recheck contrast
against light backgrounds and white text after changing the accent. Keep
authorization and navigation in the host adapter. A display label, badge or
filter never authorizes a route. Register and test a new application under
the identity and governance rules below before making it available.

## Verification and rollback

Run node --test scripts/enexia-contract.mjs in each checkout, then run
node scripts/enexia-release.mjs ../atlas from Memoire. Verify both host
builds and the paired Chrome pilot at the pinned revisions. Use synthetic
data only. Standard automated checks cover selected contrast pairs and
keyboard paths. Manual screen reader review is still recommended. Roll back
the two UI snapshots and their locks together. Phase 20 has no database change.


## Phase 19 · Isolated issuer only

Open **Enexia administration → Governance** in Memoire or Atlas. Each host
authenticates the caller independently. The shared issuer resolves the current
organization, provider, membership, role and client before applying a policy.

| Capability | Owner | Admin | Auditor | Member |
| --- | --- | --- | --- | --- |
| Read governance and download aggregate evidence | Yes | Yes | Yes | No |
| Change safeguards or confirm a review | Yes | No | No | No |
| Use features subject to existing access rules | Yes | Yes | Yes | Yes |

- **Pause connections** removes connected feature grants and peer launches for
  the whole organization. Pending launch hints are removed. Authorized users
  retain native app access and owners can resume via either host. Independent
  browser sessions and data remain in place.
- **Restrict AI** masks external generation and review agents at the issuer,
  including reservation and approval paths. Local briefs remain subject to
  existing access checks. Both controls default off and override configured
  grants. Lifting them restores only eligible operations. An external request
  already sent cannot be recalled.
- **Access review** records an owner's confirmation in the revision log.
  Check Members, Applications and Governance before confirming. The pilot
  review interval is 90 days. A later policy revision or changed directory
  scope makes the review due again. A due review is advisory and never grants
  or removes access. Reload on conflict or uncertain delivery.
- **Evidence** requires a new authorized read at the displayed revision.
  The enexia.governance.v1 JSON contains the canonical organization ID, UTC
  issue time, controls, review status, active role totals, assigned active
  accounts per app (including assignments retained while disabled), and
  continuity of the most recent 50 policy revisions. Counts can identify
  small groups. Store and expire downloads according to local policy.
  Names, user IDs, emails, scope digests, record content, prompts, credentials
  and raw audit details are excluded. The report is unsigned. Coverage counts
  cannot establish tamper resistance, legal compliance or certification.

### Adoption and rollback

Use a **fresh, disposable issuer** with the updated administration and analytics
initializers in the existing bootstrap order. Both hosts must use release 19.0.0.
Keep hosted integrations disabled until provisioning and recovery are rehearsed.
No in-place database upgrade is provided. Reverting just one host can break
the snapshot contract. To end the rehearsal, disable both isolated routes and
discard their disposable database. Restore the matching v18.0.1 pair with
its previous isolated database if needed. Never restore over live records.

### Integrating another application

Register the host in the reviewed app and identity directories. Add its own
issuer credential and server-side session checks before enabling it. Register
the client in the issuer allowlist and specify which app grants each new
workflow requires. The current workflow pair remains Memoire and Atlas.
Reuse governanceCommand, validateGovernance, evidence and validateEvidence
with an explicit released-app list. Bind the transport to the signed-in
organization. Validate scope and revision before sending any result. Reuse
Governance.tsx with host-specific confirmation and download callbacks.
Verify isolation, blocked operations, stale revisions, review expiry and
export redaction on two organizations before release. Adding a manifest
alone conveys no rights.


Memoire owns the source for this small release. Atlas vendors the same files so a
checkout needs neither a package token nor a network call to the other app.
Each host owns its own src/enexiaContext.ts adapter, sign-in, data scope, role
checks, domain model and deployment. The local app switcher uses only presentation data.
Keep organization and workspace IDs,
customer content, credentials and role decisions out of launch URLs. App links
grant no API rights. Every destination resolves its own session and membership.

## Historical integration baseline · 18.0.1

This review snapshot includes the original host prerequisites and the complete
Enexia stack. The original phase branches remain available for individual review.
Use one integration path only. Do not apply the snapshot a second time after
integrating the stack. No hosted rollout is part of this rehearsal.

| Host | Phase 1 prerequisite | Phase 18 source | Default branch included |
| --- | --- | --- | --- |
| Memoire | 89dd439a5ee726e6bec34d0b163e402409d2814a | 389642443b750018b0d54380df4369936500cd22 | master 8c2583c24afbfb8c899d6889620e2a753cc5fd2e |
| Atlas | a39c73291f0e0c2cb6995452a98b8e6c06e3b179 | e7e980906b1a1b8233ec560b2697cab8e4905d9e | main f7bd3e478427e6c309a195eb0f0bd2069f3775f0 |

Run `node --test scripts/enexia-contract.mjs` in each checkout and
`node scripts/enexia-release.mjs ../atlas` from Memoire. Memoire CI checks out
the exact candidate Atlas revision for the paired pilot. Its disposable database
and two Chrome sessions exercise this pair. Atlas also checks the older M03
receiver independently. Keep that compatibility check separate from pilot evidence.

A new catalog request clears the previous selection. Only the latest request
may populate the client. After any installation attempt that reaches the
transport, reload Home and create a new client, including on timeout. Verify
the target state before retrying. Receipts must preserve other installations
and the set of registered apps.

## Analytics in the isolated pilot

Choose a measure to compare two consecutive UTC periods. The counter covers both windows.
Teal marks show prior values at the same position in each window. Select one of the three
largest absolute differences to inspect both dates. Ties favor the latest date. A zero
baseline has no percentage. Missing days suppress comparison. The v14 schema stays unchanged.

In either app open Enexia Home → Unified analytics. Select an enrolled Atlas
workspace. Memoire uses the signed-in personal store. Atlas opens the active
workspace. Refresh rechecks the organization, policy revision, workspace and
both data sources. A failed check clears the panel. No background polling,
persistent dashboard cache, arbitrary queries or user filters are supported.

| Scope | Access | Memoire activity |
| --- | --- | --- |
| My activity | Connected members with analytics | Only the current person |
| Workspace totals | Owner, admin or auditor with both analytics switches | Active connected data owners for that exact organization, provider and workspace |

Atlas shows workspace totals in both views. It counts current published,
shareable, verified releases with evidence, excluding expired reviews.
Due covers today through day seven inclusive. The record mix counts distinct
stored references per person and kind. Two people can count the same account
twice. Saved links and watches can remain after withdrawal. These are operational
measures. They cannot estimate revenue, deal conversion or productivity.

History counts committed link and watch inserts plus completed approvals and
cancellations. Removal leaves the event in history. Duplicate receipts and
blocked proposals add nothing. Today is separate. Compare the last 7, 30 or 90
complete UTC days against the preceding equal period. Change is an absolute
difference. Approval share uses completed plus cancelled as the denominator.
Incomplete coverage and undefined ratios show a dash. The first capture day
and days before the last prerequisite switch are excluded. There is no backfill.
Historical totals reflect the current participating cohort. Removing a data
owner deletes that person's history. Small teams can make activity identifiable,
so enable workspace totals only with appropriate organizational approval.

### Setup and rollback

1. Use a fresh disposable issuer with the v14 bootstrap below. Install
   enexia/analytics.sql after enexia/entities.sql. Do not rerun initializers
   against an existing deployment. Provision both review and entity routes
   and explicitly register each data owner.
2. On both hosts add enexia.analytics.v1 to that route's workflows alongside
   atlas.reference.review.v1, enable entities and give the workspace a search
   label in Memoire. On the issuer insert the matching local org_id, provider_id
   and workspace_id into enexia_private.analytics_spaces.
3. The owner enables references, links, automation and Analytics · personal
   activity under Applications. Workspace totals require a separate owner
   switch. Both switches default off. Disable personal analytics to stop
   reporting and counters. Remove the enrollment to purge its daily counts.
   The pilot stores daily counts until removed. Define a retention policy
   and an upgrade migration before production.
4. Optional personal suggestions require the existing Copilot, insights,
   generation and per-organization Groq configuration. The consent preview
   shows all metric inputs. Each request checks the snapshot digest, consumes
   the shared budget and verifies the snapshot again before displaying advice.
   Team reports cannot request suggestions. Model output never drives writes.

To add an application, register an aggregate reader in analytics-server.mjs,
bind its route to the authenticated organization and workspace and validate
the projection in analytics.mjs and its declaration. Add a permission check,
a signed operation for remote reads, a display definition and paired isolation
tests. Update the release lock in both repositories. Keep new measures out of
the external summary until reviewed.

## Review agent in the isolated pilot

The first approved workflow turns a Copilot brief into a set of personal
Memoire watches for exact Atlas releases. In either app open a verified
release, choose Linked Memoire records → Review linked evidence and create
a local brief or ask Copilot. Preview watches uses the ranked record
positions, never model prose. Evidence gaps include both sides of a
conflict. Review dates includes dated documents in chronological order.
The planner removes duplicates and skips unavailable Memoire records.

1. Inspect the document versions, record names and existing watches.
   A preview stores a pending proposal for five minutes. A new preview
   supersedes the previous one for this user, workspace and version.
2. Choose Cancel proposal or Approve watches. The same signed-in person
   can open Check workflow status from the other app and decide there.
   Only approval can add watches. There is no automatic write, message,
   Plan edit or follow of a later release.
3. Check workflow status after an interruption. Do not retry blindly.
   The receipt shows what was added at approval. Refresh the watch list
   in Memoire to see current status or stop watching. The original review
   rules and five-watch limit still apply. No background worker runs.

Use a fresh disposable issuer. Load the watch and discovery scripts, v14
administration.sql, entities.sql, analytics.sql and the workspace hook in that order.
Enable the existing review workflow and entity route. Explicitly enroll
each initiating host by setting agents to true on that workspace in
ENEXIA_EXCHANGE_ROUTES. The issuer also needs an enexia.agent.review.v1
route for the same local organization, provider and workspace alongside
atlas.reference.review.v1 and enexia.entities.v1. Only the owner can enable
Review agent under Applications. It requires references, links, insights,
local Copilot, automation and the member's cross-app grant. External AI
is optional. Auditors and legacy sessions are excluded.

The agent route grants a separate, narrow write path through enexia_control
using the host's authenticated user and client credentials. Atlas never
receives the Memoire store key. Both hosts check live workspace membership,
source versions, evidence, route and policy before approval. The issuer
locks the private watch list and rechecks policy revision, graph, targets,
expiry, watch membership and capacity before inserting the batch and
receipt in one transaction. Repeated approvals cannot recreate removed
watches. The latest 20 proposals per user and release retain IDs, digests,
indexes, timestamps and app attribution. Prompts, answers, labels and
titles are excluded. Status is scoped to the current evidence and policy.
Turn off the owner switch before removing the agent route. Existing
approved watches stay under the user's control.

Both hosts accept POST at /api/enexia/agents (Atlas) and
/api/commercial?resource=enexia-agents (Memoire). The versioned requests
support propose, status, cancel and approve. Approval requires the exact
selection, server-issued proposal ID and explicit confirmation. To add
a workflow, register a versioned schema, bounded planner, receipt validator,
dedicated issuer permission and transaction handler. New hosts must also
bind their native session, organization, workspace and evidence readers.
Run paired denial, cancellation, expiry and concurrency tests before
enrolling any route.

## Copilot in the isolated pilot

Open Linked Memoire records → Review linked evidence on a verified Atlas
version. Choose a priority brief, evidence gaps or upcoming review dates.
Local mode orders the current viewer's linked records by signal or date.
It uses no language model. Each suggestion lists the actual record, link
relationships, release titles, versions and any review dates. A review
can contain up to 20 records and 4 releases. A brief shows up to 5 records.

The owner enables Copilot under Applications after references, entity
links and insights. Both new switches start off. External generation also
requires the separate external AI switch and ENEXIA_COPILOT_KEYS on the
server running the request, keyed by canonical organization UUID in a JSON
object. Provision a dedicated Groq key per organization in the secret store.
A missing key leaves local mode available. Never use a client env variable,
a general chat key or a default organization. Use a fresh isolated issuer
with the v14 administration.sql bootstrap and matching hosts. For existing
pilots, migrate the private usage table, its grants and the control RPC
together before switching on Copilot. Disable generation first on rollback.

Ask AI sends one explicitly approved question to Groq. The server includes
only the focus, UTC date and selected rows projected to numeric references,
record kinds, signals, relationships, review dates and evidence counts.
Question text is sent verbatim after trimming. Do not enter private data.
Provider processing and retention require operator review before enablement.
Generated suggestions may be wrong. They cannot read source text, call
tools, save tasks or change links. Review the draft before confirming a
clipboard copy, which includes names and titles and leaves the app.

Both hosts accept enexia.copilot.v1 POST requests through
/api/commercial?resource=enexia-copilot or /api/enexia/copilot. A request
contains the workspace, document version, preview digest, topic, mode,
question and consent. Each host reconstructs the viewer's report before
generation and again after it, checking both native access and policy.
The digest checks consistency only. The issuer reserves at most 6 calls
per UTC minute and 30 per UTC day per organization and member across both
hosts, including provider failures. It retains only time buckets and counts.
No automatic retry or fallback. The application keeps questions and replies
in memory until the review closes, expires or becomes hidden. Exclude
request and response bodies from infrastructure logs.

To integrate another application, implement the authenticated route and
native evidence reader in its own host. Bind load, check and reserve to
one server-resolved principal and organization. Register the new document
or record kinds explicitly in the evidence contract and issuer, then add
authorization, projection, citation and revocation fixtures for that app.
The shared Copilot adapter never accepts caller-supplied organization,
identity, endpoint, titles or document text. Run the release comparison,
contract tests and the paired pilot. CI uses a simulated model only.

## Review and recovery checks

The signed evidence operation in enexia/openapi.json checks the primary
version and up to three related versions in one Atlas query. Both hosts
need an explicit entity route. Atlas checks the managed insights grant
and native person and consumer roles. A missing primary fails the read.
Unavailable secondary versions leave no title or count. On transport,
format or policy failure discard the review and ask for a fresh read.
Never retry a mutation automatically. After an interrupted write reload
the link list or activity inbox before deciding to submit again.

Integration adapters cap decoded JSON bytes while streaming. The signed
exchange uses 16 KiB. Identity uses 64 KiB. Administration allows 128 KiB
for an insight graph and up to 512 KiB for larger directory responses.
Unknown features default to denied. Multi-step managed reads check the
effective grant and policy revision again before returning data. A policy
change may force a refresh even when the grant is restored immediately.

For a new adapter, add the operation to the positive registry, a scoped
release reader, strict wire fixtures and a denial case for both the human
and service roles. Check policy changes during requests. Include a
two-organization recovery scenario and keep the shared release lock in sync.

### Integration sequence

1. Keep the phase branches in dependency order. Verify prior draft heads
   and run each host's pull request checks on the intended base.
2. Check the exact Atlas commit in Memoire's paired validation and CI
   checkout. Run the shared release comparison and the isolated job on
   that pair. Repeat after changing either head. Never use hosted data.
3. The paired Chrome test mounts the production link and review components
   with synthetic sessions. A local transport connects both handlers to
   the disposable databases. It checks desktop, mobile, a second tenant,
   mid-request revocation and recovery. The identity provider is simulated.
4. Before enabling a staging route, check sign-in with the actual staging
   provider and run a restore drill there. Keep insights disabled during
   a mixed-version rollout. Disable insights first on rollback. Retain
   tenant bindings and link data. Do not relax membership checks.

## Private evidence review in the managed pilot

Use a fresh isolated issuer as described below. The organization owner must
enable Cross-app insights under Applications. This is off by default and
requires both links and references. The same personal grant, entity route
and workspace checks apply. In either app open Linked Memoire records on
a verified release, choose Review linked evidence and expand a result.
Needs review filters the list. Recheck fetches new evidence. Back to links
rechecks the live list before offering any changes.

The versioned enexia.insights.v1 POST takes only a workspace and an
app-qualified document version. Memoire uses /api/commercial?resource=enexia-insights
and Atlas uses /api/enexia/insights. A scoped issuer read groups the viewer's
links by exact Memoire revision. Each result starts on the current release.
At most three other recently linked releases are considered per request
within the same workspace. The hosts independently resolve those versions
and omit unavailable comparisons. Totals cover only verified sources.
The server rechecks the selected release and the issuer snapshot before
responding. No names or source IDs enter the signed Atlas resolve requests.

The rules use explicit relationship tags. Mixed means both supports and
contradicts on the same record revision, even if assigned to one document.
A contradiction alone, an unavailable record, supporting material due for
review within seven UTC days and context-only links also prompt a check.
Evidence counts belong to documents. They do not score a claim or determine
which source is correct. Reviews make no writes, use no model or external
analytics, and are discarded when hidden, closed or expired.

To onboard another product, register its entities and scoped grants first.
Supply principal-bound read, resolve and evidence adapters to the shared reviewLinks
function. Extend the positive allowlists and validators alongside the
issuer projection and add cross-tenant and revocation fixtures before
advertising the capability. No third app is enabled in v11.

## Private links in the managed pilot

Open a verified Atlas release, copy its reference and check it in Memoire
Business Vault. Choose Linked Memoire records. Search by record type and
name, review the relationship and confirm. Open the same release in Atlas
to view your backlinks. Either app can remove your links without deleting
the originals. Viewers can manage their own links without editing a release.
The three relationships describe the document relative to a Memoire record.

Install only on a fresh disposable issuer with Memoire tables. Load the
watch and discovery scripts, enexia/administration.sql, enexia/entities.sql
and the Memoire workspace hook. Use separate local IDs for each app. Enable
the references and links features and the member's cross-app grant. Set
entities to true on the corresponding ENEXIA_EXCHANGE_ROUTES entry on
both hosts. Provision a route with workflow_id enexia.entities.v1 on the
issuer for the exact local org, SAML provider and Atlas workspace. Enroll
each eligible personal data owner in enexia_private.entity_owners with
its local org_id and login user_id. No bindings are provisioned by default.
One personal data set belongs to one organization. Named workspaces have
independent data owners and are excluded from this adapter.

The v1 envelope has a versioned, app-qualified document and a workspace.
The server derives tenant and actor. Memoire alone can find and attach.
The catalog resolves accounts, contacts, stakeholders, opportunities and
knowledge notes. Only the selected name, kind, relation and an opaque edge
ID are projected to the same person in Atlas. No search query goes to Atlas.
Names are resolved on demand. A stale source becomes unavailable until
explicitly linked again. A changed or withdrawn Atlas release never falls
back to cached metadata. Search returns at most eight candidates, with
twenty private links per viewer and release. Changes are idempotent.

For another app, extend the entity registry and its declaration, provide
a scoped catalog or native document resolver and explicit route grants,
then exercise both authorization directions in the paired pilot before
activating the app. Schema registration grants no access.

## Workspace Home in the managed pilot

Use a fresh disposable issuer with the v14 administration initializer below.
On Memoire, compose both checks with scripts/staging/enexia-administration-hook.sql.
Set ENEXIA_WORKSPACE_ORIGINS on both staging servers to the same JSON object
mapping app keys to distinct HTTPS origins, including the host itself. Use
only approved staging roots without paths or credentials. Missing origins
disable those links. Standalone and demo clients retain the local switcher.

The grid opens Home. Each host contributes quick actions and current workspace
metrics. These stay in the host. The policy service intersects directory apps,
registered clients, organization switches and individual grants. Linked apps
also require the member's cross-app switch. Home never needs roster access.

A click checks membership, the current organization and policy revision again.
The issuer creates a random single-use routing hint with a 90 second lifetime.
A new launch supersedes the previous hint for the same user and target. The
target consumes the fragment on the root page before rendering a workspace.
The anonymous resolver only returns a public sign-in directory key. It cannot
create a session. A changed revision, suspension or lost grant invalidates
a pending hint. The destination always uses its own login and local roles.

The organization selector offers the existing public sign-in directory.
It makes no claim of membership in other organizations. A different selection
requires confirmation and a new SSO flow. Save work before leaving. Memoire
signs out its current local session first. Atlas replaces the cookie on success.
A failed or expired arrival leaves the application shell closed.

For a new host, add its registry entry, identity and policy adapter, approved
origin and target entry handler. Supply local actions to AppSwitcher. Keep
launch destinations server-controlled and add reciprocal and denial tests.

## Administration in isolated staging

The SAML issuer owns one policy per organization. Both hosts operate on the same
revision. The directory supplies existing identities. Owners grant access to
those identities and cannot create a new identity, modify themselves, or edit
another owner. Administrators can edit ordinary members and departments.
Auditors can inspect the console. Members have no console access. The role in
this console never replaces Atlas workspace roles or Memoire ownership rules.

Install `enexia/administration.sql` once in the isolated issuer database after
the membership and watch schemas. Require a unique (org_id,user_id) pair in
public.organization_memberships. Provision enexia_private.policies with the
issuer's local org_id, the shared canonical_id, label and permitted features.
The feature keys are references, automation, activity, discovery, links,
insights, copilot, generation and agents. Seed
entitlements for at least one active owner with both apps. Unassigned members
have no access. Directory provisioning and owner recovery stay out of band.
Use a fresh random 32-byte base64url secret per application and organization.
Insert only the SHA-256 digest of each encoded string in policy_clients. Configure
each server's ENEXIA_ADMIN_KEYS as its own canonical organization ID to secret
map. Enable ENEXIA_ADMIN_ENABLED=true on both staging servers with SSO enabled.
Never put credentials in Vite variables, URLs, logs or client storage.

Configure the staging PostgREST db-pre-request hook as public.enexia_pre_request
or call it from the existing hook. This guards Memoire data calls under enrolled
SAML providers. Preserve existing RLS. Native non-SAML accounts, service jobs,
offline copies and other storage services remain independently governed.
Use the hook and both server gates together. Do not roll back a server gate in
isolation. The isolated CI fixture installs the hook and uses synthetic identities.

An Atlas callback binds a short-lived proof to the verified SAML identity
before discarding issuer tokens. Subsequent console requests need a live local
session, the scoped client key and the bound proof. Signed service requests
can inspect feature grants but cannot edit policy. Memoire uses the login's
own JWT and checks the directory again. Suspension invalidates Atlas proofs.
All session checks are live. The interface refreshes on focus and at intervals.
Audit history stores each successful mutation in the same transaction, shows
the latest 50, and has no browser write path. A stale revision must be refreshed.

To add an app, register the host and its own client key, extend the app
allowlists in administration.sql, administration.mjs and platform.ts, bind
the app's own sessions, and verify denied access before enabling any grants.

## Search in staging

Search Enexia is a separate submit action in each existing search bar. Ordinary
typing stays local to the host. Each request searches one workspace and returns
at most five entries per source. Results expire after a minute and are cleared
on query changes, visibility loss or dismissal. There is no shared index.
Atlas matches published, verified and shareable titles, asset types and domains
with evidence and a valid review date. Memoire matches only the signed-in
person's synced note titles and categories explicitly selected in Business
Vault for this organization and workspace. Re-enable a changed note to see it
again. Never match private bodies, tags, CRM fields or evidence text.

For isolated staging only, enable SSO, exchange and the workflow gate. Add
`enexia.discovery.v1` to the chosen route workflows on both hosts. Give that
route a human-readable `searchLabel` in Memoire. Use the Phase 4 store key and
apply Memoire's scripts/staging/enexia-discovery.sql after the watches schema.
Bind the local organization, SAML provider and workspace in enexia_private.routes
under the new workflow ID. Provision the SHA-256 digest of a unique random
32-byte unpadded base64url credential (hash the encoded text) in
enexia_private.discovery_keys. Configure the corresponding Atlas server secret
in ATLAS_DISCOVERY_KEYS as a JSON map from workspace UUID to credential.
Never reuse a signing, consumer or watch credential. Remove a grant or the
database key to turn off discovery. No hosted data migration runs from either PR.

The Atlas coordinator checks the current person and consumer before and after
calling the restricted Memoire title RPC at the trusted issuer. The RPC verifies
the per-workspace capability and live Memoire membership. Failures discard the
whole federated response. Existing host searches stay available. The only
cross-app actions in results are explicit copies of a title or Atlas reference.
For a new source, add an authorized projection, register the source in the
contract and UI, and test denial and response limits in both hosts.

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

## Quarterly OKRs

On a fresh isolated issuer use the updated administration.sql and analytics.sql in the documented order.
In Unified analytics select personal or workspace totals and open Goals. Each quarter has one objective
per scope and workspace. Set one to four measures, with units in the names. Record actuals manually.
Results contribute equally, from zero at baseline to full credit at target in either direction.
Editing the definition creates a new version. The latest five snapshots include their own definitions.
Older versions remain in the private table while enrollment exists. Refresh before retrying a failed save.
Personal goals belong to the signed-in individual. Team access requires teamAnalytics and an owner,
admin or auditor role. Auditors can only read. Goals do not enter Copilot prompts or activity totals.

Additional hosts can reuse Goals.tsx and enexia.goals.v1 with a registered session adapter.
Dispatch goals and checkin through the authenticated analytics handler, verify workspace access and
policy revision, and use the issuer for compare-and-append. Never accept user or tenant IDs in goal input.
New apps still need explicit registration, issuer trust and integration tests.

## In-app automation

Use the updated administration.sql and analytics.sql in the fresh pilot bootstrap.
Unified analytics → Open alerts requires activity and analytics grants. Team totals additionally
require teamAnalytics and owner, admin or auditor access. Preferences always belong to the signed-in
recipient, including on team views. No team policy changes or background email delivery.
While open and visible the panel evaluates three threshold rules every minute. A hit produces
one item per rule. Read status lasts for that count until UTC midnight. Snooze lasts until UTC
midnight regardless of count. Mute persists. Saving a threshold enables the rule. Stale writes
require refresh. Days since check-in is zero without a current-quarter objective.
New registered hosts can reuse Notifications.tsx and enexia.notifications.v1 through a trusted
session adapter. Keep tenant and recipient derived from the session. Add new metric readers only
with explicit feature checks, scoped data access, schema validation and paired isolation tests.

## First-party App Marketplace

Open Enexia Home → App Marketplace. Search by name or purpose. Preview entries have no launch
or installation controls. Only owners manage registered peer apps. The active host stays enabled.
Enabling an app restores prior assignments. Disabling it preserves records and member assignments,
revokes pending launches through the policy revision and stops connected features. The admin audit
records both operations as app toggles. A stale revision requires reopening Home. Use the updated
administration.sql on a fresh isolated issuer. The pilot does not install remote code.

### TypeScript SDK v1

Import defineApps and marketplace from src/enexia/sdk.ts. The host supplies an authenticated
transport bound to the active organization. Use the signed-in workspace revision for each client.

```ts
const registry = defineApps({ ...apps, example: {
  name: 'Example', purpose: 'Review', available: false
} })
const client = marketplace(registry, host, home.active, home.revision,
  (body, signal) => workspaceRequest(host, token, body, signal))
const catalog = await client.list(signal)
// Only after the owner confirms a registered peer and the SDK loads its state:
await client.setInstalled(peerId, true, signal)
// Fetch a fresh Home before another action.
```

To release another app, register its ID, origins and session adapter on both hosts and the issuer,
add organization policy clients and explicit member assignments, and test isolated credentials,
revocation and launch validation before changing availability. Each workflow needs separate grants.
