import { analyticsRequest } from "../enexia/analytics.mjs";
import { runAnalytics } from "../enexia/analytics-server.mjs";
import { agentRequest } from "../enexia/agents.mjs";
import { runAgent } from "../enexia/agent-server.mjs";
import { createCopilot } from "../enexia/copilot-server.mjs";
import { copilotRequest, reviewFor } from "../enexia/copilot.mjs";
import { insightRequest, reviewLinks } from "../enexia/insights.mjs";
import { entityCommand } from "../enexia/entities.mjs";
import { currentGrant, permits } from "../enexia/administration.mjs";
import { discoveryProvider, discover, mountDiscovery } from "./discovery.mjs";
import express from "express";
import { createExchange } from "../enexia/exchange.mjs";
import { exact, uuid, validateInput } from "../enexia/contracts.mjs";
import { activityItem, reviewState } from "../enexia/workflows.mjs";
import { fail, first, rows, scoped } from "./db.mjs";

export function atlasExchange(env, send = fetch, modelFetch = fetch) {
  if (!env.ENEXIA_EXCHANGE_ENABLED || env.ENEXIA_EXCHANGE_ENABLED === "false") return null;
  if (env.ENEXIA_EXCHANGE_ENABLED !== "true" ||
      env.ATLAS_ENVIRONMENT !== "staging" || env.ENEXIA_SSO_ENABLED !== "true")
    throw Error("Atlas exchange requires staging SSO");
  const exchange = createExchange({
    app: "atlas", ssoSecret: env.ENEXIA_SSO_SECRET,
    workflowsEnabled: env.ENEXIA_WORKFLOWS_ENABLED === "true",
    routes: JSON.parse(env.ENEXIA_EXCHANGE_ROUTES),
    origin: env.ENEXIA_APP_ORIGIN,
    issuer: env.ATLAS_SUPABASE_URL,
    organizations: JSON.parse(env.ENEXIA_ORGANIZATIONS),
  });
  return { ...exchange, copilot: createCopilot(env, modelFetch), discovery: discoveryProvider(env, exchange, send) };
}

function unavailable() {
  fail(404, "Reference unavailable");
}

async function authorize(c, auth, req, sso, verified, operation) {
  const { request, consumerId, subject, localOrganizationId } = verified;
  const service = await auth(c, req);
  if (service.kind !== "consumer" || service.id !== consumerId ||
      sso.localId(request.organizationId) !== localOrganizationId) unavailable();

  if (["evidence", "portfolio"].includes(operation) && !sso.policy) unavailable();
  if (sso.policy) {
    const feature = { portfolio: "analytics", evidence: "insights", resolve: "references", events: "references", inspect: "automation",
      seen: "activity", activity: "activity", search: "discovery" }[operation];
    try {
      const rights = await sso.policy({ organizationId: request.organizationId, subject }, { action: "inspect" });
      if (!permits(rights, feature)) unavailable();
    } catch { unavailable(); }
  }
  await scopePerson(c, subject, request.workspaceId, localOrganizationId, service.id);
  return { subject, organizationId: request.organizationId };
}

async function scopePerson(c, subject, workspaceId, localOrganizationId, consumerId) {
  // Resolve both live grants. Neither a service credential alone nor an arbitrary
  // actor ID from the caller may select the human workspace scope.
  const member = await first(c, `
    select person.id
    from principals person
    join memberships human on human.principal_id = person.id
    join workspaces w on w.id = human.workspace_id
    join memberships service on service.workspace_id = w.id
    where person.subject = $1 and person.kind = 'person'
      and w.id = $2 and w.organization_id = $3
      and human.role in ('viewer','editor','reviewer')
      and service.principal_id = $4 and service.role = 'consumer'`,
    [subject, workspaceId, localOrganizationId, consumerId]);
  if (!member) unavailable();
  const role = await scoped(c, member.id, workspaceId);
  if (role === "consumer") unavailable();
}

