import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const [phase, path] = process.argv.slice(2);
const phases = [
  "baseline",
  "revised",
  "withdrawn",
  "revoked",
  "ingress",
  "rate-budget",
  "rate-control",
  "recovery",
  "operations",
];
assert(
  phases.includes(phase) && path,
  "Use: node scripts/m03-hosted-acceptance.mjs <phase> <fixture.json>",
);
const fixture = JSON.parse(await readFile(path, "utf8"));
assert.equal(fixture.environment, "isolated-hosted-staging");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const output = (name, fields = {}) =>
  console.log(
    JSON.stringify({
      phase: name,
      status: "PASS",
      utc: new Date().toISOString(),
      ...fields,
    }),
  );
const timestamp = (value) => {
  assert(
    typeof value === "string" &&
      value.endsWith("Z") &&
      Number.isFinite(Date.parse(value)),
    "Expected UTC timestamp",
  );
  return Date.parse(value);
};
const uuid = (value) => {
  assert(
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value),
    "Expected synthetic UUID",
  );
  return value;
};
const env = (name) => {
  assert(process.env[name], "Missing environment variable " + name);
  return process.env[name];
};

function verifyRecovery(evidence) {
  assert(
    evidence.priorSnapshotIds?.atlas &&
      evidence.priorSnapshotIds?.memoire &&
      evidence.approvalRef,
  );
  for (const product of ["atlas", "memoire"]) {
    const original = uuid(evidence.source[product].instanceId);
    const restored = uuid(evidence.restored[product].instanceId);
    assert.notEqual(original, restored, "Restore target must be distinct");
    const keys =
      product === "atlas"
        ? [
            "schema",
            "assetVersions",
            "evidence",
            "originalFiles",
            "eventIdsAndSequences",
          ]
        : ["schema", "pins", "receipts", "progress"];
    for (const key of keys) {
      const expected = evidence.source[product].hashes[key];
      assert(/^[0-9a-f]{64}$/.test(expected), "Invalid snapshot digest");
      assert.equal(
        evidence.restored[product].hashes[key],
        expected,
        "Restore integrity check failed for " + key,
      );
    }
  }
  for (const name of ["aster", "birch"]) {
    const scope = evidence.scopes[name];
    assert(
      Number.isSafeInteger(scope.atlasMaxSequence) &&
        scope.atlasMaxSequence > 0,
    );
    assert(
      Number.isSafeInteger(scope.memoireCheckpoint) &&
        scope.memoireCheckpoint >= 0,
    );
    assert(
      scope.atlasMaxSequence >= scope.memoireCheckpoint,
      "Memoire checkpoint exceeds restored history",
    );
  }
  for (const key of [
    "readiness",
    "isolation",
    "withdrawal",
    "revocation",
    "catchUp",
    "receiptUniqueness",
  ]) {
    assert(
      evidence.checks[key]?.runRef && evidence.checks[key].status === "pass",
      "Missing restore check " + key,
    );
  }
  for (const product of ["atlas", "memoire"])
    assert(
      Number.isSafeInteger(evidence.missingCommits[product]) &&
        evidence.missingCommits[product] >= 0,
    );
  const cut = timestamp(evidence.commonBackupCutUtc);
  const outage = timestamp(evidence.outageUtc);
  const detection = timestamp(evidence.detectionUtc);
  const ready = timestamp(evidence.readyUtc);
  assert(
    cut <= outage && outage <= detection && detection <= ready,
    "Invalid recovery timestamps",
  );
  const rpoMinutes = (outage - cut) / 60000;
  const rtoMinutes = (ready - detection) / 60000;
  assert(rpoMinutes <= 60 && rtoMinutes <= 120, "Recovery objective exceeded");
  output("recovery", { rpoMinutes, rtoMinutes });
}

