import {CaseError} from "./model.ts";
type Source={kind:string;title:string;url:string|null;approved:number};
// Reviewers must also attest that the cited originals independently support this
// place, time and type. A link alone never establishes those facts.
export function checkProof(rows:Source[],attested:boolean) {
  if(!attested) throw new CaseError(400,"review_required");
  const origins=new Set<string>(), titles=new Set<string>();
  let primary=false;
  for(const row of rows){
    if(!row.url || !row.url.startsWith("https://") || row.kind==="report"&&!row.approved)
      throw new CaseError(400,"invalid_evidence");
    const host=new URL(row.url).hostname.toLowerCase().replace(/^www\./,"").replace(/\.$/,"");
    const domain=host.split(".").slice(/\.(com|org|net|gov|edu)\.vn$/.test(host)?-3:-2).join(".");
    if(row.kind==="document"){
      if(!host.endsWith(".gov.vn"))throw new CaseError(400,"official_url_required");
      primary=true;
    }
    if(row.kind==="field") primary=true; // signed inspection record, not a community photo
    origins.add(row.kind==="report"?"community":domain);
    titles.add(row.title.toLowerCase().replace(/[^\p{L}\d]/gu,""));
  }
  if(!primary&&(origins.size<2||titles.size<2))throw new CaseError(400,"independent_sources_required");
}
