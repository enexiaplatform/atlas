import { readJson } from "../enexia/transport.mjs";
import { currentGrant, permits } from "../enexia/administration.mjs";
import express from "express";
import { exact, results, uuid, validateInput } from "../enexia/contracts.mjs";
import { fail, first, rows } from "./db.mjs";

// A dedicated title-only capability for each workspace. Only the configured SSO
// issuer can receive it. Never forward a browser credential or the signing key.
export function discoveryProvider(env, exchange, send) {
  const issuer = env.ATLAS_SUPABASE_URL;
  const apiKey = env.ATLAS_SUPABASE_ANON_KEY;
  const routes = JSON.parse(env.ENEXIA_EXCHANGE_ROUTES);
  const keys = JSON.parse(env.ATLAS_DISCOVERY_KEYS || "{}");
  const active = new Map();
  const used = new Set([env.ENEXIA_SSO_SECRET, ...routes.flatMap(r => [r.secret, r.consumerKey])]);
  for (const { workspaceId, organizationId } of routes) {
    const grant = exchange.searchRoute(organizationId, workspaceId);
    if (!grant || !keys[workspaceId]) continue;
    const key = keys[workspaceId];
    if (!apiKey || typeof key !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(key)
        || Buffer.from(key, "base64url").toString("base64url") !== key || used.has(key))
      throw Error("Invalid discovery configuration");
    used.add(key);
    active.set(workspaceId, { ...grant, key, organizationId });
  }
  function enabled(org, workspace) {
    return active.has(workspace) && active.get(workspace).organizationId === org;
  }
  async function notes(organizationId, workspaceId, subject, query) {
    if (!enabled(organizationId, workspaceId) || !subject?.startsWith(issuer + "#")) unavailable();
    const { key, providerId } = active.get(workspaceId);
    const userId = uuid(subject.slice(issuer.length + 1));
    const response = await send(issuer + "/rest/v1/rpc/enexia_discover", {
      method: "POST", cache: "no-store", redirect: "error", credentials: "omit",
      headers: { apikey: apiKey, "Content-Type": "application/json", "x-enexia-discovery": key },
      body: JSON.stringify({ p_provider: providerId, p_workspace: workspaceId, p_user: userId, p_query: query }),
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) unavailable();
    const data = await readJson(response);
    if (!Array.isArray(data) || data.length > 5) unavailable();
    return data.map(row => {
      exact(row, ["id", "title", "category"]);
      return { ...row, source: "memoire", version: null, domain: null };
    });
  }
  return { enabled, notes };
}

function unavailable() { fail(404, "Search unavailable"); }

async function atlasTitles(c, query) {
  // Match only fields that may actually be returned. Private contents, tags and
  // evidence text cannot make a result appear, even indirectly via ranking.
  return rows(c, `
    select 'atlas' as source, a.id, a.title, a.asset_type as category, a.domain, a.version
    from knowledge_assets a
    where a.workspace_id = scope() and a.lifecycle_status = 'Published'
      and a.classification = 'Shareable' and a.verification_status = 'Verified'
      and (a.next_review_at is null or a.next_review_at >= (now() at time zone 'UTC')::date)
      and exists (select 1 from evidence_records e where e.workspace_id=a.workspace_id and e.asset_id=a.id)
      and length(a.title) between 1 and 160 and length(a.asset_type) between 1 and 160
      and length(a.domain) between 1 and 160
      and strpos(folded(a.title || ' ' || a.asset_type || ' ' || a.domain), folded($1)) > 0
    order by (folded(a.title)=folded($1)) desc, (strpos(folded(a.title),folded($1))=1) desc,
      (strpos(folded(a.title),folded($1))>0) desc, folded(a.title), a.id limit 5`, [query]);
}

export async function discover(db, exchange, authorize, workspaceId, query) {
  // Do not hold a database connection during the provider round trip.
  const actor = await db.tx(authorize);
  let notes;
  try {
    notes = await exchange.discovery.notes(actor.organizationId, workspaceId, actor.subject, query);
  } catch { unavailable(); }
  return db.tx(async c => {
    const fresh = await authorize(c);
    if (fresh.subject !== actor.subject || fresh.organizationId !== actor.organizationId
        || ((actor.policy || fresh.policy) && !currentGrant(actor.policy, fresh.policy, "discovery"))) unavailable();
    const data = { items: [...await atlasTitles(c, query), ...notes] };
    results(data);
    return data;
  });
}

export function mountDiscovery(app, db, auth, sso, exchange, scopePerson) {
  app.post("/api/enexia/discover", express.json({ limit: "2kb", inflate: false }), async (req, res) => {
    if (req.headers.host !== new URL(sso.origin).host || req.headers.origin !== sso.origin ||
        req.headers.authorization !== undefined || !req.is("application/json") || Object.keys(req.query).length)
      fail(403, "Invalid search request");
    const { workspaceId, ...payload } = req.body ?? {};
    try { uuid(workspaceId); validateInput("search", payload); }
    catch { fail(400, "Invalid search request"); }
    const authorize = async c => {
      const p = await auth(c, req, true);
      const organizationId = p.organization?.id;
      if (p.kind !== "person" || !organizationId || !permits(p.policy, "discovery") || !exchange.discovery.enabled(organizationId, workspaceId))
        unavailable();
      const grant = exchange.searchRoute(organizationId, workspaceId);
      if (!grant || grant.localId !== sso.localId(organizationId)) unavailable();
      const { subject } = await first(c, "select subject from principals where id=$1", [p.id]);
      await scopePerson(c, subject, workspaceId, grant.localId, grant.consumerId);
      return { subject, organizationId, policy: p.policy };
    };
    res.json(await discover(db, exchange, authorize, workspaceId, payload.query));
  });
}