if (phase === "recovery") {
  verifyRecovery(fixture.recovery);
} else if (phase === "operations") {
  for (const key of [
    "platform",
    "database",
    "atlas",
    "memoire",
    "identity",
    "security",
    "productOwner",
  ]) {
    assert(
      fixture.operations.roles[key]?.onCallRef,
      "Missing operator assignment " + key,
    );
  }
  for (const key of [
    "stalePoll",
    "credentialRejected",
    "readiness",
    "backupStale",
  ]) {
    const alert = fixture.operations.alerts[key];
    assert(alert?.receiptRef && alert.runRef, "Missing alert evidence " + key);
    const elapsed =
      timestamp(alert.acknowledgedUtc) - timestamp(alert.triggeredUtc);
    assert(
      elapsed >= 0 && elapsed <= 900000,
      "Alert acknowledgement target exceeded",
    );
  }
  output("operations");
} else {
  assert.equal(
    process.env.M03_SYNTHETIC_HOSTED_TEST,
    "approved",
    "Staging operator must explicitly enable calls",
  );
  const allowed = new Set(
    env("M03_ALLOWED_HOSTS")
      .split(",")
      .map((host) => host.trim().toLowerCase()),
  );
  const origin = (input) => {
    const url = new URL(input);
    assert(
      url.protocol === "https:" &&
        url.href === url.origin + "/" &&
        allowed.has(url.hostname) &&
        !url.port,
    );
    return url.origin;
  };
  const atlas = origin(fixture.atlasOrigin);
  const memoire = origin(fixture.memoireOrigin);
  assert.notEqual(atlas, memoire);
  const aster = fixture.tenants.aster;
  const birch = fixture.tenants.birch;
  for (const tenant of [aster, birch]) {
    for (const key of [
      "atlasWorkspace",
      "memoireWorkspace",
      "asset",
      "textFile",
    ])
      uuid(tenant[key]);
  }
  for (const key of ["atlasWorkspace", "memoireWorkspace", "asset", "textFile"])
    assert.notEqual(aster[key], birch[key]);
  const api = (tenant, route) =>
    "/api/v1/workspaces/" + tenant.atlasWorkspace + route;
  const receiver = "/api/commercial?resource=atlas-reference";
  const request = async (
    host,
    route,
    { bearer, body, headers = {}, bypass = true } = {},
  ) => {
    const target = new URL(route, host);
    assert.equal(target.origin, host);
    const result = await fetch(target, {
      method: body === undefined ? "GET" : "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(35000),
      headers: {
        ...(bearer && { authorization: "Bearer " + bearer }),
        ...(bypass && {
          "x-vercel-protection-bypass": env(
            host === atlas ? "M03_ATLAS_EDGE_KEY" : "M03_MEMOIRE_EDGE_KEY",
          ),
        }),
        ...(body && { "content-type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: result.status,
      bytes: Buffer.from(await result.arrayBuffer()),
    };
  };
  const status = (response, allowedStatuses, label) => {
    assert(
      allowedStatuses.includes(response.status),
      label + " returned HTTP " + response.status,
    );
    return response;
  };
  const json = (response) => JSON.parse(response.bytes.toString("utf8"));
  const memo = (name, workspace, route, body) =>
    request(memoire, receiver + route, {
      bearer: env(name),
      headers: { "x-memoire-data-workspace": workspace },
      body,
    });
  const a = (route, bearer = "M03_ASTER_ATLAS_KEY", options = {}) =>
    request(atlas, api(aster, route), { bearer: env(bearer), ...options });
  const diag = async () =>
    json(
      status(
        await memo(
          "M03_ASTER_MEMOIRE_TOKEN",
          aster.memoireWorkspace,
          "&diagnostics=1",
        ),
        [200],
        "Diagnostics",
      ),
    );

  if (phase === "rate-budget") {
    // Run from a dedicated, quiet synthetic egress during the signed test window.
    // A bounded test allows for one clock-minute rollover.
    for (let attempt = 1; attempt <= 61; attempt++) {
      const response = await request(atlas, "/api/session", {
        body: { key: randomUUID() },
      });
      status(response, [401, 429], "Atlas login budget");
      if (response.status === 429) {
        output("rate-budget", { httpStatus: 429, attempts: attempt });
        break;
      }
      if (attempt === 61)
        assert.fail("Atlas login budget did not reject the bounded test");
    }
  } else if (phase === "rate-control") {
    const response = await request(atlas, "/api/session", {
      body: { key: env("M03_BIRCH_ATLAS_KEY") },
    });
    status(response, [200], "Separate synthetic egress");
    output("rate-control", { httpStatus: 200 });
  } else if (phase === "baseline") {
    for (const [host, route] of [
      [atlas, "/api/health/live"],
      [memoire, receiver],
    ]) {
      assert(
        status(
          await request(host, route, { bypass: false }),
          [401, 403, 302, 307, 308],
          "Protected origin",
        ),
      );
    }
    for (const route of ["/api/health/live", "/api/health/ready"])
      status(await request(atlas, route), [200], route);
    for (const [tenant, token, other] of [
      [aster, "M03_ASTER_ATLAS_KEY", birch],
      [birch, "M03_BIRCH_ATLAS_KEY", aster],
    ]) {
      const bearer = env(token);
      const get = (route) => request(atlas, api(tenant, route), { bearer });
      assert.equal(
        json(status(await get("/assets/" + tenant.asset), [200], "Own asset"))
          .id,
        tenant.asset,
      );
      assert.equal(
        digest(
          status(await get("/files/" + tenant.textFile), [200], "Own file")
            .bytes,
        ),
        tenant.textSha256,
      );
      status(await get("/assets/" + other.asset), [404], "Other tenant asset");
      status(await get("/files/" + other.textFile), [404], "Other tenant file");
      status(
        await request(atlas, api(other, "/events"), { bearer }),
        [404],
        "Other tenant workspace",
      );
      for (const route of ["/assets?q=", "/passages?q="]) {
        const own = status(
          await get(route + encodeURIComponent(tenant.marker)),
          [200],
          "Own marker",
        );
        assert(
          own.bytes.includes(tenant.asset),
          "Own marker missing from results",
        );
        const foreign = status(
          await get(route + encodeURIComponent(other.marker)),
          [200],
          "Foreign marker",
        );
        assert(
          !foreign.bytes.includes(other.asset) &&
            !foreign.bytes.includes(other.marker),
          "Other tenant result visible",
        );
      }
    }
    const pin = { command: "pin", asset: aster.asset };
    for (const [token, workspace, expected] of [
      ["M03_BIRCH_MEMOIRE_TOKEN", aster.memoireWorkspace, 404],
      ["M03_ASTER_MEMOIRE_TOKEN", birch.memoireWorkspace, 404],
      ["M03_EXPIRED_MEMOIRE_TOKEN", aster.memoireWorkspace, 401],
      ["M03_WRONG_ISSUER_MEMOIRE_TOKEN", aster.memoireWorkspace, 401],
    ])
      status(
        await memo(token, workspace, "", pin),
        [expected],
        "Rejected identity",
      );
    status(
      await memo("M03_ASTER_MEMOIRE_TOKEN", aster.memoireWorkspace, "", pin),
      [200],
      "Mapped pin",
    );
    const tick = await memo(
      "M03_ASTER_MEMOIRE_TOKEN",
      aster.memoireWorkspace,
      "",
      { command: "sync" },
    );
    status(tick, [200], "First sync");
    const first = await diag();
    assert.equal(first.credential_status, "verified");
    assert.equal(
      first.pending_visible_page,
      0,
      "Ensure baseline fixture fits one feed page",
    );
    const repeat = json(
      status(
        await memo("M03_ASTER_MEMOIRE_TOKEN", aster.memoireWorkspace, "", {
          command: "sync",
        }),
        [200],
        "Repeat sync",
      ),
    );
    assert.equal(repeat.processed, 0);
    assert.equal((await diag()).checkpoint, first.checkpoint);
    output("baseline", { checkpoint: first.checkpoint });
  } else if (phase === "revised") {
    const d = await diag();
    const asset = json(
      status(
        await memo(
          "M03_ASTER_MEMOIRE_TOKEN",
          aster.memoireWorkspace,
          "&asset=" + aster.asset,
        ),
        [200],
        "Revised pin",
      ),
    );
    assert(BigInt(d.checkpoint) > BigInt(fixture.priorCheckpoint));
    assert.equal(d.pending_visible_page, 0);
    assert.equal(asset.pinned_version, fixture.expectedAsterVersion);
    assert.equal(asset.version, asset.pinned_version);
    assert(
      timestamp(d.last_success) >= timestamp(fixture.revisionPublishedUtc),
    );
    output("revised", { checkpoint: d.checkpoint });
  } else if (phase === "withdrawn") {
    status(
      await memo(
        "M03_ASTER_MEMOIRE_TOKEN",
        aster.memoireWorkspace,
        "&asset=" + aster.asset,
      ),
      [404],
      "Withdrawn reference",
    );
    status(
      await a("/assets/" + aster.asset, "M03_ASTER_ATLAS_CONSUMER"),
      [404],
      "Withdrawn consumer asset",
    );
    output("withdrawn");
  } else if (phase === "revoked") {
    const before = timestamp(fixture.revocationNotifiedUtc);
    status(
      await a("/assets/" + aster.asset, "M03_REVOKED_ATLAS_KEY"),
      [401, 404],
      "Revoked Atlas credential",
    );
    status(
      await memo(
        "M03_REVOKED_MEMOIRE_TOKEN",
        aster.memoireWorkspace,
        "&diagnostics=1",
      ),
      [401, 404],
      "Revoked Memoire workspace binding",
    );
    const elapsedSeconds = (Date.now() - before) / 1000;
    assert(
      elapsedSeconds >= 0 && elapsedSeconds <= 900,
      "Revocation target exceeded",
    );
    output("revoked", { elapsedSeconds });
  } else if (phase === "ingress") {
    const asset = json(
      status(await a("/assets/" + aster.asset), [200], "Upload fixture"),
    );
    const upload = (body) =>
      a("/assets/" + aster.asset + "/attachment", "M03_ASTER_ATLAS_KEY", {
        headers: {
          "if-match": String(asset.version),
          "idempotency-key": randomUUID(),
        },
        body,
      });
    status(
      await upload({
        name: "blocked.pdf",
        data: Buffer.from("%PDF-1.4\n%%EOF\n").toString("base64"),
      }),
      [422],
      "Binary deny",
    );
    status(
      await upload({
        name: "oversize.txt",
        data: Buffer.alloc(4194305, 65).toString("base64"),
      }),
      [413, 422],
      "File cap",
    );
    status(
      await upload({ name: "body-cap.txt", data: "A".repeat(6291456) }),
      [413],
      "Body cap",
    );
    assert(
      aster.quotaAssets.length === 2 &&
        aster.quotaAssets[0] !== aster.quotaAssets[1],
    );
    const targets = await Promise.all(
      aster.quotaAssets.map(async (id) => {
        const route = "/assets/" + uuid(id);
        const item = json(status(await a(route), [200], "Quota scratch asset"));
        return { route, version: item.version };
      }),
    );
    const results = await Promise.all(
      targets.map(({ route, version }) =>
        a(route + "/attachment", "M03_ASTER_ATLAS_KEY", {
          headers: {
            "if-match": String(version),
            "idempotency-key": randomUUID(),
          },
          body: { name: "quota-test.txt", data: "YWJj" },
        }),
      ),
    );
    assert.deepEqual(
      results.map((result) => result.status).sort(),
      [200, 413],
      "Concurrent upload quota",
    );
    const rate = fixture.rateLimit;
    assert(
      rate?.sourceOneRunRef &&
        rate.sourceTwoRunRef &&
        rate.sourceOneRunRef !== rate.sourceTwoRunRef,
    );
    assert.equal(rate.sourceOneStatus, 429);
    assert.equal(rate.sourceTwoStatus, 200);
    output("ingress");
  }
}