// One PostgreSQL snapshot for all the exact revisions in this workspace.
// Only a confirmed absence drops a secondary. An execution error aborts the review.
async function evidence(c, { assetId, version, related }) {
  const requested = [{ assetId, version }, ...related];
  const found = await rows(c, `
    select a.id as "assetId", a.version, a.title, a.domain, a.asset_type as "assetType",
      to_char(a.next_review_at, 'YYYY-MM-DD') as "reviewDate",
      (select count(*)::int from evidence_records e
       where e.workspace_id = a.workspace_id and e.asset_id = a.id) as "evidenceCount"
    from jsonb_to_recordset($1::jsonb) as pin("assetId" uuid, version int)
    join knowledge_assets a on a.id=pin."assetId" and a.version=pin.version
    where a.workspace_id = scope()
      and a.lifecycle_status = 'Published' and a.classification = 'Shareable'
      and a.verification_status = 'Verified'
      and (a.next_review_at is null or a.next_review_at >= (now() at time zone 'UTC')::date)`,
    [JSON.stringify(requested)]);
  const releases = new Map();
  for (const { assetId: id, version: rev, ...meta } of found)
    if (meta.evidenceCount > 0) releases.set(id + "/" + rev, meta);
  const current = releases.get(assetId + "/" + version);
  if (!current) unavailable();
  return { current, related: related.flatMap(pin => {
    const metadata = releases.get(pin.assetId + "/" + pin.version);
    return metadata ? [{ ...pin, metadata }] : [];
  }) };
}

// Aggregates only. Apply the same evidence and lifecycle filters as the
// release reader, under both native grants and the scoped human principal.
async function portfolio(c, { asOf }) {
  const counts = await first(c, `
    with eligible as (
      select a.id, a.next_review_at, count(*) as items
      from knowledge_assets a join evidence_records e on e.workspace_id=a.workspace_id and e.asset_id=a.id
      where a.workspace_id=scope() and a.lifecycle_status='Published'
        and a.classification='Shareable' and a.verification_status='Verified'
        and (a.next_review_at is null or a.next_review_at >= $1::date)
      group by a.id,a.next_review_at
    )
    select count(*)::int as releases, coalesce(sum(items),0)::int as evidence,
      (count(*) filter(where next_review_at <= $1::date + 7))::int as due,
      (count(*) filter(where next_review_at is null))::int as undated
    from eligible`, [asOf]);
  return { asOf, ...counts };
}

async function resolve(c, pin) {
  return (await evidence(c, { ...pin, related: [] })).current;
}

async function readPins(c, { assetId = null, version = null, after = "0" }, center = false) {
  // The consumer's ordinary feed hides withdrawals. Use the human member's
  // scoped outbox but disclose only the first invalidation of a past release.
  // Read the release, first change and live version in one database snapshot.
  // Apply "after" outside the LIMIT so later private edits stay invisible.
  return rows(c, `
    select a.id is not null as live, v.asset_id as "assetId", v.version as release,
           to_char(v.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "releasedAt",
           case when $4::boolean then a.title end as title,
           case when $4::boolean then (
             select coalesce(jsonb_agg(jsonb_build_object('source',r.source,'kind',r.kind,
               'at',to_char(r.read_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
               order by r.read_at,r.kind),'[]'::jsonb)
             from enexia_reads r where r.workspace_id=v.workspace_id and r.principal_id=actor()
               and r.asset_id=v.asset_id and r.version=v.version
           ) end as reads,
           to_char(a.next_review_at, 'YYYY-MM-DD') as "reviewDate",
           a.next_review_at < (now() at time zone 'UTC')::date as expired,
           i.event_id as id, i.seq::text as seq, i.asset_version as version,
           to_char(i.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "occurredAt"
    from knowledge_asset_versions v
    left join lateral (
      select event_id, seq, asset_version, occurred_at
      from integration_events
      where workspace_id = v.workspace_id and asset_id = v.asset_id and asset_version > v.version
      order by seq limit 1
    ) i on i.seq > $3::bigint
    left join knowledge_assets a
      on a.workspace_id = v.workspace_id and a.id = v.asset_id and a.version = v.version
      and a.lifecycle_status = 'Published' and a.classification = 'Shareable'
      and a.verification_status = 'Verified'
      and exists (select 1 from evidence_records e
                  where e.workspace_id = a.workspace_id and e.asset_id = a.id)
    where v.workspace_id = scope() and ($1::uuid is null or (v.asset_id = $1 and v.version = $2))
      and v.snapshot->>'lifecycle_status' = 'Published'
      and v.snapshot->>'classification' = 'Shareable'
      and v.snapshot->>'verification_status' = 'Verified'
      and jsonb_array_length(v.snapshot->'evidence') > 0
      and (v.snapshot->>'next_review_at' is null or
           left(v.snapshot->>'next_review_at', 10)::date >= (v.created_at at time zone 'UTC')::date)
    order by v.created_at desc,v.asset_id,v.version desc limit 30`,
    [assetId, version, after, center]);
}

async function readPin(c, input, center = false) {
  const [pin] = await readPins(c, input, center);
  if (!pin) unavailable();
  return pin;
}

