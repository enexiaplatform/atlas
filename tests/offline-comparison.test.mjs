import test from "node:test";
import assert from "node:assert/strict";
import { comparisonModel, comparisonCsv, spreadsheetCell } from "../src/comparison-model.mjs";
const items=[
  {
    "id": "one",
    "title": "Máy A",
    "version": 1,
    "lifecycle_status": "Published",
    "verification_status": "Verified",
    "classification": "Workspace",
    "updated_at": "2026-12-02",
    "structured_content": {
      "Brand": "A",
      "SKU": "1",
      "Common": "yes",
      "Empty": " "
    },
    "owner_id": "private-owner"
  },
  {
    "id": "two",
    "title": "=1+1",
    "version": 2,
    "lifecycle_status": "Draft",
    "verification_status": "Unverified",
    "classification": "Shareable",
    "updated_at": "2026-12-01",
    "structured_content": {
      "Brand": "B",
      "Common": "yes",
      "Empty": "",
      "Extra": "comma, \"quoted\""
    }
  }
];
test("comparison distinguishes different, identical and missing fields",()=>{
 const m=comparisonModel(items);
 assert.equal(m.different,1);assert.equal(m.missing,3);
 assert.deepEqual(m.coverage.map(c=>[c.recorded,c.total]),[[3,5],[3,5]]);
 assert.equal(m.rows.find(r=>r.field==="Common").kind,"same");
 assert.equal(m.rows.find(r=>r.field==="Empty").kind,"missing");
});
test("CSV retains Unicode, snapshots and escaping; no owner ID",()=>{
 const csv=comparisonCsv(items);
 assert.ok(csv.startsWith("\uFEFF"));
 assert.ok(csv.includes("Máy A"));assert.ok(csv.includes("\"'=1+1\""));
 assert.ok(csv.includes('comma, ""quoted""'));assert.ok(csv.includes("Unverified"));
 assert.ok(!csv.includes("private-owner"));
});
test("formula-like cells are neutralized",()=>{
 for(const value of ["=1","+1","-1","@SUM(A1)"," \t@SUM(A1)","\u200B=1","\ntext","\ttext"])assert.ok(spreadsheetCell(value).startsWith("\"'"));
 assert.equal(spreadsheetCell('a"b'),'"a""b"');
});
test("empty records, one record and zero values",()=>{
 assert.deepEqual(comparisonModel([]),{rows:[],coverage:[],different:0,missing:0});
 const m=comparisonModel([{...items[0],structured_content:{Zero:"0",Blank:"  "}}]);
 assert.equal(m.coverage[0].recorded,1);assert.equal(m.missing,1);assert.equal(m.different,0);
});
