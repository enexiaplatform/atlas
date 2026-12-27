// Disposable Atlas server for the two-repository integration test.
import { once } from "node:events";
import { request } from "node:http";
import { createIdentity } from "../enexia/identity.mjs";
import { analyticsId, searchId } from "../enexia/contracts.mjs";
import { activityId, workflowId } from "../enexia/workflows.mjs";
import { application } from "../server/app.mjs";
import { first, opaque, openDb, provision, scoped } from "../server/db.mjs";
import { atlasExchange } from "../server/enexia-exchange.mjs";
import { atlasIdentity } from "../server/enexia-sso.mjs";
import { change, create } from "../server/vault.mjs";

const origin = "https://atlas-staging.example.test";

async function seedTeam(db, issuer, org) {
  const { admin, person, consumer } = await db.tx(async (c) => {
    const admin = await provision(c, org.name, "Pilot reviewer");
    const subject = issuer + "#" + org.userId;
    const known = await first(c, "select id from principals where subject=$1", [subject]);
    let person = known?.id;
    if (person) {
      await c.query("insert into memberships values($1,$2,'viewer')", [admin.workspace, person]);
    } else {
      person = (await provision(c, "", "Pilot reader", "viewer", admin.workspace)).user;
      await c.query("update principals set subject=$1 where id=$2", [subject, person]);
    }
    const consumer = await provision(c, "", "Memoire", "consumer", admin.workspace);
    return { admin, person, consumer };
  });
  const workspaceId = admin.workspace;
  const write = (run) => db.tx(async (c) => {
    await scoped(c, admin.user, workspaceId, true);
    return run(c);
  });
  const publish = title => write(async (c) => {
    let asset = await create(c, admin.org, {
      title, domain: "Market Intelligence", asset_type: "Research Report",
      classification: "Shareable", description: "Private pilot notes",
      next_review_at: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    });
    asset = await change(c, "reviewer", asset.id, asset.version, "evidence", {
      source: "Private source", passage: "Private evidence", claim: "Private claim", kind: "Fact",
    });
    for (const [lifecycle_status, verification_status] of [
      ["In Review", "Unverified"], ["Published", "Unverified"], ["Published", "Verified"],
    ]) {
      asset = await change(c, "reviewer", asset.id, asset.version, "review",
        { lifecycle_status, verification_status });
    }
    return { workspaceId, assetId: asset.id, version: asset.version };
  });
  const pin = await publish("Pilot reference · " + org.name);
  const revoke = (id) => db.tx(async (c) => {
    await c.query("delete from memberships where workspace_id=$1 and principal_id=$2", [workspaceId, id]);
  });
  return {
    localId: admin.org, pin, searchKey: opaque(), controlKey: opaque(),
    route: {
      organizationId: org.id, workspaceId, entities: true, agents: true, atlasOrigin: origin, workflows: [workflowId, activityId, searchId, analyticsId],
      consumerId: consumer.user, consumerKey: consumer.key, secret: opaque(),
    },
    compare: () => publish("Independent assessment"),
    withdraw: (target = pin) => write(async (c) => {
      await change(c, "reviewer", target.assetId, target.version, "review",
        { lifecycle_status: "Draft", verification_status: "Unverified" });
    }),
    revokePerson: () => revoke(person),
    revokeConsumer: () => revoke(consumer.user),
  };
}

// Keep the signed Host, but never connect to a URL supplied by the caller.
// No cookie jar or redirect following. Only explicit Atlas login/session cookies.
function loopback(server) {
  return async (url, options) => {
    const input = new Request(url, options);
    const target = new URL(input.url);
    if (target.origin !== origin || !target.pathname.startsWith("/api/") ||
        (input.headers.has("host") && input.headers.get("host") !== target.host))
      throw Error("Outside Atlas pilot");
    if (input.headers.has("cookie") && target.pathname.startsWith("/api/enexia/v1/"))
      throw Error("No cookies in signed exchange");
    const body = input.body ? Buffer.from(await input.arrayBuffer()) : undefined;
    const headers = Object.fromEntries(input.headers);
    headers.host = target.host;
    return new Promise((resolve, reject) => {
      const req = request({
        hostname: "127.0.0.1", port: server.address().port, agent: false,
        path: target.pathname + target.search, method: input.method, headers, signal: input.signal,
      }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("error", reject);
        res.on("end", () => {
          const headers = new Headers();
          for (let i = 0; i < res.rawHeaders.length; i += 2)
            headers.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
          const empty = input.method === "HEAD" || [204, 205, 304].includes(res.statusCode);
          resolve(new Response(empty ? null : Buffer.concat(chunks), { status: res.statusCode, headers }));
        });
      });
      req.on("error", reject);
      req.end(body);
    });
  };
}

export async function startPilot({ issuer, organizations, fetchImpl, controlFetch, modelFetch, modelKeys, searchFetch = async () => Response.json([]) }) {
  if (typeof fetchImpl !== "function" || fetchImpl === globalThis.fetch)
    throw Error("An offline identity fixture is required");
  const db = await openDb(); // PGlite in memory. migrate() resolves SQL relative to server/db.mjs.
  let server;
  async function close() {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await db.close();
  }
  try {
    await db.migrate();
    const teams = [];
    for (const org of organizations) teams.push(await seedTeam(db, issuer, org));
    const env = {
      ENEXIA_COPILOT_KEYS: modelKeys,
      ATLAS_ENVIRONMENT: "staging", ATLAS_SUPABASE_URL: issuer,
      ATLAS_SUPABASE_ANON_KEY: "sb_publishable_fixture",
      ENEXIA_SSO_ENABLED: "true", ENEXIA_APP_ORIGIN: origin, ENEXIA_SSO_SECRET: opaque(),
      ENEXIA_WORKSPACE_ORIGINS: JSON.stringify({ atlas: origin, memoire: "https://memoire-staging.vercel.app" }),
      ENEXIA_EXCHANGE_ENABLED: "true", ENEXIA_WORKFLOWS_ENABLED: "true",
      ENEXIA_ORGANIZATIONS: JSON.stringify(organizations.map(({ userId, ...org }, i) =>
        ({ ...org, localId: teams[i].localId }))),
      ...(controlFetch ? { ENEXIA_ADMIN_ENABLED: "true",
        ENEXIA_ADMIN_KEYS: JSON.stringify(Object.fromEntries(teams.map(t => [t.route.organizationId, t.controlKey]))) } : {}),
      ATLAS_DISCOVERY_KEYS: JSON.stringify(Object.fromEntries(teams.map(t => [t.pin.workspaceId, t.searchKey]))),
      ENEXIA_EXCHANGE_ROUTES: JSON.stringify(teams.map(({ route: { consumerKey, ...route } }) => route)),
    };
    const sso = atlasIdentity(env, (config) => createIdentity({ ...config, fetchImpl }), controlFetch);
    server = application(db, { sso, exchange: atlasExchange(env, searchFetch, modelFetch) }).listen(0, "127.0.0.1");
    await once(server, "listening");
    return { origin, teams, send: loopback(server), close };
  } catch (error) {
    await close();
    throw error;
  }
}
