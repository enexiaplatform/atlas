import test from "node:test";
import assert from "node:assert/strict";
import { evidenceSummary, selectedEvidence, evidencePack } from "../src/evidence-model.mjs";
const sample=[
  {
    "id": "a",
    "source_id": "s",
    "title": "Máy A",
    "source": "Brochure",
    "claim": "Claim",
    "kind": "Fact",
    "passage": "…quoted passage…",
    "version": 3,
    "verification_status": "Verified",
    "owner_id": "private"
  },
  {
    "id": "a",
    "source_id": "s",
    "title": "Máy A",
    "source": "Brochure",
    "claim": "Estimate",
    "kind": "Estimate",
    "passage": "Other passage",
    "version": 3,
    "verification_status": "Verified"
  },
  {
    "id": "b",
    "source_id": "t",
    "title": "B",
    "source": "Lab",
    "claim": "Hypothesis",
    "kind": "Hypothesis",
    "passage": "Test",
    "version": 1,
    "verification_status": "Unverified"
  },
  {
    "id": "b",
    "source_id": "u",
    "title": "B",
    "source": "Doc",
    "claim": "Document",
    "kind": "Document",
    "passage": "Extract",
    "version": 1,
    "verification_status": "Unverified"
  },
  {
    "id": "c",
    "source_id": "v",
    "title": "C",
    "source": "Unknown",
    "claim": "unknown",
    "kind": "__proto__",
    "passage": "Excerpt",
    "version": 2,
    "verification_status": "Disputed"
  }
];
test("summary separates claims and record-level verification",()=>{
 const s=evidenceSummary(sample);
 assert.deepEqual(s,{total:5,assets:3,verifiedRecords:2,counts:{Fact:1,Estimate:1,Hypothesis:1,Document:1,Other:1}});
});
test("selection preserves excerpt order, including repeated source IDs",()=>{
 assert.deepEqual(selectedEvidence(sample,[3,0,0,-1,99,1.5]),[sample[0],sample[3]]);
 assert.deepEqual(selectedEvidence(sample,[0,1]),[sample[0],sample[1]]);
 assert.deepEqual(selectedEvidence([], [0]),[]);
});
test("pack retains literal excerpt provenance and only selected metadata",()=>{
 const p=evidencePack(selectedEvidence(sample,[0]),"scanner","2026-12-02T00:00:00Z");
 assert.equal(p.schema,"atlas.evidence-snapshot.v1");
 assert.equal(p.query,"scanner");
 assert.equal(p.citations.length,1);
 assert.equal(p.citations[0].excerpt,sample[0].passage);
 assert.equal(p.citations[0].recordVersion,3);
 assert.equal(p.citations[0].recordVerification,"Verified");
 assert.ok(!JSON.stringify(p).includes("private"));
});
test("empty evidence has no fabricated citations",()=>{
 assert.equal(evidenceSummary([]).total,0);
 assert.deepEqual(evidencePack([],"missing","").citations,[]);
});
