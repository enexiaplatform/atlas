import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { createExchange } from "../enexia/exchange.mjs";
import { workflowId } from "../enexia/workflows.mjs";
import { application } from "../server/app.mjs";
import { opaque, provision, scoped } from "../server/db.mjs";
import { atlasExchange } from "../server/enexia-exchange.mjs";
import { atlasIdentity } from "../server/enexia-sso.mjs";
import { change, create } from "../server/vault.mjs";

// Run through Express, the actual signed transport, a restricted native gateway
// and PGlite. No remote connection or shared checkpoint is needed.
export async function verifyAtlasExchange(db, gateway, disabledUrl) {
  const issuer = "https://id.example.test";
  const userId = randomUUID();
  const subject = issuer + "#" + userId;
  const { admin, member, consumer, other } = await db.tx(async (c) => {
    const admin = await provision(c, "Test org", "Reviewer");
    const createMember = (name, role) => provision(c, "", name, role, admin.workspace);
    const member = await createMember("Delegated person", "viewer");
    const consumer = await createMember("Memoire", "consumer");
    const other = await createMember("Another consumer", "consumer");
    await c.query("update principals set subject=$1 where id=$2", [subject, member.user]);
    return { admin, member, consumer, other };
  });
  const workspaceId = admin.workspace;
  const transact = (run, owner = admin) => db.tx(async (c) => {
    await scoped(c, owner.user, owner.workspace, true);
    return run(c);
  });
  const publish = (classification, next_review_at = null, owner = admin) => transact(async (c) => {
    const asset = await create(c, owner.org, {
      title: "Shareable title", domain: "Market Intelligence", asset_type: "Research Report",
      classification, next_review_at, description: "Internal text",
    });
    const proof = await change(c, "reviewer", asset.id, asset.version, "evidence", {
      source: "Unshared source", passage: "Private evidence", claim: "Private claim", kind: "Fact",
    });
    const review = await change(c, "reviewer", asset.id, proof.version, "review", {
      lifecycle_status: "In Review", verification_status: "Unverified",
    });
    const published = await change(c, "reviewer", asset.id, review.version, "review", {
      lifecycle_status: "Published", verification_status: "Unverified",
    });
    return change(c, "reviewer", asset.id, published.version, "review", {
      lifecycle_status: "Published", verification_status: "Verified",
    });
  }, owner);
  const eligible = await publish("Shareable", "2099-01-01");
  const overdue = await publish("Shareable", "2020-01-01");
  const expired = await publish("Shareable", "2020-01-01");
  // Only this fixture was eligible when released. Use a fixed UTC timestamp
  // well before its review date, without changing the process or database clock.
  await db.tx((c) => c.query(`
    update knowledge_asset_versions set created_at = timestamptz '2019-12-01 12:00:00+00'
    where workspace_id = $1 and asset_id = $2 and version = $3`,
    [workspaceId, expired.id, expired.version]));
  const internal = await publish("Workspace");
  const unrelated = await db.tx((c) => provision(c, "Other org", "Other reviewer"));
  const foreign = await publish("Shareable", null, unrelated);
  const organizationId = randomUUID();
  const providerId = randomUUID();
  const org = { id: organizationId, localId: admin.org, providerId,
    apps: ["memoire", "atlas"], name: "Test org" };
  const route = { organizationId, workspaceId, consumerId: consumer.user, workflows: [workflowId],
    atlasOrigin: "https://atlas-staging.vercel.app", secret: opaque() };
  const env = {
    ATLAS_ENVIRONMENT: "staging", ENEXIA_SSO_ENABLED: "true", ENEXIA_EXCHANGE_ENABLED: "true",
    ENEXIA_WORKFLOWS_ENABLED: "true",
    ENEXIA_APP_ORIGIN: route.atlasOrigin, ATLAS_SUPABASE_URL: issuer,
    ATLAS_SUPABASE_ANON_KEY: "synthetic", ENEXIA_SSO_SECRET: opaque(),
    ENEXIA_ORGANIZATIONS: JSON.stringify([org]), ENEXIA_EXCHANGE_ROUTES: JSON.stringify([route]),
  };
  const delegation = { userId, subject, organizationId, providerId,
    expiresAt: Math.floor(Date.now() / 1000) + 300 };
  const sender = (entry = route, consumerKey = consumer.key, fetchImpl) => createExchange({
    app: "memoire", origin: "https://memoire-staging.vercel.app", issuer, organizations: [org], fetchImpl,
    workflowsEnabled: true, routes: [{ ...entry, consumerKey }],
  });
  const client = sender();
  const pin = { workspaceId, assetId: eligible.id, version: eligible.version };
  const resolve = (input = pin) => client.prepare("resolve", delegation, input);
  const inspect = (input = pin) => client.prepare("inspect", delegation, input);
  const events = (after = "0", input = pin) =>
    client.prepare("events", delegation, { ...input, after });

  assert.equal(atlasExchange({}), null);
  assert.throws(() => atlasExchange({ ...env, ATLAS_ENVIRONMENT: "production" }));
  assert.throws(() => atlasExchange({ ...env, ENEXIA_SSO_ENABLED: "false" }));
  assert.equal((await fetch(disabledUrl + "/api/enexia/v1/resolve", { method: "POST" })).status, 404);
  assert.equal((await fetch(disabledUrl + "/api/enexia/v1/inspect", { method: "POST" })).status, 404);

  const serve = async (settings) => {
    const server = application(gateway, {
      sso: atlasIdentity(settings), exchange: atlasExchange(settings),
    }).listen(0, "127.0.0.1");
    await new Promise((done) => server.once("listening", done));
    return server;
  };
  const server = await serve(env);
  const close = (listener) => new Promise((done) => listener.close(done));
  const send = (prepared, extra = {}, listener = server) =>
    new Promise((done, reject) => {
      const target = new URL(prepared.url);
      const req = request({
        hostname: "127.0.0.1", port: listener.address().port, path: target.pathname, method: "POST",
        headers: { ...prepared.headers, host: target.host, ...extra },
      }, (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => {
          try {
            assert.equal(res.headers["cache-control"], "no-store");
            assert.doesNotMatch(data, /Private evidence|Private claim|Unshared source|Internal text/);
            done({ status: res.statusCode, body: JSON.parse(data) });
          } catch (error) { reject(error); }
        });
      });
      req.on("error", reject);
      req.end(JSON.stringify(prepared.body));
    });
  try {
    const wire = sender(route, consumer.key, async (url, init) => {
      const res = await send({ url, headers: init.headers, body: JSON.parse(init.body) });
      return Response.json(res.body, { status: res.status });
    });
    const metadata = await send(resolve());
    assert.equal(metadata.status, 200, JSON.stringify(metadata.body));
    assert.deepEqual(metadata.body.message.data, {
      title: eligible.title, domain: eligible.domain, assetType: eligible.asset_type,
      evidenceCount: 1, reviewDate: "2099-01-01",
    });
    assert.deepEqual(await wire.call("resolve", delegation, pin), metadata.body.message.data);
    assert.deepEqual((await send(events())).body.message.data, { events: [], next: "0" });
    assert.equal(client.canWatch(delegation, workspaceId), true);
    assert.deepEqual(await wire.call("inspect", delegation, pin),
      { status: "current", reviewDate: "2099-01-01" });
    const expiredPin = { workspaceId, assetId: expired.id, version: expired.version };
    assert.equal((await send(resolve(expiredPin))).status, 404);
    assert.deepEqual(await wire.call("inspect", delegation, expiredPin),
      { status: "expired", reviewDate: "2020-01-01" });
    assert.deepEqual((await send(events("0", expiredPin))).body.message.data, { events: [], next: "0" });
    // A global opt-out or an unregistered route disables only inspection.
    const legacyRoute = { ...route, workflows: undefined };
    assert.equal(sender(legacyRoute).canWatch(delegation, workspaceId), false);
    for (const settings of [
      { ...env, ENEXIA_WORKFLOWS_ENABLED: undefined },
      { ...env, ENEXIA_EXCHANGE_ROUTES: JSON.stringify([legacyRoute]) },
    ]) {
      const gated = await serve(settings);
      try {
        assert.equal((await send(inspect(), {}, gated)).status, 403);
        assert.equal((await send(resolve(), {}, gated)).status, 200);
        assert.equal((await send(events(), {}, gated)).status, 200);
      } finally {
        await close(gated);
      }
    }
    assert.equal((await send({ ...resolve(), url: inspect().url })).status, 403);
    assert.equal((await send(sender(route, other.key).prepare("inspect", delegation, pin))).status, 404);
    const wrongService = sender(route, other.key).prepare("resolve", delegation, pin);
    assert.equal((await send(wrongService)).status, 404);
    for (const headers of [
      { authorization: "Bearer " + other.key },
      { authorization: "Bearer " + member.key },
      { authorization: "invalid" }, { host: "other.invalid" },
      { "x-enexia-signature": "invalid" }, { cookie: "untrusted=1" },
      { origin: route.atlasOrigin },
    ]) {
      assert.ok((await send(resolve(), headers)).status >= 400);
      assert.ok((await send(inspect(), headers)).status >= 400);
    }
    const oversized = resolve();
    assert.equal((await send({ ...oversized, body: { value: "x".repeat(9000) } })).status, 413);
    const unknownWorkspace = { ...route, workspaceId: unrelated.workspace };
    for (const operation of ["resolve", "inspect"]) {
      const invalidScope = sender(unknownWorkspace).prepare(operation, delegation,
        { workspaceId: unrelated.workspace, assetId: foreign.id, version: foreign.version });
      assert.equal((await send(invalidScope)).status, 403);
    }
    const mismatched = await serve({ ...env, ENEXIA_ORGANIZATIONS:
      JSON.stringify([{ ...org, localId: randomUUID() }]) });
    try {
      assert.ok((await send(resolve(), {}, mismatched)).status >= 400);
      assert.equal((await send(inspect(), {}, mismatched)).status, 404);
    } finally {
      await close(mismatched);
    }
    for (const rejected of [
      { ...pin, assetId: overdue.id }, { ...pin, assetId: internal.id },
      { ...pin, version: eligible.version - 1 }, { ...pin, version: 1 },
      { ...pin, assetId: randomUUID() }, { ...pin, assetId: foreign.id, version: foreign.version },
    ]) {
      assert.equal((await send(resolve(rejected))).status, 404);
      assert.equal((await send(events("0", rejected))).status, 404);
      assert.equal((await send(inspect(rejected))).status, 404);
    }

    // A withdrawal invalidates the pin once. Later private edits produce no public events.
    const withdrawal = await transact((c) => change(c, "reviewer", pin.assetId, pin.version, "review", {
      lifecycle_status: "Draft", verification_status: "Unverified",
    }));
    await transact((c) => change(c, "reviewer", pin.assetId, withdrawal.version, "edit", {
      title: "Internal text", domain: eligible.domain, asset_type: eligible.asset_type,
    }));
    assert.equal((await send(resolve())).status, 404);
    const data = (await send(events())).body.message.data;
    assert.deepEqual(await wire.call("events", delegation, { ...pin, after: "0" }), data);
    assert.equal(data.events.length, 1);
    assert.equal(data.events[0].version, withdrawal.version);
    assert.equal(data.next, data.events[0].seq);
    assert.deepEqual(await wire.call("inspect", delegation, pin),
      { status: "invalidated", event: data.events[0] });
    assert.deepEqual((await send(events())).body.message.data, data);
    assert.deepEqual((await send(events(data.next))).body.message.data, { events: [], next: data.next });
    // Even an overdue pin reports the first change, never its former metadata.
    const retired = await transact((c) => change(c, "reviewer", expired.id, expired.version, "review", {
      lifecycle_status: "Draft", verification_status: "Unverified",
    }));
    const retirement = (await send(events("0", expiredPin))).body.message.data.events[0];
    assert.equal(retirement.version, retired.version);
    assert.deepEqual(await wire.call("inspect", delegation, expiredPin),
      { status: "invalidated", event: retirement });
    const live = await publish("Shareable");
    const current = { ...pin, assetId: live.id };
    const prepared = resolve(current);
    const pendingInspection = inspect(current);
    assert.equal((await send(prepared)).status, 200);
    assert.deepEqual(await wire.call("inspect", delegation, current), { status: "current", reviewDate: null });
    for (const [principal, role] of [[member, "viewer"], [consumer, "consumer"]]) {
      await db.tx((c) => c.query("delete from memberships where workspace_id=$1 and principal_id=$2",
        [workspaceId, principal.user]));
      assert.equal((await send(prepared)).status, 404);
      assert.equal((await send(events())).status, 404);
      assert.equal((await send(pendingInspection)).status, 404);
      assert.equal((await send(inspect())).status, 404);
      await db.tx((c) => c.query("insert into memberships values($1,$2,$3)",
        [workspaceId, principal.user, role]));
    }
    assert.equal((await send(resolve(current))).status, 200);
    assert.equal((await send(pendingInspection)).status, 200);
    await db.tx((c) => c.query("delete from credentials where principal_id=$1", [consumer.user]));
    assert.equal((await send(prepared)).status, 401);
    assert.equal((await send(pendingInspection)).status, 401);
  } finally {
    await close(server);
  }
}
