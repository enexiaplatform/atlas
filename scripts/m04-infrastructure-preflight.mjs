import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Validates supplied records only; never contacts a provider or authorizes an operation.
export const frozen = Object.freeze({
  "atlas": "b0abce7a0faa027091c074bf795856f019980bc4",
  "memoire": "ba21eda1a16a0d1fd19c58cf9f73bb9c81c4f732",
  "archive": "8c77284fb200f47192afdeff17247251f729e9b6003e44e02d4f38725db5165c"
});
export function assess(r,digest){
 const errors=[];const check=(ok,code)=>{if(!ok)errors.push(code)};
 const ref=x=>typeof x==="string"&&x.trim()===x&&x.length>=3&&x.length<=300&&!/[\r\n]/.test(x);
 const vid=x=>typeof x==="string"&&/^prj_[A-Za-z0-9]{8,}$/.test(x);
 const sid=x=>typeof x==="string"&&/^[a-z]{20}$/.test(x);
 const money=x=>Number.isSafeInteger(x)&&x>=0;
 const origin=x=>typeof x==="string"&&/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(x);
 const date=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().replace(".000Z","Z")===x;
 if(!r||typeof r!=="object"||Array.isArray(r))return {status:"BLOCKED",errors:["RECORD_INVALID"],authorization:"NONE"};
 check(r.schemaVersion===1,"SCHEMA_VERSION");
 check(r.environment==="isolated-hosted-staging"&&r.data==="synthetic-only","ENVIRONMENT");
 check(r.release?.atlas===frozen.atlas&&r.release?.memoire===frozen.memoire,"RELEASE_PAIR");
 check(digest===frozen.archive,"ARCHIVE_DIGEST");
 for(const k of ["autoDeploy","productionDeploy","liveMigration","binaryIngestion","automaticMerge","schedulerEnabled"])check(r.controls?.[k]===false,"CONTROL_"+k);
 const v=r.providers?.vercel??{},s=r.providers?.supabase??{};
 check(ref(v.teamId)&&ref(v.capacityEvidence)&&ref(v.operatorEvidence)&&ref(v.protectionEntitlementEvidence),"VERCEL_PROVIDER");
 check(ref(s.organizationId)&&ref(s.capacityEvidence)&&ref(s.operatorEvidence),"SUPABASE_PROVIDER");
 const a=r.targets?.atlas??{},m=r.targets?.memoire??{};
 for(const [name,t] of [["ATLAS",a],["MEMOIRE",m]]){
  check(vid(t.vercelProjectId),name+"_VERCEL_ID");check(sid(t.supabaseProjectRef),name+"_SUPABASE_REF");
  check(origin(t.previewOrigin),name+"_PREVIEW_ORIGIN");
  check(sid(t.supabaseProjectRef)&&t.issuerOrigin==="https://"+t.supabaseProjectRef+".supabase.co",name+"_ISSUER");
  check(t.vercelRegion==="sin1"&&t.supabaseRegion==="ap-southeast-1",name+"_REGION");
  check(t.gitAutoDeploy===false&&t.productionAliasAssigned===false&&t.protectedPreview===true,name+"_DEPLOYMENT_CONTROLS");
  check(ref(t.isolationEvidence)&&ref(t.protectionEvidence)&&ref(t.roleEvidence),name+"_EVIDENCE");
 }
 check(a.vercelProjectId!==m.vercelProjectId&&a.supabaseProjectRef!==m.supabaseProjectRef&&a.previewOrigin!==m.previewOrigin,"TARGET_COLLISION");
 const x=r.excludedExistingTargets??{};
 const list=(v,f)=>Array.isArray(v)&&v.length>0&&v.every(f)&&new Set(v).size===v.length;
 check(list(x.vercelProjectIds,vid)&&list(x.supabaseProjectRefs,sid)&&ref(x.inventoryEvidence),"EXCLUSION_INVENTORY");
 if(Array.isArray(x.vercelProjectIds)&&Array.isArray(x.supabaseProjectRefs))check(![a,m].some(t=>x.vercelProjectIds.includes(t.vercelProjectId)||x.supabaseProjectRefs.includes(t.supabaseProjectRef)),"EXCLUDED_TARGET");
 const b=r.budget??{};
 check(b.currency==="USD"&&money(b.monthlyEstimateCents)&&b.monthlyEstimateCents>0&&money(b.monthlyCeilingCents)&&b.monthlyEstimateCents<=b.monthlyCeilingCents&&ref(b.costEvidence),"BUDGET");
 const o=r.operations??{};
 for(const k of ["platformOwner","atlasOperator","memoireOperator","databaseOperator","identityOperator","securityOperator","runnerEvidence","tokenSourceEvidence","backupDestinationEvidence","alertRouteEvidence"])check(ref(o[k]),"OPS_"+k);
 check(o.backupEncrypted===true&&o.backupIntervalMinutes===30&&o.retentionDays===7&&o.revocationTargetMinutes===15&&o.rpoMinutes===60&&o.rtoMinutes===120,"OPS_TARGETS");
 const p=r.provisioningApproval??{};
 check(p.decision==="APPROVED"&&ref(p.owner)&&ref(p.recordReference)&&date(p.approvedAt),"PROVISIONING_APPROVAL");
 return {status:errors.length?"BLOCKED":"ELIGIBLE_FOR_OWNER_DEPLOYMENT_REVIEW",errors,authorization:"NONE"};
}

export function run(args) {
  if(args.length!==2) return {status:'BLOCKED',errors:['USAGE_RECORD_JSON_AND_ARCHIVE_ZIP'],authorization:'NONE'};
  try {
    const record=JSON.parse(readFileSync(args[0],'utf8'));
    const digest=createHash('sha256').update(readFileSync(args[1])).digest('hex');
    return assess(record,digest);
  } catch { return {status:'BLOCKED',errors:['INPUT_READ_OR_PARSE_FAILED'],authorization:'NONE'}; }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=run(process.argv.slice(2));
  console.log(JSON.stringify(result,null,2));
  process.exitCode=result.status==='BLOCKED'?1:0;
}