function signal(pin) {
  const { id, seq, version: revision, occurredAt, live, reviewDate, expired } = pin;
  const event = id ? { id, seq, version: revision, occurredAt } : null;
  if (event) return { status: "invalidated", event };
  if (!live) unavailable();
  return { status: expired ? "expired" : "current", reviewDate };
}

async function events(c, input) {
  const { id, seq, version, occurredAt } = await readPin(c, input);
  const event = id ? { id, seq, version, occurredAt } : null;
  const { after } = input;
  return { events: event ? [event] : [], next: event?.seq ?? after };
}

async function inspect(c, input) {
  return signal(await readPin(c, input));
}

function project(pin) {
  const observation = signal(pin);
  const title = observation.status === "current" && pin.title?.trim() && pin.title.length <= 240
    ? pin.title : null;
  return { signal: observation, releasedAt: pin.releasedAt, reads: pin.reads, title };
}

async function activity(c, input) {
  return project(await readPin(c, input, true));
}

async function acknowledge(c, input, source) {
  // Same transaction lock as Atlas version writers, including for viewer receipts.
  await c.query("select pg_advisory_xact_lock(hashtextextended(scope()::text,7629714))");
  const current = await inspect(c, input);
  if (reviewState(current, input.version).state !== input.kind)
    fail(409, "Refresh notifications");
  await c.query(`insert into enexia_reads(workspace_id,principal_id,asset_id,version,kind,source)
    values(scope(),actor(),$1,$2,$3,$4) on conflict do nothing`,
    [input.assetId, input.version, input.kind, source]);
  return activity(c, input);
}

function inboxRoute(app, db, auth, sso, exchange, host) {
  app.post("/api/enexia/inbox", express.json({ limit: "8kb", inflate: false }), async (req, res) => {
    if (req.headers.host !== host || req.headers.origin !== sso.origin ||
        req.headers.authorization !== undefined || !req.is("application/json") ||
        Object.keys(req.query).length) fail(403, "Invalid inbox request");
    const { action, workspaceId, ...pin } = req.body ?? {};
    try {
      uuid(workspaceId);
      if (action === "read") validateInput("seen", pin);
      else if (action === "inbox") exact(pin, []);
      else throw Error();
    } catch { fail(400, "Invalid inbox request"); }
    const result = await db.tx(async (c) => {
      const p = await auth(c, req, true);
      if (!p.organization || p.kind !== "person" || !permits(p.policy, "activity") ||
          !exchange.centerEnabled(p.organization.id, workspaceId)) unavailable();
      const role = await scoped(c, p.id, workspaceId);
      const org = await first(c, "select organization_id from atlas.workspace_context()");
      if (role === "consumer" || org?.organization_id !== sso.localId(p.organization.id)) unavailable();
      if (action === "read") {
        await acknowledge(c, pin, "atlas");
        return { ok: true };
      }
      const releases = await readPins(c, {}, true);
      return { items: releases.filter(row => row.id || row.live).map(row =>
        activityItem({ workspaceId, assetId: row.assetId, version: row.release }, project(row))) };
    });
    res.json(result);
  });
}

