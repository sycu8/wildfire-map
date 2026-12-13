import {CaseError,text,response} from "./model.ts";
import {requireRole,type Actor} from "../ops/permissions.ts";
import {PROVINCE_CATALOG} from "../admin/provinces.ts";

export async function pressQueue(db:D1Database,actor:Actor,params:URLSearchParams) {
  const province=params.get("province")??"";
  const admin=actor.memberships.some(m=>m.role==="admin");
  if(!admin) requireRole(actor,province,["officer","reviewer"]);
  const year=params.get("year")??"";
  const offset=Number(params.get("offset")??0);
  if(!Number.isSafeInteger(offset)||offset<0||year&&!/^20\d\d$/.test(year))throw new CaseError(400,"invalid_input");
  const bucket=params.get("bucket")||"pending";
  if(!["pending","recheck","approved"].includes(bucket))throw new CaseError(400,"invalid_input");
  const pending="NOT EXISTS(SELECT 1 FROM press_decisions x WHERE x.lead_id=l.id)";
  const filter=bucket==="approved"?"f.decision='approved'":bucket==="recheck"?"f.decision='recheck' AND "+pending:pending;
  const where="LEFT JOIN press_followups f ON f.lead_id=l.id LEFT JOIN detections alt ON alt.id=f.candidate_id AND alt.province=l.province_code WHERE "+filter+" AND (?1='' OR l.province_code=?1) AND (?2='' OR substr(l.day,1,4)=?2)";
  const [count,rows]=await Promise.all([
    db.prepare("SELECT count(*) total FROM press_leads l "+where).bind(province,year).all(),
    db.prepare(`SELECT l.*, f.decision,f.seq,f.locality,f.findings,f.next_step,f.start_day,
      alt.lat candidate_lat,alt.lon candidate_lon,alt.acq_datetime_utc candidate_time,
      (SELECT i.id FROM incidents i WHERE i.id=f.incident_id AND i.is_public=1) public_case,
      a.flags,a.checked_sources,a.hosts,a.score, d.lat,d.lon,d.near_built_up,d.acq_datetime_utc,d.filter_reason,d.landcover_class,
      (SELECT json_group_array(json_object('title',s.title,'url',s.url)) FROM press_sources s WHERE s.lead_id=l.id) sources
      FROM press_leads l LEFT JOIN press_audits a ON a.lead_id=l.id LEFT JOIN detections d ON d.id=l.detection_id AND d.province=l.province_code
      ${where} ORDER BY (l.detection_id IS NOT NULL) DESC,coalesce(a.score,0) DESC,l.priority DESC,l.day DESC,l.id LIMIT 30 OFFSET ?3`).bind(province,year,offset).all()
  ]);
  return response({total:count.results[0]?.total,items:rows.results.map(row=>({...row,
    province:PROVINCE_CATALOG.find(p=>p.code===row.province_code)?.name_vi,
    sources:JSON.parse(String(row.sources))}))});
}

export async function dismissPress(db:D1Database,actor:Actor,input:Record<string,unknown>){
  const province=text(input.province_code,2),id=text(input.lead_id,200);
  requireRole(actor,province,["reviewer"]);
  const result=await db.prepare(`INSERT OR IGNORE INTO press_decisions(lead_id,actor,reason)
    SELECT id,?,? FROM press_leads WHERE id=? AND province_code=?`).bind(actor.email,text(input.reason,1000),id,province).run();
  if(!result.meta.changes)throw new CaseError(409,"not_pending");
  return response({ok:true});
}

export async function pressEvidence(db:D1Database,id:string,province:string){
  const {results}=await db.prepare(`SELECT s.title,s.url FROM press_leads l JOIN press_sources s ON l.id=s.lead_id
    WHERE l.id=? AND l.province_code=? AND NOT EXISTS(SELECT 1 FROM press_decisions x WHERE x.lead_id=l.id)
    ORDER BY s.url LIMIT 20`).bind(id,province).all<{title:string;url:string}>();
  if(!results.length)throw new CaseError(409,"not_pending");
  return results;
}
