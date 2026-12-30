import { command, permits } from "../enexia/administration.mjs";
import { mountExchange } from "./enexia-exchange.mjs";
import { clearTransaction, mountSso, sessionOrganization } from "./enexia-sso.mjs";
import { ingressAddress } from "./ingress.mjs";
import { runtimeReady } from "./staging.mjs";
import express from "express";
import { knowledgeProviders } from "./providers.mjs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { digest, opaque, scoped, first, rows, fail } from "./db.mjs";
import { create, change, detail, search, dashboard } from "./vault.mjs";
import { checked, importRows } from "./files.mjs";
import { passages } from "./passages.mjs";
import { view, asset, evidence } from "../shared/contracts.mjs";

export function application(
  db,
  {
    previewUser = null,
    verifyIdentity = null,
    sso = null,
    exchange = null,
    textOnly = false,
    trustedPeer = null,
  } = {},
) {
  const app = express();
  const clientAddress = ingressAddress(trustedPeer);
  app.get("/api/health/live", (_req, res) =>
    res.set("Cache-Control", "no-store").json({ live: true }),
  );
  app.get("/api/health/ready", async (_req, res) => {
    const ready = await runtimeReady(db).catch(() => false);
    res
      .set("Cache-Control", "no-store")
      .status(ready ? 200 : 503)
      .json({ ready });
  });
  function intake(body) {
    if (textOnly && !/\.(txt|csv)$/i.test(body?.name || ""))
      fail(
        422,
        "Binary intake is suspended pending an approved scanning service",
      );
    return body;
  }
  app.disable("x-powered-by");
  app.use(
    "/api",
    (req, res, next) => {
      res.set({
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      if (
        !["GET", "HEAD"].includes(req.method) &&
        req.headers.origin &&
        new URL(req.headers.origin).host !== req.headers.host
      )
        return res.status(403).json({ error: "Origin mismatch" });
      next();
    },
  );
  if (exchange) mountExchange(app, db, auth, sso, exchange, req => sessionId(req));
  app.use("/api", express.json({ limit: "6mb" }));
  const sessionId = (req) =>
    /^atlas_session=([A-Za-z0-9_-]{43}|e1\.[A-Za-z0-9_-]{43}\.[a-f0-9]{64})$/.exec(
      (req.headers.cookie || "")
        .split(/;\s*/)
        .find((x) => x.startsWith("atlas_session=")) || "",
    )?.[1];
  async function auth(c, req, cookieOnly = false, control) {
    const bearer = !cookieOnly && req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    const token = bearer || sessionId(req);
    if (!token) fail(401, "Sign in to Atlas");
    const table = bearer ? "credentials" : "sessions";
    const p = await first(
      c,
      "select p.id,p.name,p.kind,p.subject from " +
        table +
        " k join principals p on p.id=k.principal_id where digest=$1 and expires_at>now()",
      [digest(token)],
    );
    if (!p) fail(401, "Session or access key expired");
    const { id, name, kind } = p;
    // An SSO cookie can never become an unrestricted session on rollback.
    if (!bearer && token.startsWith("e1.")) {
      const organization = await sessionOrganization(c, sso, token, p);
      if (!sso.policy) return { id, name, kind, organization };
      try {
        const policy = await sso.policy({ organizationId: organization.id, subject: p.subject, session: token }, control);
        return { id, name, kind, organization: { ...organization, name: policy.organization }, policy };
      } catch (error) {
        if (control && error.status === 409) fail(409, "Refresh administration");
        fail(control ? 403 : 401, "Organization access unavailable");
      }
    }
    if (sso && !(bearer && kind === "consumer")) fail(401, "Use Enexia sign-in");
    return { id, name, kind };
  }
  const previewAllowed = (req) =>
    previewUser &&
    ["localhost", "127.0.0.1"].includes(req.hostname) &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  app.get("/api/config", async (req, res) => {
    const signedIn = sessionId(req)
      ? await db.tx((c) => auth(c, req, true)).then(() => true).catch((error) => {
          if (error.status === 401) return false;
          throw error;
        })
      : false;
    res.json({
      pilot: !sso && !!previewAllowed(req),
      supabase: !sso && !!verifyIdentity,
      ...(sso ? { enexiaOrganizations: sso.list() } : {}),
      signedIn,
      modelConfigured: !!knowledgeProviders().languageModel,
    });
  });
  async function throttle(req, res) {
    const permit = await db.tx((c) =>
      first(c, "select allow_login($1) as allowed", [
        digest(clientAddress(req)),
      ]),
    );
    if (!permit.allowed) {
      res.set("Retry-After", "60");
      fail(429, "Too many sign-in attempts. Try again in one minute.");
    }
  }
  if (sso) mountSso(app, db, sso, throttle, sessionId);
  app.post("/api/session", async (req, res) => {
    if (sso) fail(403, "Use Enexia sign-in");
    await throttle(req, res);
    const session = opaque();
    await db.tx(async (c) => {
      let p,
        expiresAt = null;
      if (req.body?.pilot && previewAllowed(req)) p = { id: previewUser };
      else if (req.body?.identityToken && verifyIdentity) {
        const identity = await verifyIdentity(
          z.string().max(8192).parse(req.body.identityToken),
        );
        p = await first(
          c,
          "select id from principals where subject=$1 and kind='person'",
          [identity.subject],
        );
        expiresAt = new Date(
          Math.min(Date.now() + 8 * 3600000, identity.expiresAt * 1000),
        );
      } else {
        const key = z.string().max(128).parse(req.body?.key);
        p = await first(
          c,
          "select p.id,k.expires_at from credentials k join principals p on p.id=k.principal_id where digest=$1 and expires_at>now() and kind='person'",
          [digest(key)],
        );
      }
      if (!p) fail(401, "Identity unavailable");
      await c.query(
        "insert into sessions values($1,$2,least(now()+interval '8 hours',$3::timestamptz))",
        [digest(session), p.id, expiresAt ?? p.expires_at ?? null],
      );
    });
    res
      .cookie("atlas_session", session, {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        maxAge: 8 * 3600000,
        path: "/api",
      })
      .json({ ok: true });
  });
  app.delete("/api/session", async (req, res) => {
    await db.tx((c) =>
      c.query("delete from sessions where digest=$1", [
        digest(sessionId(req) || ""),
      ]),
    );
    if (sso) clearTransaction(res);
    res.clearCookie("atlas_session", { path: "/api" }).json({ ok: true });
  });
  if (sso?.policy) {
    app.post("/api/enexia/admin", async (req, res) => {
      if (req.headers.origin !== sso.origin || req.headers.host !== new URL(sso.origin).host ||
          req.headers.authorization !== undefined || !req.is("application/json") || Object.keys(req.query).length ||
          (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin"))
        fail(403, "Invalid administration request");
      let input;
      try { input = command(req.body); }
      catch { fail(400, "Invalid administration request"); }
      if (input.action === "landing") {
        try { return res.json(await sso.policy.landing(input.hint)); }
        catch { fail(403, "Launch unavailable"); }
      }
      const result = await db.tx(c => auth(c, req, true, input));
      if (!result.policy) fail(403, "Access unavailable");
      res.json(result.policy);
    });
  }
  app.get("/api/me", async (req, res) =>
    res.json(
      await db.tx(async (c) => {
        const p = await auth(c, req);
        return {
          ...p,
          ...(p.organization && exchange && permits(p.policy, "activity") ? { activity: true } : {}),
          workspaces: (await rows(
            c,
            "select w.*,m.role from memberships m join workspaces w on w.id=m.workspace_id where principal_id=$1 and ($2::uuid is null or (w.organization_id=$2 and m.role <> 'consumer')) order by w.name",
            [p.id, p.organization ? sso.localId(p.organization.id) : null],
          )).map(w => ({
            ...w,
            ...(p.organization && permits(p.policy, "discovery") && exchange?.discovery?.enabled(p.organization.id, w.id)
              ? { discovery: true } : {}),
            ...(p.organization && permits(p.policy, "links") && exchange?.entityRoute(p.organization.id, w.id)
              ? { entities: true, ...exchange.copilot?.capability(p.organization.id, p.policy),
                ...(permits(p.policy, "analytics") && exchange.analyticsEnabled(p.organization.id, w.id) ? { analytics: true } : {}),
                ...(permits(p.policy, "agents") && exchange.agentEnabled(p.organization.id, w.id) ? { agents: true } : {}),
                ...(permits(p.policy, "insights") ? { insights: true } : {}) } : {}),
          })),
        };
      }),
    ),
  );
  const base = "/api/v1/workspaces/:workspace";
  function route(
    method,
    path,
    fn,
    { write = false, member = false, binary = false } = {},
  ) {
    app[method](base + path, async (req, res) => {
      const result = await db.tx(async (c) => {
        const p = await auth(c, req),
          w = z.uuid().parse(req.params.workspace);
        const role = await scoped(c, p.id, w, write);
        if (member && role === "consumer")
          fail(403, "Human membership required");
        const org = (
          await first(
            c,
            "select organization_id from atlas.workspace_context()",
          )
        ).organization_id;
        if (p.organization && (sso.localId(p.organization.id) !== org || role === "consumer"))
          fail(404, "Workspace unavailable");
        let key, hash;
        if (write) {
          key = z.uuid().parse(req.headers["idempotency-key"]);
          hash = digest(
            JSON.stringify([
              req.method,
              req.path,
              req.body,
              req.headers["if-match"],
            ]),
          );
          const old = await first(
            c,
            "select * from receipts where workspace_id=scope() and principal_id=actor() and key=$1",
            [key],
          );
          if (old) {
            if (hash !== old.digest) fail(409, "Idempotency key reused");
            return old.result;
          }
        }
        const result = await fn(c, req, { p, role, org, key });
        if (write)
          await c.query(
            "insert into receipts values(scope(),actor(),$1,$2,$3)",
            [key, hash, JSON.stringify(result)],
          );
        return result;
      });
      if (binary) {
        res
          .attachment(result.name)
          .set("Content-Type", "application/octet-stream")
          .send(Buffer.from(result.content));
      } else res.json(result);
    });
  }
  route("get", "/passages", (c, r) => passages(c, r.query), { member: true });
  route(
    "post",
    "/imports/preview",
    async (c, r, x) => {
      if (!["reviewer", "editor"].includes(x.role))
        fail(403, "Editor access required");
      if (r.body?.authorized !== true)
        fail(422, "Confirm authorization to import");
      const records = await importRows(intake(r.body));
      return {
        count: records.length,
        records: records.map((row, i) => {
          const a = asset.safeParse(row.asset),
            e = row.evidence ? evidence.safeParse(row.evidence) : null;
          return {
            row: i + 2,
            title: row.asset.title,
            valid: a.success && (!e || e.success),
            issues: [
              ...(a.error?.issues || []),
              ...(e?.error?.issues || []),
            ].map((x) => x.message),
          };
        }),
      };
    },
    { member: true },
  );
  route(
    "get",
    "/templates",
    (c) =>
      rows(
        c,
        "select name,asset_type,domain,fields from workspace_templates order by domain,name",
      ),
    { member: true },
  );
  route("get", "/overview", dashboard, { member: true });
  route(
    "get",
    "/market-intelligence",
    async (c) => {
      const records = await rows(
        c,
        `with candidates as (
      select id,title,asset_type,lifecycle_status,verification_status,version,structured_content
      from knowledge_assets where workspace_id=scope()
      and lifecycle_status not in ('Archived','Superseded') and asset_type=any($1)
      order by title,id limit 1001
    ), evidence_counts as (
      select e.asset_id,count(*)::int as evidence_count
      from evidence_records e join candidates a on a.id=e.asset_id
      where e.workspace_id=scope() group by e.asset_id
    )
    select a.*,coalesce(e.evidence_count,0) as evidence_count from candidates a
    left join evidence_counts e on e.asset_id=a.id order by a.title,a.id`,
        [
          [
            "Market Landscape",
            "Market Sizing",
            "Customer / Institution Profile",
            "Competitor Profile",
            "Product Profile",
            "Product Comparison",
            "Pricing Intelligence",
            "Go-To-Market Plan",
          ],
        ],
      );
      if (records.length > 1000)
        fail(
          422,
          "Market dashboard supports up to 1,000 active records per workspace.",
        );
      return records;
    },
    { member: true },
  );
  route("get", "/assets", (c, r) => search(c, r.query));
  route("post", "/assets", (c, r, x) => create(c, x.org, r.body, x.key), {
    write: true,
  });
  route("get", "/assets/:id", (c, r) => detail(c, z.uuid().parse(r.params.id)));
  route(
    "get",
    "/assets/:id/versions",
    (c, r) =>
      rows(
        c,
        "select * from knowledge_asset_versions where workspace_id=scope() and asset_id=$1 order by version desc",
        [z.uuid().parse(r.params.id)],
      ),
    { member: true },
  );
  route(
    "post",
    "/assets/:id/:operation",
    async (c, r, x) => {
      const input =
        r.params.operation === "attachment"
          ? await checked(intake(r.body))
          : r.body;
      return change(
        c,
        x.role,
        z.uuid().parse(r.params.id),
        z.coerce.number().int().positive().parse(r.headers["if-match"]),
        r.params.operation,
        input,
        x.key,
      );
    },
    { write: true },
  );
  route(
    "get",
    "/files/:id",
    async (c, r) => {
      const f = await first(
        c,
        "select content,name,media_type from file_attachments where workspace_id=scope() and id=$1",
        [z.uuid().parse(r.params.id)],
      );
      if (!f || (textOnly && f.media_type !== "text/plain"))
        fail(404, "File unavailable");
      return f;
    },
    { member: true, binary: true },
  );
  route(
    "post",
    "/imports",
    async (c, r, x) => {
      if (r.body?.authorized !== true)
        fail(422, "Confirm authorization to import");
      const input = await importRows(intake(r.body)),
        ids = [];
      for (const row of input) {
        const a = await create(c, x.org, row.asset, x.key);
        ids.push(a.id);
        if (row.evidence)
          await change(c, x.role, a.id, 1, "evidence", row.evidence, x.key);
      }
      return { ids };
    },
    { write: true },
  );
  route("get", "/resolve", (c, r) =>
    rows(
      c,
      "select asset_id,application,external_id from external_entity_references where workspace_id=scope() and application=$1 and external_id=$2",
      [
        z.string().parse(r.query.application),
        z.string().parse(r.query.external_id),
      ],
    ),
  );
  route("get", "/events", (c, r) =>
    rows(
      c,
      "select * from integration_events where workspace_id=scope() and seq>$1 order by seq limit 100",
      [
        z.coerce
          .number()
          .int()
          .nonnegative()
          .parse(r.query.after || 0),
      ],
    ),
  );
  route(
    "get",
    "/checkpoint",
    async (c) =>
      (await first(
        c,
        "select last_seq from sync_checkpoints where workspace_id=scope() and principal_id=actor()",
      )) || { last_seq: 0 },
  );
  route("post", "/checkpoint", async (c, r) => {
    const seq = z.coerce.number().int().positive().parse(r.body?.seq);
    if (
      !(await first(c, "select seq from integration_events where seq=$1", [
        seq,
      ]))
    )
      fail(404, "Event unavailable");
    await c.query(
      "insert into sync_checkpoints values(scope(),actor(),$1,now()) on conflict(workspace_id,principal_id) do update set last_seq=greatest(sync_checkpoints.last_seq,excluded.last_seq),updated_at=now()",
      [seq],
    );
    return { acknowledged: seq };
  });
  route(
    "get",
    "/taxonomy",
    (c) =>
      rows(c, "select kind,name from knowledge_taxonomies order by kind,name"),
    { member: true },
  );
  route(
    "get",
    "/settings",
    async (c) => ({
      admin: (await first(c, "select is_workspace_admin() a")).a,
      members: await rows(c, "select * from workspace_members()"),
      terms: await rows(
        c,
        "select * from knowledge_taxonomies order by kind,name",
      ),
      log: await rows(
        c,
        "select * from administration_log order by occurred_at desc limit 50",
      ),
    }),
    { member: true },
  );
  route(
    "post",
    "/settings/name",
    async (c, r) => {
      const name = z.string().trim().min(1).max(120).parse(r.body.name);
      await c.query("select configure_workspace($1,null,null)", [name]);
      return { name };
    },
    { write: true },
  );
  route(
    "post",
    "/settings/member",
    async (c, r) => {
      const m = z
        .object({
          member: z.uuid(),
          role: z.enum(["viewer", "editor", "reviewer"]),
        })
        .parse(r.body);
      await c.query("select configure_workspace(null,$1,$2)", [
        m.member,
        m.role,
      ]);
      return m;
    },
    { write: true },
  );
  route(
    "post",
    "/taxonomy",
    async (c, r) => {
      const t = z
        .object({
          kind: z.enum(["Domain", "Collection", "Tag"]),
          name: z.string().trim().min(1).max(80),
        })
        .parse(r.body);
      await c.query(
        "insert into knowledge_taxonomies values(scope(),$1,$2,$3)",
        [randomUUID(), t.kind, t.name],
      );
      await c.query(
        "insert into administration_log values(scope(),$1,'taxonomy.created',$2,actor(),now())",
        [randomUUID(), t.kind + " " + t.name],
      );
      return t;
    },
    { write: true },
  );
  route(
    "get",
    "/audit",
    (c) =>
      rows(
        c,
        "select * from audit_logs order by occurred_at desc,version desc limit 100",
      ),
    { member: true },
  );
  route(
    "get",
    "/views",
    (c) => rows(c, "select name,settings from saved_views order by name"),
    { member: true },
  );
  route(
    "post",
    "/views",
    async (c, r) => {
      const v = view.parse(r.body);
      await c.query(
        "insert into saved_views values(scope(),actor(),$1,$2) on conflict(workspace_id,principal_id,name) do update set settings=excluded.settings",
        [v.name, JSON.stringify(v)],
      );
      return v;
    },
    { member: true },
  );
  route(
    "get",
    "/export",
    async (c) => ({
      format: "atlas-v1",
      assets: await Promise.all(
        (await rows(c, "select id from knowledge_assets order by id")).map(
          (a) => detail(c, a.id),
        ),
      ),
    }),
    { member: true },
  );
  app.use("/api", (req, res) =>
    res.status(404).json({ error: "Unknown endpoint" }),
  );
  app.use((err, req, res, next) => {
    if (!req.path.startsWith("/api")) return next(err);
    const status =
      err instanceof z.ZodError
        ? 422
        : err.status ||
          { AT413: 413, 23505: 409, 23503: 422, 42501: 403 }[err.code] ||
          500;
    if (status === 500)
      console.error("Atlas request failed", err.code || err.name);
    const message =
      err instanceof z.ZodError
        ? err.issues
            .map((i) => [i.path.join("."), i.message].filter(Boolean).join(" "))
            .join(", ")
        : err.code === "AT413"
          ? "Workspace file quota exceeded"
          : err.type === "entity.parse.failed"
            ? "Invalid JSON body"
            : err.status
              ? err.message
              : status === 409
                ? "Record already exists"
                : "Request could not be completed";
    res.status(status).json({ error: message });
  });
  return app;
}
