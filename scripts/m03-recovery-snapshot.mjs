import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import pg from "pg";

const [product] = process.argv.slice(2);
const inventories = {
  atlas: {
    assetVersions: ["atlas.knowledge_assets", "atlas.knowledge_asset_versions"],
    evidence: ["atlas.evidence_records"],
    originalFiles: ["atlas.file_attachments"],
    eventIdsAndSequences: [
      "atlas.integration_events",
      "atlas.sync_checkpoints",
    ],
  },
  memoire: {
    pins: ["public.memoire_atlas_pins"],
    receipts: ["public.memoire_atlas_receipts"],
    progress: ["public.memoire_atlas_progress"],
  },
};
assert(
  inventories[product],
  "Use: node scripts/m03-recovery-snapshot.mjs atlas|memoire",
);
assert.equal(process.env.M03_SYNTHETIC_HOSTED_TEST, "approved");
let dsn;
try {
  dsn = new URL(process.env.M03_SNAPSHOT_DATABASE_URL);
} catch {
  throw new Error("Invalid staging snapshot DSN");
}
assert(["postgres:", "postgresql:"].includes(dsn.protocol));
assert.equal(dsn.searchParams.get("sslmode"), "verify-full");
assert.equal(dsn.hostname, process.env.M03_SNAPSHOT_DATABASE_HOST);
assert.equal(dsn.pathname.slice(1), process.env.M03_SNAPSHOT_DATABASE_NAME);
const instanceId = process.env.M03_SNAPSHOT_INSTANCE_ID;
assert(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(instanceId || ""));
const client = new pg.Client({
  connectionString: dsn.href,
  connectionTimeoutMillis: 10000,
  statement_timeout: 60000,
});
const hashes = {};
const hash = () => createHash("sha256");
try {
  await client.connect();
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const schema = hash();
  for (const [label, tables] of Object.entries(inventories[product])) {
    const group = hash();
    for (const table of tables) {
      const { rows: columns } = await client.query(
        "select column_name,data_type,udt_name,is_nullable,ordinal_position from information_schema.columns where table_schema=split_part($1,'.',1) and table_name=split_part($1,'.',2) order by ordinal_position",
        [table],
      );
      assert(columns.length, "Missing snapshot table");
      schema.update(JSON.stringify([table, columns]));
      // Fixture scope is synthetic-only. PostgreSQL sorts canonical JSON before hashing.
      const { rows } = await client.query(
        "select to_jsonb(t)::text as value from " +
          table +
          ' t order by to_jsonb(t)::text collate "C"',
      );
      group.update(table + "\n");
      for (const { value } of rows) group.update(value + "\n");
    }
    hashes[label] = group.digest("hex");
  }
  hashes.schema = schema.digest("hex");
  console.log(JSON.stringify({ instanceId, hashes }));
} catch (error) {
  console.error("Snapshot query failed (" + (error.code || error.name) + ")");
  process.exitCode = 1;
} finally {
  await client.end();
}
