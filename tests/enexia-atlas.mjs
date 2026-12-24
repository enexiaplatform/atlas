import { fixture } from "../scripts/enexia-idp-fixture.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { digest, opaque, provision } from "../server/db.mjs";
import { application } from "../server/app.mjs";
import { atlasIdentity } from "../server/enexia-sso.mjs";
import { createIdentity } from "../enexia/identity.mjs";

export async function verifyAtlasSso(db, gateway, legacyUrl, pilot) {
  const issuer = "https://auth.invalid";
  const user = randomUUID();
  const subject = issuer + "#" + user;
  const selected = { id: randomUUID(), localId: pilot.admin.org, name: "Demo org", providerId: randomUUID(), apps: ["atlas"] };
  const legacy = opaque();
  const person = await db.tx(async (c) => {
    const actor = await provision(c, "", "SSO fixture", "viewer", pilot.admin.workspace);
    await c.query("insert into memberships values($1,$2,'reviewer')", [pilot.unrelated.workspace, actor.user]);
    await c.query("insert into sessions values($1,$2,now()+interval '1 hour')", [digest(legacy), actor.user]);
    return actor;
  });
  let app;
  const server = createServer((req, res) => app(req, res)).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const origin = base.replace("http:", "https:");
  const expiresAt = Math.floor(Date.now() / 1000) + 240;
  const idp = fixture({ issuer, userId: user, org: selected, claims: { exp: expiresAt } });
  const env = {
    ATLAS_ENVIRONMENT: "staging", ENEXIA_SSO_ENABLED: "true",
    ENEXIA_APP_ORIGIN: origin, ATLAS_SUPABASE_URL: issuer,
    ATLAS_SUPABASE_ANON_KEY: idp.apiKey, ENEXIA_SSO_SECRET: idp.secret,
    ENEXIA_ORGANIZATIONS: JSON.stringify([selected]),
  };
  const call = (path, headers = {}, options = {}) =>
    fetch(base + path, { headers, redirect: "manual", ...options });
  const start = (id = selected.id, from = origin) => call("/api/enexia/start",
    { origin: from }, { method: "POST", body: new URLSearchParams({ organizationId: id }) });
  const cookieOf = (response, name) => response.headers.getSetCookie()
    .find((line) => line.startsWith(name + "="))?.split(";")[0];
  async function authorize() {
    const response = await start();
    assert.equal(response.status, 303);
    const code = idp.login(response.headers.get("location"));
    assert.match(response.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Lax/);
    return { cookie: cookieOf(response, "__Host-atlas-enexia-pkce"), code };
  }
  const finish = ({ cookie, code }, query = "?code=" + code) =>
    call("/api/enexia/callback" + query, { cookie });
  const setSubject = (value) => db.tx((c) =>
    c.query("update principals set subject=$1 where id=$2", [value, person.user]));
  try {
    assert.equal(atlasIdentity({}), null);
    assert.throws(() => atlasIdentity({ ...env, ATLAS_ENVIRONMENT: "production" }));
    const sso = atlasIdentity(env, (config) => createIdentity({ ...config, fetchImpl: idp.fetchImpl }));
    app = application(gateway, { sso, previewUser: person.user });
    const config = await (await call("/api/config")).json();
    assert.deepEqual(config.enexiaOrganizations, [{ id: selected.id, name: selected.name }]);
    assert.equal(config.pilot, false);
    assert.equal((await call("/api/session", {}, { method: "POST" })).status, 403);
    assert.equal((await call("/api/me", { cookie: "atlas_session=" + legacy })).status, 401);
    assert.equal((await call("/api/me", { authorization: "Bearer " + person.key })).status, 401);
    assert.equal((await call("/api/me", { authorization: "Bearer " + pilot.consumer.key })).status, 200);
    assert.equal((await start(randomUUID())).status, 403);
    assert.equal((await start(selected.id, "https://untrusted.invalid")).status, 403);
    assert.equal((await finish(await authorize(), "?code=fixture-code&code=other")).headers.get("location"), "/?enexia=denied");
    const unmapped = await finish(await authorize());
    assert.equal(unmapped.headers.get("location"), "/?enexia=denied");
    assert.equal(cookieOf(unmapped, "atlas_session"), undefined);

    await setSubject(subject);
    const attempt = await authorize();
    const result = await finish(attempt);
    assert.equal(result.headers.get("location"), "/");
    assert.match(result.headers.get("set-cookie"), /HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await finish(attempt)).headers.get("location"), "/?enexia=denied");
    const cookie = cookieOf(result, "atlas_session");
    assert.match(cookie, /^atlas_session=e1\.[A-Za-z0-9_-]{43}\.[a-f0-9]{64}$/);
    const { rows: [record] } = await db.tx((c) => c.query(
      "select extract(epoch from expires_at)::bigint as expires_epoch from sessions where digest=$1",
      [digest(cookie.split("=")[1])]));
    assert.equal(Number(record.expires_epoch), expiresAt);
    const headers = { cookie };
    assert.equal((await fetch(legacyUrl + "/api/me", { headers })).status, 401);
    const me = await (await call("/api/me", headers)).json();
    assert.equal(me.organization.id, selected.id);
    assert.deepEqual(me.workspaces.map((w) => w.id), [pilot.admin.workspace]);
    assert.equal(me.subject, undefined);
    const prefix = "/api/v1/workspaces/";
    assert.equal((await call(prefix + pilot.admin.workspace + "/overview", headers)).status, 200);
    assert.equal((await call(prefix + pilot.unrelated.workspace + "/overview", headers)).status, 404);
    assert.equal((await call(prefix + pilot.admin.workspace + "/assets", headers, { method: "POST" })).status, 403);
    await setSubject(null);
    assert.equal((await call("/api/me", headers)).status, 401);
    await setSubject(subject);
    await db.tx((c) => c.query("delete from memberships where workspace_id=$1 and principal_id=$2",
      [pilot.admin.workspace, person.user]));
    assert.equal((await (await call("/api/config", headers)).json()).signedIn, false);
    assert.equal((await call("/api/me", headers)).status, 401);
    assert.equal((await call(prefix + pilot.admin.workspace + "/overview", headers)).status, 401);
    assert.equal((await call("/api/session", headers, { method: "DELETE" })).status, 200);
    const remaining = await db.tx((c) => c.query("select 1 from sessions where digest=$1",
      [digest(cookie.split("=")[1])]));
    assert.equal(remaining.rows.length, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
