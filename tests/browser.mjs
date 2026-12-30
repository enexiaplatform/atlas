import { checkSwitcher } from "../scripts/enexia-browser.mjs";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import express from "express";
import { openDb } from "../server/db.mjs";
import { application } from "../server/app.mjs";
import { upgradePilot } from "../pilot/upgrade.mjs";
import { seed } from "../pilot/seed.mjs";
const db = await openDb();
let browser, server;
try {
  await db.migrate();
  const pilot = await seed(db);
  await upgradePilot(db, pilot);
  await db.tx((c) =>
    c.query("insert into memberships values($1,$2,'viewer')", [
      pilot.unrelated.workspace,
      pilot.admin.user,
    ]),
  );
  const app = application(db, { previewUser: pilot.admin.user });
  app.use(express.static(resolve("dist")));
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const installed = "C:/Program Files/Google/Chrome/Application/chrome.exe";
  browser = await chromium.launch({
    executablePath:
      process.env.ATLAS_CHROME ||
      (existsSync(installed) ? installed : undefined),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
  });
  const page = await context.newPage();
  const issues = [];
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("console", (msg) => {
    if (["error", "warning"].includes(msg.type()))
      issues.push(msg.text() + " " + msg.location().url);
  });
  await page.goto(
    "http://127.0.0.1:" + server.address().port + "/#" + pilot.admin.workspace,
  );
  assert.match(await page.title(), /Enexia Atlas/);
  const button = (name, exact = true) =>
    page.getByRole("button", { name, exact });
  const heading = (name) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  assert.equal(await button("Continue with Enexia").count(), 0);
  await button("Open synthetic Servicebio pilot").click();
  await heading("Knowledge overview");
  await checkSwitcher(page, "Atlas");
  await button("Knowledge assets 16").waitFor();
  const out = process.env.ATLAS_SCREENSHOTS || "test-results";
  await mkdir(out, { recursive: true });
  await page.screenshot({ path: resolve(out, "overview-desktop.png") });
  await button("New asset").click();
  await page.getByLabel("Workspace template").selectOption("Product benchmark");
  await page
    .getByLabel("Comparison criteria", { exact: true })
    .fill("Evidence coverage");
  await page.getByLabel("Title", { exact: true }).fill("Browser pilot record");
  await button("Create draft").click();
  await heading("Browser pilot record");
  await page.reload();
  await heading("Browser pilot record");
  await button("Edit asset").click();
  await page
    .getByLabel("Summary", { exact: true })
    .fill("A synthetic revision.");
  await button("Save revision").click();
  await page.getByText("A synthetic revision.", { exact: true }).waitFor();
  await button("Evidence & files").click();
  await page.getByLabel("source", { exact: true }).fill("scanner-brochure.txt");
  await page.getByLabel("claim", { exact: true }).fill("Synthetic claim");
  await page.getByLabel("Source passage").fill("Demonstration passage");
  await button("Link evidence").click();
  await page.getByText("Synthetic claim", { exact: true }).waitFor();
  await page
    .locator("input[type=file]")
    .setInputFiles("pilot/scanner-brochure.txt");
  await button("Upload file").click();
  await button("Preview").click();
  await page.getByText(/SYNTHETIC TRAINING BROCHURE/).waitFor();
  await button("History").click();
  await page.getByText(/^Version 4 ·/).waitFor();
  await button("Knowledge library").click();
  await page.getByLabel("Search knowledge").fill("Browser pilot record");
  await page.getByText("1 records · Page 1").waitFor();
  await button("Intelligence database").click();
  await page
    .getByRole("checkbox", {
      name: "Compare Digital slide scanner",
      exact: true,
    })
    .check();
  await page
    .getByRole("checkbox", {
      name: "Compare Alternative slide scanner",
      exact: true,
    })
    .check();
  await heading("Record comparison");
  await page.getByRole("table", { name: "Field coverage" }).waitFor();
  const differenceFilter = page.getByRole("checkbox", {
    name: "Show differences and missing fields only",
  });
  await differenceFilter.check();
  await differenceFilter.uncheck();
  assert.equal(await button("Export comparison CSV").isEnabled(), false);
  await page
    .getByRole("checkbox", {
      name: "I am authorized to export selected records",
    })
    .check();
  const downloadEvent = page.waitForEvent("download");
  await button("Export comparison CSV").click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), "atlas-comparison.csv");
  const csv = await readFile(await download.path(), "utf8");
  assert.match(csv, /Digital slide scanner/);
  assert.match(csv, /Verification/);
  assert.ok(csv.startsWith("\uFEFF"));

  await page
    .locator("section.panel")
    .filter({ has: page.getByRole("heading", { name: "Record comparison" }) })
    .screenshot({ path: resolve(out, "comparison.png") });
  await button("Add comparison to report").click();
  await heading("Competitive intelligence report");
  await page.getByLabel("Report title").fill("Synthetic scanner benchmark");
  await page
    .getByLabel("Research objective")
    .fill("Compare two fictional instruments");
  await page.getByLabel("Research scope").fill("Synthetic pilot products");
  await page.getByLabel("Research date").fill("2026-12-02");
  await page.getByLabel("Audience").fill("Research team");
  await page
    .getByLabel("Key findings")
    .fill("The comparison has unresolved fields.");
  await page
    .getByLabel("Strategic recommendations")
    .fill("Collect independent pricing evidence.");
  await button("Intelligence database").click();
  await button("Save view").click();
  await page.getByLabel("View name").fill("Pilot view");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save view" })
    .click();
  await page.getByLabel("Saved views").selectOption("Pilot view");
  await button("Knowledge assistant").click();
  await page.getByLabel("Search knowledge").fill("unnamed scanner");
  await page.getByRole("heading", { name: "Cited passages" }).waitFor();
  await page.locator("blockquote").first().waitFor();
  assert.equal(await button("Export evidence JSON").isEnabled(), false);
  await page
    .getByRole("checkbox", { name: "Select excerpt 1", exact: true })
    .check();
  assert.equal(await button("Export evidence JSON").isEnabled(), false);
  await page
    .getByRole("checkbox", {
      name: "I am authorized to export selected excerpts",
    })
    .check();
  const evidenceDownloadEvent = page.waitForEvent("download");
  await button("Export evidence JSON").click();
  const evidenceDownload = await evidenceDownloadEvent;
  assert.equal(
    evidenceDownload.suggestedFilename(),
    "atlas-evidence-snapshot.json",
  );
  const pack = JSON.parse(
    await readFile(await evidenceDownload.path(), "utf8"),
  );
  assert.equal(pack.schema, "atlas.evidence-snapshot.v1");
  assert.equal(pack.query, "unnamed scanner");
  assert.equal(pack.citations.length, 1);
  assert.ok(pack.citations[0].sourceId);
  assert.ok(pack.citations[0].excerpt);
  await page.getByLabel("Search knowledge").fill("nomatchxyz");
  assert.equal(await button("Export evidence JSON").count(), 0);
  await page
    .getByText("No supporting passage was found for this query.")
    .waitFor();
  await page.getByLabel("Search knowledge").fill("unnamed scanner");
  await page
    .getByRole("checkbox", { name: "Select excerpt 1", exact: true })
    .check();
  await button("Add evidence to report").click();
  await heading("Competitive intelligence report");
  await button("Preview report").click();
  await heading("Synthetic scanner benchmark");
  await page.getByRole("table", { name: "Report comparison matrix" }).waitFor();
  assert.equal(await button("Export report JSON").isEnabled(), false);
  await page
    .getByRole("checkbox", { name: "I am authorized to share this snapshot" })
    .check();
  for (const [label, filename] of [
    ["Export report JSON", "atlas-competitive-report.json"],
    ["Export Markdown", "atlas-competitive-report.md"],
    ["Export matrix CSV", "atlas-comparison.csv"],
  ]) {
    const event = page.waitForEvent("download");
    await button(label).click();
    const file = await event;
    assert.equal(file.suggestedFilename(), filename);
    const contents = await readFile(await file.path(), "utf8");
    if (filename.endsWith(".json")) {
      const data = JSON.parse(contents);
      assert.equal(data.citations[0].sourceId, pack.citations[0].sourceId);
      assert.equal(
        data.citations[0].recordVersion,
        pack.citations[0].recordVersion,
      );
      assert.equal(data.comparison.assetIds.length, 2);
      assert.equal(data.pricing.length, 0);
    } else if (filename.endsWith(".md")) {
      assert.match(contents, /## Source References/);
      assert.ok(contents.includes(pack.citations[0].sourceId));
    } else assert.equal(contents, csv);
  }
  await page
    .locator(".report-preview")
    .screenshot({ path: resolve(out, "report-desktop.png") });
  await page.emulateMedia({ media: "print" });
  assert.equal(
    await page.locator(".report-compose").first().isVisible(),
    false,
  );
  assert.equal(await page.locator(".report-preview").isVisible(), true);
  await page.pdf({ path: resolve(out, "report-print.pdf") });
  await page.emulateMedia({ media: "screen" });

  await button("Knowledge library").click();
  await button("Import").click();
  await page
    .locator("input[type=file]")
    .setInputFiles("pilot/institutions.xlsx");
  await page.getByRole("checkbox", { name: /authorized/ }).check();
  await button("Validate import").click();
  await page.getByText("2 rows reviewed · 0 invalid").waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Import records" })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await button("Knowledge graph").click();
  await button(/Western blot workflow/, false).click();
  await heading("Western blot workflow");
  await page.locator(".neighborhood").waitFor();
  await page.screenshot({ path: resolve(out, "graph-desktop.png") });
  await page
    .locator(".graphnodes")
    .getByRole("button", { name: /Transfer membrane/ })
    .click();
  await heading("Transfer membrane");
  await button("Administration").click();
  await page.getByLabel("Term", { exact: true }).fill("New research area");
  await button("Add term").click();
  await page.getByText("New research area", { exact: true }).waitFor();
  await button("Overview").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await heading("Knowledge overview");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({ path: resolve(out, "overview-mobile.png") });
  await button("Open navigation").click();
  await checkSwitcher(page, "Atlas");
  await button("Research workspace").click();
  await heading("Research workspace");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await button("Open navigation").click();
  await button("Report builder").click();
  await button("Preview report").click();
  await heading("Synthetic scanner benchmark");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page
    .locator(".report-preview")
    .screenshot({ path: resolve(out, "report-mobile.png") });
  const sourceUrl =
    new URL(page.url()).origin +
    "/api/v1/workspaces/" +
    pilot.admin.workspace +
    "/assets/" +
    pack.citations[0].assetId;
  const source = await (await page.request.get(sourceUrl)).json();
  const review = async (lifecycle) => {
    const record = await (await page.request.get(sourceUrl)).json();
    const response = await page.request.post(sourceUrl + "/review", {
      headers: {
        "If-Match": String(record.version),
        "Idempotency-Key": crypto.randomUUID(),
      },
      data: {
        lifecycle_status: lifecycle,
        verification_status: record.verification_status,
      },
    });
    assert.equal(response.status(), 200, await response.text());
  };
  await review(source.lifecycle_status);
  await button("Preview report").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "source revision changed" })
    .waitFor();
  assert.equal(await button("Export report JSON").isEnabled(), false);
  await review("Archived");
  await button("Preview report").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "unavailable or archived" })
    .waitFor();
  await button("Open navigation").click();
  await page
    .getByLabel("Active workspace")
    .selectOption(pilot.unrelated.workspace);
  await heading("Knowledge overview");
  await button("Open navigation").click();
  await button("Report builder").click();
  assert.equal(await page.getByLabel("Report title").inputValue(), "");
  assert.equal(await button("Preview report").isEnabled(), false);
  assert.equal(await page.getByText("Synthetic scanner benchmark").count(), 0);
  await button("Open navigation").click();
  await button("Market intelligence").click();
  await heading("Market intelligence");
  await page
    .getByText("No comparable sizing estimate matches these filters.", {
      exact: false,
    })
    .waitFor();
  assert.equal(await page.getByText("Synthetic Aster sizing").count(), 0);

  const atlasOrigin = new URL(page.url()).origin;
  const syntheticBase =
    atlasOrigin + "/api/v1/workspaces/" + pilot.admin.workspace;
  const createMarket = async (title, asset_type, structured_content) => {
    const reply = await page.request.post(syntheticBase + "/assets", {
      data: {
        title,
        asset_type,
        domain: "Market Intelligence",
        structured_content,
      },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    assert.equal(reply.status(), 200, await reply.text());
    return reply.json();
  };
  const aster = await createMarket("Synthetic Aster sizing", "Market Sizing", {
    TAM: "USD 1.2M",
    SAM: "USD 420,000",
    SOM: "USD 86,000",
    Assumptions: "Fictional lab catchment stays constant",
    Methodology: "Fictional cohort scenario from synthetic records.",
    Sources: "Synthetic Aster study, Appendix A",
    "As of": "2026-12-03",
    Segment: "University labs",
    Geography: "North",
  });
  await createMarket("Synthetic pending sizing", "Market Sizing", {
    Segment: "University labs",
    Geography: "North",
  });
  await createMarket("Synthetic North pricing", "Pricing Intelligence", {
    "Confirmed price": "USD 800",
    Currency: "USD",
    Date: "2026-12-03",
    Source: "Fictional quote",
    Geography: "North",
  });
  await createMarket("Synthetic Aster lab", "Customer / Institution Profile", {
    "Institution type": "University laboratory",
    Geography: "North",
    Segment: "University labs",
  });
  await createMarket("Synthetic Aster portfolio", "Competitor Profile", {
    Portfolio: "Microscopy instruments",
    Geography: "North",
  });
  await button("Open navigation").click();
  await page.getByLabel("Active workspace").selectOption(pilot.admin.workspace);
  await heading("Knowledge overview");
  await page.setViewportSize({ width: 1440, height: 960 });
  await button("Market intelligence").click();
  await page.getByText("USD 1.2M", { exact: true }).waitFor();
  await page.locator(".market-method summary").click();
  await page
    .getByText("Synthetic Aster study, Appendix A", { exact: false })
    .waitFor();
  await page.screenshot({
    path: resolve(out, "market-desktop.png"),
    fullPage: true,
  });

  await page.getByLabel("Geography", { exact: true }).selectOption("North");
  await page
    .getByLabel("Segment", { exact: true })
    .selectOption("University labs");
  assert.equal(await button("Synthetic North pricing").count(), 0);
  await button("University laboratory 1").click();
  await heading("Institution types / University laboratory");
  await button("Synthetic Aster lab").click();
  await heading("Synthetic Aster lab");

  await button("Market intelligence").click();
  await page
    .getByLabel("Record type", { exact: true })
    .selectOption("Market Sizing");
  await button("1 sizing records with gaps").click();
  await heading("Sizing records with gaps");
  assert.equal(await button("Synthetic Aster sizing").count(), 0);
  await button("Show all matching records").click();
  await page
    .getByRole("button", {
      name: "Add Synthetic Aster sizing to report",
      exact: true,
    })
    .click();
  await heading("Competitive intelligence report");
  await page
    .getByLabel("Report title", { exact: true })
    .fill("Sourced market snapshot");
  await button("Preview report").click();
  await heading("Sourced market snapshot");
  await page
    .locator(".report-preview")
    .getByText("USD 420,000", { exact: false })
    .waitFor();
  await page
    .getByRole("checkbox", { name: "I am authorized to share this snapshot" })
    .check();
  const marketExport = page.waitForEvent("download");
  await button("Export report JSON").click();
  const marketJson = JSON.parse(
    await readFile(await (await marketExport).path(), "utf8"),
  );
  assert.equal(marketJson.marketSizing[0].assetId, aster.id);
  assert.equal(marketJson.marketSizing[0].version, aster.version);

  await page.setViewportSize({ width: 390, height: 844 });
  await button("Open navigation").click();
  await button("Market intelligence").click();
  await page.getByText("USD 1.2M", { exact: true }).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: resolve(out, "market-mobile.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 960 });
  const trade = await createMarket(
    "Synthetic calibration case",
    "Product Profile",
    { Category: "Test instrumentation" },
  );
  let evidenceVersion = trade.version;
  for (const [claim, kind, passage] of [
    [
      "Calibration scenario supports a small pilot",
      "Fact",
      "The fictional calibration scenario supports a small pilot.",
    ],
    [
      "Calibration scenario has capacity uncertainty",
      "Hypothesis",
      "The fictional calibration scenario may have capacity constraints.",
    ],
  ]) {
    const r = await page.request.post(
      syntheticBase + "/assets/" + trade.id + "/evidence",
      {
        headers: {
          "if-match": String(evidenceVersion),
          "idempotency-key": crypto.randomUUID(),
        },
        data: { source: "Synthetic calibration notes", claim, kind, passage },
      },
    );
    assert.equal(r.status(), 200, await r.text());
    evidenceVersion = (await r.json()).version;
  }

  await button("Intelligence database").click();
  await page
    .getByRole("checkbox", {
      name: "Compare Alternative slide scanner",
      exact: true,
    })
    .check();
  await page
    .getByRole("checkbox", { name: "Compare Imaging instrument", exact: true })
    .check();
  await button("Add comparison to report").click();
  await heading("Competitive intelligence report");
  await button("Knowledge assistant").click();
  await page.getByLabel("Search knowledge").fill("calibration scenario");
  await button("Select all excerpts").click();
  await button("Add evidence to report").click();
  await button("Use report in decision brief").click();
  await heading("Decision brief");
  await page
    .getByLabel("Decision question", { exact: true })
    .fill("Should Aster begin a calibration pilot?");
  await page
    .getByLabel("Business context", { exact: true })
    .fill("Synthetic instrument evaluation");
  await button("Add option").click();
  await button("Add option").click();
  await page
    .getByLabel("Option name 1", { exact: true })
    .fill("Run a small pilot");
  await page
    .getByLabel("Option name 2", { exact: true })
    .fill("Wait for more evidence");
  await page
    .getByLabel("Approach 1", { exact: true })
    .fill("Limit evaluation to one fictional site");
  await page
    .getByLabel("Expected consequence 1", { exact: true })
    .fill("Learn about repeatability");
  await button("Add criterion").click();
  await page
    .getByLabel("Criterion 1", { exact: true })
    .fill("Evidence confidence");
  await page.getByRole("checkbox", { name: "Enable weighted scoring" }).check();
  await page.getByLabel("Weight 1", { exact: true }).fill("120");
  assert.equal(await button("Preview decision brief").isEnabled(), false);
  await page.getByLabel("Weight 1", { exact: true }).fill("100");
  await page
    .getByText("Scoring incomplete. Totals are withheld.", { exact: true })
    .waitFor();
  await page.getByLabel("Score for criterion 1 option 1").selectOption("4");
  await page.getByLabel("Score for criterion 1 option 2").selectOption("2");
  const setStance = (claim, stance) =>
    page
      .locator(".decision-evidence")
      .filter({
        has: page.getByText(claim, { exact: true }),
      })
      .getByRole("combobox")
      .selectOption(stance);
  await setStance("Calibration scenario supports a small pilot", "supporting");
  await setStance(
    "Calibration scenario has capacity uncertainty",
    "conflicting",
  );
  await page
    .getByLabel("Analyst recommendation", { exact: true })
    .fill("Propose a limited pilot after capacity review.");
  await button("Add action").click();
  await page
    .getByLabel("Action title 1", { exact: true })
    .fill("Review capacity");
  await page
    .getByLabel("Related option 1", { exact: true })
    .selectOption({ label: "Run a small pilot" });
  await page.getByText("Evidence for action 1", { exact: true }).click();
  await page
    .locator(".decision-ref")
    .filter({ hasText: "Calibration scenario has capacity uncertainty" })
    .getByRole("checkbox")
    .check();
  await button("Add action").click();
  await page
    .getByLabel("Action title 2", { exact: true })
    .fill(" review capacity ");
  assert.equal(await button("Preview decision brief").isEnabled(), false);
  await button("Remove action 2").click();

  await button("Preview decision brief").click();
  await heading("Should Aster begin a calibration pilot?");
  await page
    .getByRole("table", { name: "Decision option comparison" })
    .waitFor();
  assert.equal(await button("Export decision JSON").isEnabled(), false);
  await page
    .getByRole("checkbox", {
      name: "I am authorized to export this decision brief",
    })
    .check();
  for (const [label, filename] of [
    ["Export decision JSON", "atlas-decision-draft.json"],
    ["Export decision Markdown", "atlas-decision-brief.md"],
    ["Export proposed action plan", "atlas-proposed-action-plan.json"],
  ]) {
    const event = page.waitForEvent("download");
    await button(label).click();
    const file = await event;
    assert.equal(file.suggestedFilename(), filename);
    await file.saveAs(resolve(out, filename));
    const text = await readFile(await file.path(), "utf8");
    if (filename.endsWith(".md")) {
      assert.match(text, /## Supporting and conflicting evidence/);
      assert.match(text, /conflicting/);
    } else {
      const decision = JSON.parse(text);
      assert.equal(decision.status, "proposed");
      assert.equal(decision.actions[0].owner, null);
      assert.equal(decision.actions[0].due, null);
      assert.equal(
        decision.actions[0].evidenceRefs[0],
        decision.evidence.find((c) => c.assessment === "conflicting").ref,
      );
      assert.equal(Object.hasOwn(decision, "opportunityId"), false);
      if (filename === "atlas-decision-draft.json") {
        assert.equal(decision.report.marketSizing[0].assetId, aster.id);
        assert.equal(decision.report.comparison.assetIds.length, 2);
        assert.equal(decision.scoring.totals[0].score, 4);
        assert.equal(decision.evidence[0].recordVersion, evidenceVersion);
        assert.match(
          decision.evidence.find((item) => item.assessment === "supporting")
            .claim,
          /supports a small pilot/,
        );
      }
    }
  }
  await page
    .locator(".decision-preview")
    .screenshot({ path: resolve(out, "decision-desktop.png") });
  await page.emulateMedia({ media: "print" });
  assert.equal(
    await page
      .getByRole("heading", { name: "Review and export", exact: true })
      .isVisible(),
    false,
  );
  assert.equal(await page.locator(".decision-preview").isVisible(), true);
  await page.pdf({ path: resolve(out, "decision-print.pdf") });
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page
    .locator(".decision-preview")
    .screenshot({ path: resolve(out, "decision-mobile.png") });
  const stale = await page.request.post(
    syntheticBase + "/assets/" + trade.id + "/review",
    {
      headers: {
        "if-match": String(evidenceVersion),
        "idempotency-key": crypto.randomUUID(),
      },
      data: { lifecycle_status: "Archived", verification_status: "Unverified" },
    },
  );
  assert.equal(stale.status(), 200, await stale.text());
  await button("Preview decision brief").click();
  await page
    .getByRole("alert")
    .filter({ hasText: "unavailable or archived" })
    .waitFor();
  assert.equal(await button("Export decision JSON").isEnabled(), false);
  await button("Open navigation").click();
  await page
    .getByLabel("Active workspace")
    .selectOption(pilot.unrelated.workspace);
  await heading("Knowledge overview");
  await button("Open navigation").click();
  await button("Decision brief").click();
  assert.equal(
    await page.getByLabel("Decision question", { exact: true }).inputValue(),
    "",
  );
  assert.equal(await button("Export decision JSON").isEnabled(), false);
  // The clipboard receives an opaque version pin, never the evidence text.
  const makeRevision = async (path, data, version) => {
    const result = await page.request.post(syntheticBase + "/assets" + path, {
      headers: { "Idempotency-Key": crypto.randomUUID(),
        ...(version ? { "If-Match": String(version) } : {}) },
      data,
    });
    assert.equal(result.status(), 200, await result.text());
    return result.json();
  };
  const item = await makeRevision("", {
    title: "Reference fixture", domain: "Market Intelligence",
    asset_type: "Research Report", classification: "Shareable",
  });
  const pinPage = await context.newPage();
  pinPage.on("pageerror", (error) => issues.push(error.message));
  await pinPage.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (value) => { window.copiedPin = value; } },
      configurable: true,
    });
  });
  await pinPage.goto(atlasOrigin + "/#" + pilot.admin.workspace + "/" + item.id);
  await pinPage.getByRole("heading", { name: item.title }).first().waitFor();
  const copy = pinPage.getByRole("button", { name: "Copy reference" });
  assert.equal(await copy.count(), 0);
  const evidencePin = await makeRevision("/" + item.id + "/evidence", {
    source: "Pilot", claim: "Synthetic", kind: "Fact", passage: "Internal evidence",
  }, item.version);
  const inReview = await makeRevision("/" + item.id + "/review", {
    lifecycle_status: "In Review", verification_status: "Unverified",
  }, evidencePin.version);
  const release = await makeRevision("/" + item.id + "/review", {
    lifecycle_status: "Published", verification_status: "Verified",
  }, inReview.version);
  await pinPage.reload();
  await copy.click();
  const pin = ["atlas", pilot.admin.workspace, item.id, release.version].join(":");
  assert.equal(await pinPage.evaluate(() => window.copiedPin), pin);
  await pinPage.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await copy.click();
  assert.equal(await pinPage.getByLabel("Atlas reference").inputValue(), pin);
  await pinPage.close();

  // Verify the opt-in form in a clean mobile context without contacting a provider.
  const login = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await login.route("**/api/config", (r) => r.fulfill({ json: {
    signedIn: false, pilot: false, supabase: false,
    enexiaOrganizations: [
      { id: pilot.admin.org, name: "Example team" },
      { id: pilot.unrelated.org, name: "Second team" },
    ],
  } }));
  await login.route("**/api/enexia/start", (r) => r.fulfill({
    status: 200, contentType: "text/plain", body: "Synthetic redirect",
  }));
  await login.goto(atlasOrigin + "/?enexia=denied");
  await login.getByRole("alert").filter({ hasText: "Sign-in was not completed" }).waitFor();
  await login.getByLabel("Organization", { exact: true }).selectOption(pilot.unrelated.org);
  assert.equal(await login.locator('input[type="password"]').count(), 0);
  const [request] = await Promise.all([
    login.waitForRequest("**/api/enexia/start"),
    login.getByRole("button", { name: "Continue with Enexia" }).click(),
  ]);
  assert.equal(request.method(), "POST");
  assert.deepEqual([...new URLSearchParams(request.postData())], [["organizationId", pilot.unrelated.org]]);
  await login.close();
  assert.deepEqual(issues, []);
  console.log(
    "PASS desktop and mobile E2E: authentication, create, edit, evidence, upload, preview, history, search, saved view, graph traversal, taxonomy responsive navigation, market drill-down, sourced market report export, and decision brief handoff. Clean browser console.",
  );
} finally {
  await browser?.close();
  if (server) await new Promise((r) => server.close(r));
  await db.close();
}
