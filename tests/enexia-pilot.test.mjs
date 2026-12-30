import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createExchange } from "../enexia/exchange.mjs";
import { fixture } from "../scripts/enexia-idp-fixture.mjs";
import { startPilot } from "./enexia-pilot.mjs";

test("isolated Atlas pilot scopes SSO and signed reads to each tenant", async (t) => {
  const idp = fixture({ apiKey: "sb_publishable_fixture" });
  const organizations = [
    { ...idp.org, userId: idp.userId },
    { ...idp.org, name: "Second lab", id: randomUUID(), providerId: randomUUID(), userId: randomUUID() },
  ];
  const { issuer, fetchImpl } = idp;
  const { origin, teams, send, close } = await startPilot({ issuer, organizations, fetchImpl });
  t.after(close);
  const [a, b] = teams;
  await assert.rejects(send("https://other.example.test/api/me"), /Outside Atlas pilot/);
  await assert.rejects(send(origin + "/api/me", { headers: { host: "other.example.test" } }),
    /Outside Atlas pilot/);
  const start = await send(origin + "/api/enexia/start", {
    method: "POST", headers: { origin }, body: new URLSearchParams({ organizationId: idp.org.id }),
  });
  assert.equal(start.status, 303);
  const code = idp.login(start.headers.get("location"));
  const callback = await send(origin + "/api/enexia/callback?code=" + code, {
    headers: { cookie: start.headers.getSetCookie()[0].split(";")[0] },
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("location"), "/");
  const cookie = callback.headers.getSetCookie().find((s) => s.startsWith("atlas_session=")).split(";")[0];
  const me = () => send(origin + "/api/me", { headers: { cookie } });
  assert.deepEqual((await (await me()).json()).workspaces.map((w) => w.id), [a.pin.workspaceId]);
  assert.equal((await send(origin + "/api/me")).status, 401);
  assert.equal((await send(origin + "/api/v1/workspaces/" + b.pin.workspaceId + "/assets",
    { headers: { cookie } })).status, 404);

  const client = createExchange({
    app: "memoire", origin: "https://memoire-staging.example.test", issuer, organizations,
    routes: teams.map((team) => team.route), workflowsEnabled: true, fetchImpl: send,
  });
  const [alice, bob] = organizations.map(({ id, providerId, userId }) => ({
    organizationId: id, providerId, userId, subject: issuer + "#" + userId,
    expiresAt: Math.floor(Date.now() / 1000) + 300,
  }));
  assert.equal((await client.call("resolve", alice, a.pin)).title, "Pilot reference · " + idp.org.name);
  assert.equal((await client.call("inspect", bob, b.pin)).status, "current");
  // Keep the signature and workspace valid so Atlas itself has to reject the foreign asset.
  const foreign = client.prepare("resolve", alice, { ...b.pin, workspaceId: a.pin.workspaceId });
  await assert.rejects(send(foreign.url, { headers: { cookie } }), /No cookies in signed exchange/);
  assert.equal((await send(foreign.url, {
    method: "POST", headers: foreign.headers, body: JSON.stringify(foreign.body),
  })).status, 404);
  const inbox = (body = { action: "inbox", workspaceId: a.pin.workspaceId }) =>
    send(origin + "/api/enexia/inbox", {
      method: "POST", headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const feed = async () => {
    const response = await inbox();
    assert.equal(response.status, 200);
    return (await response.json()).items;
  };
  assert.equal((await inbox({ action: "inbox", workspaceId: b.pin.workspaceId })).status, 404);
  assert.equal((await inbox({ action: "read", ...a.pin, kind: "due", principalId: bob.userId })).status, 400);
  assert.equal((await inbox({ action: "read", ...b.pin, kind: "due" })).status, 404);
  const [notice] = await feed();
  assert.equal(notice.state, "due");
  assert.deepEqual(notice.reads, []);
  assert.ok(notice.title);
  const read = () => client.call("seen", alice, { ...a.pin, kind: "due" });
  const receipt = await read();
  assert.equal(receipt.reads.length, 1);
  assert.equal(receipt.reads[0].source, "memoire");
  assert.deepEqual((await read()).reads, receipt.reads);
  assert.deepEqual((await feed())[0].reads, receipt.reads);
  assert.deepEqual((await client.call("activity", bob, b.pin)).reads, []);
  const search = (user, pin, query) => client.call("search", user, { workspaceId: pin.workspaceId, query });
  const native = (body) => send(origin + "/api/enexia/discover", {
    method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const input = { workspaceId: a.pin.workspaceId, query: "PILOT" };
  const hits = await search(alice, a.pin, "pilot");
  assert.deepEqual(hits.items.map(i => i.id), [a.pin.assetId]);
  assert.deepEqual(await (await native(input)).json(), hits);
  assert.equal((await native({ ...input, workspaceId: b.pin.workspaceId })).status, 404);
  assert.equal((await native({ ...input, userId: bob.userId })).status, 400);
  assert.deepEqual((await search(alice, a.pin, "private")).items, []);
  assert.deepEqual((await search(alice, a.pin, "pilot%")).items, []);
  await assert.rejects(search(alice, b.pin, "pilot"));
  await a.withdraw();
  assert.deepEqual((await search(alice, a.pin, "pilot")).items, []);
  const [changed] = await feed();
  assert.equal(changed.state, "changed");
  assert.equal(changed.title, null);
  assert.equal(changed.reads.some(r => r.kind === "changed"), false);
  assert.equal((await inbox({ action: "read", ...a.pin, kind: "due" })).status, 409);
  assert.equal((await inbox({ action: "read", ...a.pin, kind: "changed" })).status, 200);
  const history = await client.call("activity", alice, a.pin);
  assert.equal(history.title, null);
  assert.equal(history.reads.find(r => r.kind === "changed").source, "atlas");
  assert.equal((await client.call("inspect", alice, a.pin)).status, "invalidated");
  await a.revokePerson();
  assert.equal((await native(input)).status, 401);
  await assert.rejects(search(alice, a.pin, "pilot"));
  assert.equal((await inbox()).status, 401);
  await assert.rejects(client.call("activity", alice, a.pin));
  await assert.rejects(client.call("seen", alice, { ...a.pin, kind: "changed" }));
  assert.equal((await me()).status, 401);
  await assert.rejects(client.call("inspect", alice, a.pin));
  assert.equal((await client.call("inspect", bob, b.pin)).status, "current");
  await b.revokeConsumer();
  await assert.rejects(search(bob, b.pin, "pilot"));
  await assert.rejects(client.call("activity", bob, b.pin));
  await assert.rejects(client.call("inspect", bob, b.pin));
});

test("managed Atlas sessions recheck app policy, admin rights and individual cross-app grants", async t => {
  const idp = fixture({ apiKey: "sb_publishable_fixture" });
  const { issuer, fetchImpl } = idp;
  const organizations = [{ ...idp.org, userId: idp.userId }];
  let ticket, suspended = false, revise = false;
  const rights = { role: "auditor", revision: 1, organization: "Example", features: ["references"] };
  async function controlFetch(url, options) {
    assert.equal(url, issuer + "/rest/v1/rpc/enexia_control");
    const { p_command, p_organization, p_user } = JSON.parse(options.body);
    assert.equal(p_user, idp.userId);
    assert.equal(p_organization, idp.org.id);
    if (p_command.action === "bind") {
      assert.ok(options.headers.Authorization);
      ticket = options.headers["x-enexia-ticket"];
      return Response.json(rights);
    }
    assert.equal(options.headers.Authorization, undefined);
    if (suspended) return new Response(null, { status: 403 });
    if (p_command.action === "inspect") return Response.json({ features: rights.features });
    assert.ok(ticket && ticket === options.headers["x-enexia-ticket"]);
    if (p_command.action === "access") return Response.json(rights);
    if (p_command.action === "insights") {
      if (revise) { rights.revision++; revise = false; }
      const { id, version } = p_command.request.document;
      assert.equal(id, teams[0].pin.assetId);
      return Response.json([{ kind: "account", label: "Example",
        observations: [{ assetId: id, version, relation: "supports" }] }]);
    }
    if (p_command.action === "entities") {
      assert.equal(p_command.request.action, "list");
      assert.equal(p_command.request.document.id, teams[0].pin.assetId);
      return Response.json({ schema: "enexia.entities.v1", items: [] });
    }
    if (["snapshot", "evidence"].includes(p_command.action)) return Response.json({
      ...rights, actor: p_user, members: [], audit: [], apps: ["atlas"], departments: [],
      governance: { organizationId: p_organization, pauseConnections: false, restrictAI: false,
        reviewedAt: null, reviewedRevision: null, current: false, scope: "a".repeat(64) },
    });
    return new Response(null, { status: 403 });
  }
  const { origin, teams, send, close } = await startPilot({ issuer, organizations, fetchImpl, controlFetch });
  t.after(close);
  const start = await send(origin + "/api/enexia/start", {
    method: "POST", headers: { origin }, body: new URLSearchParams({ organizationId: idp.org.id }),
  });
  assert.equal(start.status, 303);
  const code = idp.login(start.headers.get("location"));
  const callback = await send(origin + "/api/enexia/callback?code=" + code, {
    headers: { cookie: start.headers.getSetCookie()[0].split(";")[0] },
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get("location"), "/");
  const cookie = callback.headers.getSetCookie().find((s) => s.startsWith("atlas_session=")).split(";")[0];
  const me = () => send(origin + "/api/me", { headers: { cookie } });
  const control = (body, extra = {}) => send(origin + "/api/enexia/admin", {
    method: "POST", headers: { cookie, origin, "content-type": "application/json", ...extra },
    body: JSON.stringify(body),
  });
  const snapshot = { action: "snapshot" };
  assert.equal((await control(snapshot)).status, 200);
  const evidence = { action: "evidence", revision: 1, expected: idp.org.id };
  const evidenceResponse = await control(evidence);
  assert.equal(evidenceResponse.status, 200);
  const projection = await evidenceResponse.json();
  assert.equal(projection.schema, "enexia.governance.v1");
  assert.equal(projection.status.organizationId, idp.org.id);
  assert.ok(!JSON.stringify(projection).includes(idp.userId));
  assert.equal((await control({ ...evidence, expected: randomUUID() })).status, 403);
  assert.equal((await control({ ...evidence, action: "guard", key: "restrictAI", enabled: true })).status, 403);
  assert.equal((await control({ ...snapshot, userId: randomUUID() })).status, 400);
  assert.equal((await control({ action: "bind" })).status, 400);
  assert.equal((await control(snapshot, { origin: "https://foreign.example.test" })).status, 403);
  assert.equal((await control({ action: "department", revision: 1, name: "Test" })).status, 403);
  const client = createExchange({
    app: "memoire", origin: "https://memoire-staging.example.test", issuer, organizations,
    routes: teams.map(t => t.route), workflowsEnabled: true, fetchImpl: send,
  });
  const session = { organizationId: idp.org.id, userId: idp.userId, providerId: idp.org.providerId,
    subject: issuer + "#" + idp.userId, expiresAt: Math.floor(Date.now() / 1000) + 300 };
  assert.ok((await client.call("resolve", session, teams[0].pin)).title);
  await assert.rejects(client.call("inspect", session, teams[0].pin));
  const links = (extra = {}, headers = {}) => send(origin + "/api/enexia/links", {
    method: "POST", headers: { cookie, origin, "content-type": "application/json", ...headers },
    body: JSON.stringify({ schema: "enexia.entities.v1", action: "list", workspaceId: teams[0].pin.workspaceId,
      document: { app: "atlas", kind: "document", id: teams[0].pin.assetId, version: teams[0].pin.version }, ...extra }),
  });
  assert.equal((await links()).status, 404);
  rights.features.push("links");
  assert.equal((await (await me()).json()).workspaces[0].entities, true);
  assert.deepEqual(await (await links()).json(), { schema: "enexia.entities.v1", items: [] });
  assert.equal((await links({ action: "find", kind: "contact", query: "Pilot" })).status, 400);
  assert.equal((await links({ organizationId: randomUUID() })).status, 400);
  assert.equal((await links({ workspaceId: randomUUID() })).status, 404);
  assert.equal((await links({}, { origin: "https://foreign.example.test" })).status, 403);
  assert.equal((await control({ action: "entities", request: {} })).status, 400);
  const review = (patch = {}, extra = {}) => send(origin + "/api/enexia/insights", {
    method: "POST", headers: { cookie, origin, "content-type": "application/json", ...extra },
    body: JSON.stringify({ schema: "enexia.insights.v1", workspaceId: teams[0].pin.workspaceId,
      document: { app: "atlas", kind: "document", id: teams[0].pin.assetId, version: teams[0].pin.version }, ...patch }),
  });
  assert.equal((await review()).status, 404);
  assert.equal((await me()).status, 200);
  const related = await teams[0].compare();
  const batch = { ...teams[0].pin, related: [
    { assetId: related.assetId, version: related.version },
    { assetId: related.assetId, version: related.version + 1 },
    { assetId: randomUUID(), version: related.version },
  ] };
  await assert.rejects(client.call("evidence", session, batch));
  rights.features.push("insights");
  const evidenceResult = await client.call("evidence", session, batch);
  assert.equal(evidenceResult.current.evidenceCount, 1);
  assert.equal(evidenceResult.related.length, 1);
  assert.equal(evidenceResult.related[0].metadata.title, "Independent assessment");
  assert.doesNotMatch(JSON.stringify(evidenceResult), /Private|claim|passage/);
  await teams[0].withdraw(related);
  assert.deepEqual((await client.call("evidence", session, batch)).related, []);
  await assert.rejects(client.call("evidence", session, { ...related, related: [] }));
  revise = true;
  assert.equal((await review()).status, 404);
  assert.equal(revise, false);
  assert.equal((await (await me()).json()).workspaces[0].insights, true);
  assert.equal((await review({ workspaceId: randomUUID() })).status, 404);
  assert.equal((await review({ subject: idp.userId })).status, 400);
  assert.equal((await review({}, { origin: "https://foreign.example.test" })).status, 403);
  assert.equal((await control({ action: "insights", request: {} })).status, 400);
  const report = await (await review()).json();
  assert.equal(report.records[0].signal, "due");
  assert.equal(report.sources[0].evidenceCount, 1);
  rights.features = ["references", "insights"];
  assert.equal((await review()).status, 404);
  rights.features = [];
  await assert.rejects(client.call("resolve", session, teams[0].pin));
  assert.equal((await me()).status, 200);
  suspended = true;
  assert.equal((await me()).status, 401);
  assert.equal((await control(snapshot)).status, 403);
  assert.equal((await send(origin + "/api/v1/workspaces/" + teams[0].pin.workspaceId + "/assets",
    { headers: { cookie } })).status, 401);
});
