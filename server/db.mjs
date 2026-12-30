import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { readFile, mkdir } from "node:fs/promises";
import { createHash, randomBytes, randomUUID } from "node:crypto";

export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export const opaque = () => randomBytes(32).toString("base64url");
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export async function openDb({ directory, connectionString, backup } = {}) {
  let engine, transact;
  if (connectionString) {
    engine = new pg.Pool({ connectionString });
    transact = async (fn) => {
      const c = await engine.connect();
      try {
        await c.query("begin");
        const result = await fn(c);
        await c.query("commit");
        return result;
      } catch (e) {
        await c.query("rollback");
        throw e;
      } finally {
        c.release();
      }
    };
  } else {
    if (directory) await mkdir(directory, { recursive: true });
    engine = new PGlite({
      dataDir: directory,
      ...(backup ? { loadDataDir: backup } : {}),
    });
    transact = (fn) => engine.transaction(fn);
  }
  const tx = (fn) =>
    transact(async (c) => {
      await c.query("set local search_path=atlas,pg_catalog");
      return fn(c);
    });
  return {
    tx,
    ...(connectionString ? {} : { backup: () => engine.dumpDataDir() }),
    close: () => (connectionString ? engine.end() : engine.close()),
    migrate: () =>
      transact(async (c) => {
        await c.query("select pg_advisory_xact_lock(7629714)");
        for (const [file, marker] of [
          ["001_atlas.sql", "knowledge_assets"],
          ["002_provenance.sql", "search_documents"],
          ["003_workspace.sql", "workspace_admins"],
          ["004_workspace_tools.sql", "workspace_templates"],
          ["005_activity.sql", "enexia_reads"],
        ]) {
          if (
            (
              await c.query("select to_regclass($1) as installed", [
                "atlas." + marker,
              ])
            ).rows[0].installed
          )
            continue;
          const sql = await readFile(
            new URL("../db/" + file, import.meta.url),
            "utf8",
          );
          if (c.exec) await c.exec(sql);
          else await c.query(sql);
        }
      }),
  };
}
export const rows = async (c, sql, args = []) =>
  (await c.query(sql, args)).rows;
export const first = async (c, sql, args = []) => (await rows(c, sql, args))[0];
export async function scoped(c, user, workspace, write = false) {
  const member = await first(
    c,
    "select role from memberships where principal_id=$1 and workspace_id=$2",
    [user, workspace],
  );
  if (!member) fail(404, "Workspace unavailable");
  if (write) {
    if (!["reviewer", "editor"].includes(member.role))
      fail(403, "Editor access required");
    // Serializes version changes, receipt checks and outbox ordering within a workspace.
    await c.query(
      "select pg_advisory_xact_lock(hashtextextended($1,7629714))",
      [workspace],
    );
  }
  await c.query(
    "select set_config('atlas.actor',$1,true),set_config('atlas.workspace',$2,true)",
    [user, workspace],
  );
  await c.query("set local role atlas_runtime");
  return member.role;
}
export async function provision(c, name, label, role = "reviewer", workspace) {
  let org;
  if (!workspace) {
    org = randomUUID();
    workspace = randomUUID();
    await c.query("insert into organizations values($1,$2)", [org, name]);
    await c.query("insert into workspaces values($1,$2,$3)", [
      workspace,
      org,
      name,
    ]);
  }
  const user = randomUUID(),
    key = opaque();
  await c.query("insert into principals(id,name,kind) values($1,$2,$3)", [
    user,
    label,
    role === "consumer" ? "consumer" : "person",
  ]);
  await c.query("insert into memberships values($1,$2,$3)", [
    workspace,
    user,
    role,
  ]);
  if (org && role === "reviewer")
    await c.query("insert into workspace_admins values($1,$2)", [
      workspace,
      user,
    ]);
  await c.query(
    "insert into credentials values($1,$2,now()+interval '30 days')",
    [digest(key), user],
  );
  return { org, workspace, user, key };
}
/** Operator-only rotation. Run in one owner transaction and hand the returned key to the designated principal. */
export async function rotateCredential(c, principal) {
  const actor = await first(
    c,
    "select id from principals where id=$1 for update",
    [principal],
  );
  if (!actor) fail(404, "Principal unavailable");
  const key = opaque();
  await c.query("delete from credentials where principal_id=$1", [principal]);
  await c.query("delete from sessions where principal_id=$1", [principal]);
  await c.query(
    "insert into credentials values($1,$2,now()+interval '30 days')",
    [digest(key), principal],
  );
  return key;
}
