import { policyClient } from "../enexia/administration.mjs";
import express from "express";
import { createIdentity } from "../enexia/identity.mjs";
import { digest, fail, first, opaque } from "./db.mjs";

const callbackPath = "/api/enexia/callback";
const transaction = "__Host-atlas-enexia-pkce";
const cookieOptions = {
  path: "/", sameSite: "lax", secure: true, httpOnly: true,
};

export function atlasIdentity(env, initialize = createIdentity, send = fetch) {
  if (!env.ENEXIA_SSO_ENABLED || env.ENEXIA_SSO_ENABLED === "false") return null;
  if (env.ENEXIA_SSO_ENABLED !== "true" || env.ATLAS_ENVIRONMENT !== "staging")
    throw Error("Enexia SSO requires an explicit staging configuration");
  const organizations = JSON.parse(env.ENEXIA_ORGANIZATIONS);
  const identity = initialize({
    app: "atlas", origin: env.ENEXIA_APP_ORIGIN, issuer: env.ATLAS_SUPABASE_URL,
    apiKey: env.ATLAS_SUPABASE_ANON_KEY, secret: env.ENEXIA_SSO_SECRET,
    callbackPath, organizations,
  });
  return {
    policy: policyClient({ env, app: "atlas", issuer: env.ATLAS_SUPABASE_URL,
      apiKey: env.ATLAS_SUPABASE_ANON_KEY, organizations, send }),
    origin: identity.origin,
    list: () => identity.list(),
    localId: (id) => identity.localId(id),
    start: (id) => identity.start(id),
    finish: (code, cookie) => identity.finish(code, cookie),
    // This fingerprint only locates the binding. The server checks the digest of
    // the ENTIRE session cookie against the live session before resolving it.
    binding(nonce, subject, id) {
      const org = organizations.find((o) => o.id === id);
      if (!org || !subject || !subject.startsWith(env.ATLAS_SUPABASE_URL + "#"))
        return null;
      return digest(JSON.stringify([nonce, identity.origin, subject, id, identity.localId(id), org.providerId]));
    },
  };
}

export function clearTransaction(res) {
  res.clearCookie(transaction, cookieOptions);
}

async function currentMember(c, principal, organization) {
  return first(c, `select 1 from memberships m join workspaces w on w.id=m.workspace_id
    where m.principal_id=$1 and w.organization_id=$2 and m.role <> 'consumer' limit 1`,
    [principal, organization]);
}

export async function sessionOrganization(c, sso, token, principal) {
  if (!sso || principal.kind !== "person") fail(401, "Sign in again");
  const [, nonce, binding] = token.split(".");
  const org = sso.list().find((o) => sso.binding(nonce, principal.subject, o.id) === binding);
  if (!org || !(await currentMember(c, principal.id, sso.localId(org.id))))
    fail(401, "Organization access unavailable");
  return org;
}

export function mountSso(app, db, sso, throttle, sessionId) {
  const host = new URL(sso.origin).host;
  app.post("/api/enexia/start", express.urlencoded({ extended: false, limit: "2kb" }),
    async (req, res) => {
      if (req.headers.origin !== sso.origin || req.headers.host !== host)
        fail(403, "Invalid sign-in origin");
      const id = req.body?.organizationId;
      if (!sso.list().some((org) => org.id === id)) fail(403, "Organization unavailable");
      await throttle(req, res);
      let result;
      try {
        result = await sso.start(id);
      } catch {
        fail(503, "Enexia sign-in unavailable");
      }
      res.cookie(transaction, result.cookie, { ...cookieOptions, maxAge: 300000 })
        .redirect(303, result.url);
    });

  app.get(callbackPath, async (req, res) => {
    if (req.method !== "GET" || req.headers.host !== host) fail(403, "Invalid callback");
    clearTransaction(res);
    const cookies = (req.headers.cookie || "").split(/;\s*/)
      .filter((value) => value.startsWith(transaction + "="));
    const { code } = req.query;
    if (cookies.length !== 1 || Object.keys(req.query).length !== 1 ||
        typeof code !== "string" || !code || code.length > 2048)
      return res.redirect(303, "/?enexia=denied");
    try {
      const transactionCookie = decodeURIComponent(cookies[0].slice(transaction.length + 1));
      const { organizationId, localOrganizationId, expiresAt, subject, accessToken } = await sso.finish(code, transactionCookie);
      const expires = Math.min(Date.now() + 8 * 3600000, expiresAt * 1000);
      const nonce = opaque();
      const binding = sso.binding(nonce, subject, organizationId);
      if (!binding || !sso.list().some((org) => org.id === organizationId) ||
          !Number.isSafeInteger(expiresAt) || expires <= Date.now())
        throw Error("Unusable sign-in");
      const session = "e1." + nonce + "." + binding;
      await db.tx(async (c) => {
        const person = await first(c,
          "select id from principals where subject=$1 and kind='person'", [subject]);
        if (!person || !(await currentMember(c, person.id, localOrganizationId)))
          fail(403, "Unmapped identity");
        if (sso.policy) {
          await sso.policy({ organizationId, subject, session, accessToken }, { action: "bind" });
        }
        const previous = sessionId(req);
        if (previous)
          await c.query("delete from sessions where digest=$1", [digest(previous)]);
        await c.query(
          "insert into sessions(digest,principal_id,expires_at) values($1,$2,$3)",
          [digest(session), person.id, new Date(expires)],
        );
      });
      res.cookie("atlas_session", session, {
        httpOnly: true, secure: true, sameSite: "strict", maxAge: expires - Date.now(), path: "/api",
      }).redirect(303, "/");
    } catch {
      // Never forward the authorization code, provider response or error details.
      res.redirect(303, "/?enexia=denied");
    }
  });
}
