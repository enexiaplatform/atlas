/** @typedef {{id:string,title:string,version:number,lifecycle_status:string,verification_status:string,classification:string,updated_at:string,structured_content:Record<string,string>}} ComparisonAsset */
/** @param {ComparisonAsset[]} items */
export function comparisonModel(items){
 const keys=[...new Set(items.flatMap(a=>Object.keys(a.structured_content)))];
 const rows=keys.map(field=>{
  const values=items.map(a=>Object.hasOwn(a.structured_content,field)?a.structured_content[field].trim():"");
  const present=values.filter(v=>v!=="").length;
  return {field,values,present,kind:present!==items.length?"missing":new Set(values).size>1?"different":"same"};
 });
 const coverage=items.map((a,i)=>({id:a.id,title:a.title,recorded:rows.filter(r=>r.values[i]!=="").length,total:keys.length}));
 return {rows,coverage,different:rows.filter(r=>r.kind==="different").length,missing:rows.filter(r=>r.kind==="missing").length};
}
/** @param {unknown} value */
export function spreadsheetCell(value){
 let s=String(value??"");
 if(/^[\s\uFEFF\u200B-\u200D]*[=+\-@]/u.test(s)||/^[\t\r\n]/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
/** @param {ComparisonAsset[]} items */
export function comparisonCsv(items){
 const model=comparisonModel(items);
 const table=[
 ["Field","Comparison status",...items.map(a=>a.title)],
 ["Record version","Snapshot metadata",...items.map(a=>a.version)],
 ["Lifecycle","Snapshot metadata",...items.map(a=>a.lifecycle_status)],
 ["Verification","Snapshot metadata",...items.map(a=>a.verification_status)],
 ["Classification","Snapshot metadata",...items.map(a=>a.classification)],
 ["Updated","Snapshot metadata",...items.map(a=>a.updated_at)],
 ...model.rows.map(r=>[r.field,r.kind,...r.values])
 ];
 return "\uFEFF"+table.map(r=>r.map(spreadsheetCell).join(",")).join("\r\n")+"\r\n";
}
