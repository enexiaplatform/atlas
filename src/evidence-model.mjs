/** @typedef {{id:string,source_id:string,title:string,source:string,claim:string,kind:string,passage:string,version:number,verification_status:string}} Citation */
/** @param {Citation[]} items */
export function evidenceSummary(items){
 const counts={Fact:0,Estimate:0,Hypothesis:0,Document:0,Other:0};
 for(const item of items){
  const kind=Object.hasOwn(counts,item.kind)?item.kind:"Other";
  counts[kind]++;
 }
 return {total:items.length,assets:new Set(items.map(x=>x.id)).size,verifiedRecords:items.filter(x=>x.verification_status==="Verified").length,counts};
}
/** @param {Citation[]} items @param {number[]} indices */
export function selectedEvidence(items,indices){
 const chosen=new Set(indices.filter(i=>Number.isInteger(i)&&i>=0&&i<items.length));
 return items.filter((_,i)=>chosen.has(i));
}
/** @param {Citation[]} items @param {string} query @param {string} exportedAt */
export function evidencePack(items,query,exportedAt){
 return {schema:"atlas.evidence-snapshot.v1",query,exportedAt,notice:"Selected search excerpts only. Record-level verification is not claim verification. Not an approved publication. Share only when authorized.",citations:items.map(c=>({assetId:c.id,sourceId:c.source_id,title:c.title,source:c.source,claim:c.claim,kind:c.kind,excerpt:c.passage,recordVersion:c.version,recordVerification:c.verification_status}))};
}