// Backlinks belong to the viewer. Even a workspace editor cannot select
// another person's records. Only Memoire can offer and approve candidates.
function mountEntityLinks(app, db, auth, sso, exchange, sessionId, host) {
  const json = express.json({ limit: "2kb", inflate: false });
  const handle = operation => async (req, res) => {
    const analytics = operation === "analytics";
    const agent = operation === "agents";
    const assisting = operation === "copilot";
    const reviewing = operation !== "links";
    res.set("Cache-Control", "private, no-store");
    if (req.headers.host !== host || req.headers.origin !== sso.origin ||
        req.headers.authorization !== undefined || !req.is("application/json") || Object.keys(req.query).length ||
        (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))
      fail(403, "Invalid link request");
    let input;
    try { input = analytics ? analyticsRequest(req.body) : agent ? agentRequest(req.body) : assisting ? copilotRequest(req.body) : reviewing ? insightRequest(req.body) : entityCommand("atlas", req.body); }
    catch { fail(400, "Invalid link request"); }
    const { workspaceId, document } = input;
    const anchor = analytics ? null : { assetId: document.id, version: document.version };
    const feature = analytics ? (input.scope === "team" ? "teamAnalytics" : "analytics") : agent ? "agents" : assisting ? (input.mode === "groq" ? "generation" : "copilot") : reviewing ? "insights" : "links";
    const authorizeLink = async (c, pin, reader = resolve) => {
      const p = await auth(c, req, true);
      const organizationId = p.organization?.id;
      const grant = exchange.entityRoute(organizationId, workspaceId);
      if (!grant || !sso.policy || !permits(p.policy, feature) || p.kind !== "person" ||
          grant.localId !== sso.localId(organizationId)) unavailable();
      const { subject } = await first(c, "select subject from principals where id=$1", [p.id]);
      await scopePerson(c, subject, workspaceId, grant.localId, grant.consumerId);
      const metadata = pin ? await reader(c, pin) : null;
      return { actor: { organizationId, subject }, policy: p.policy, metadata };
    };
    const { actor, policy, metadata } = await db.tx(c => authorizeLink(c, anchor));
    const check = async (pin, reader) => {
      const fresh = await db.tx(c => authorizeLink(c, pin, reader));
      if (fresh.actor.subject !== actor.subject || fresh.actor.organizationId !== actor.organizationId
          || !currentGrant(policy, fresh.policy, feature)) unavailable();
      return fresh.metadata;
    };
    if (reviewing) {
      try {
        const principal = { ...actor, session: sessionId(req) };
        if (analytics) {
          const report = await runAnalytics(input, {
            rights: policy, organizationId: actor.organizationId, copilot: exchange.copilot,
            enabled: exchange.analyticsEnabled(actor.organizationId, workspaceId),
            portfolio: query => check(query, portfolio), check: () => check(null),
            policy: command => sso.policy(principal, command),
          });
          return res.json(report);
        }
        const load = onPins => reviewLinks(reviewFor(input), {
          onPins,
          read: request => sso.policy(principal, { action: "insights", request }),
          resolve: assisting || agent ? () => check(anchor) : async () => metadata,
          evidence: input => check(input, evidence),
        });
        const issue = command => sso.policy(principal, command);
        const context = { rights: policy, load, check: () => check(anchor) };
        const result = agent ? await runAgent(input, {
          ...context, issue, enabled: exchange.agentEnabled(actor.organizationId, workspaceId),
          inspect: pin => check(pin, inspect),
        }) : assisting ? await exchange.copilot.run(input, {
          ...context, organizationId: actor.organizationId, reserve: issue,
        }) : await load();
        await check(anchor);
        return res.json(result);
      } catch { unavailable(); }
    }
    let result;
    try {
      result = await sso.policy({ ...actor, session: sessionId(req) }, { action: "entities", request: input });
    } catch { unavailable(); }
    await check(anchor);
    res.json(result);
  };
  for (const operation of ["links", "insights", "copilot", "agents", "analytics"])
    app.post("/api/enexia/" + operation, json, handle(operation));
}

export function mountExchange(app, db, auth, sso, exchange, sessionId) {
  if (!sso) throw Error("Atlas exchange requires SSO");
  const host = new URL(sso.origin).host;
  app.use("/api/enexia/v1", express.json({ limit: "8kb", inflate: false }),
    (error, _req, res, _next) => {
      res.status(error.status === 413 ? 413 : 400).json({ error: "Invalid exchange request" });
    });
  inboxRoute(app, db, auth, sso, exchange, host);
  if (sso.policy) mountEntityLinks(app, db, auth, sso, exchange, sessionId, host);
  mountDiscovery(app, db, auth, sso, exchange, scopePerson);
  const seen = (c, input) => acknowledge(c, input, "memoire");
  for (const [operation, read] of Object.entries({ portfolio, evidence, resolve, events, inspect, activity, seen, search: discover })) {
    app.post("/api/enexia/v1/" + operation, async (req, res) => {
      if (req.headers.host !== host || req.headers.origin !== undefined ||
          req.headers.cookie !== undefined || req.headers["sec-fetch-site"] !== undefined ||
          !/^Bearer [A-Za-z0-9_-]{43}$/.test(req.headers.authorization || "") ||
          !req.is("application/json") || Object.keys(req.query).length)
        fail(403, "Invalid exchange request");
      let verified;
      try {
        if (Buffer.byteLength(JSON.stringify(req.body)) > 8192) throw Error();
        verified = exchange.verify(operation, req.body, req.headers);
      } catch {
        fail(403, "Invalid exchange request");
      }
      const check = c => authorize(c, auth, req, sso, verified, operation);
      const { workspaceId, payload } = verified.request;
      const data = operation === "search"
        ? await discover(db, exchange, check, workspaceId, payload.query)
        : await db.tx(async c => { await check(c); return read(c, payload); });
      res.json(exchange.respond(verified.request, data));
    });
  }
}
