import {checkProof} from "./proof.ts";
import { validIncidentType, decisionLabel, type IncidentType, CaseError, date, safeUrl, text, type EvidenceState, type FireKind } from "./model.ts";
import { requireRole, type Actor } from "../ops/permissions.ts";
export interface CaseRow {incident_type?:IncidentType;suggested_type?:IncidentType;id:string;title:string;province_code:string;lat:number;lon:number;observed_from:string;observed_to:string;evidence_state:EvidenceState;fire_kind:FireKind;work_status:string;assignee_id:string|null;version:number;is_public:number}
export async function digest(value:unknown) {
  return digestBytes(new TextEncoder().encode(JSON.stringify(value)));
}
export async function digestBytes(value:Uint8Array) {
  const bytes=await crypto.subtle.digest("SHA-256",value);
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
export function requestId(input:Record<string,unknown>) {const value=text(input.request_id,96);if(!/^[A-Za-z0-9_-]+$/.test(value))throw new CaseError(400,"invalid_request_id");return value;}
export function actionStatement(db:D1Database, actor:Actor, row:CaseRow, action:string, reason:string, after:unknown, refs:string[], request:string, hash:string, now:string, summary:string|null) {
  const unit=actor.memberships.find(m=>m.province_code===row.province_code)?.unit??"";
  return db.prepare("INSERT INTO incident_actions (id,incident_id,expected_version,request_id,actor_id,unit,action,reason,before_json,after_json,evidence_json,payload_hash,public_summary,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(),row.id,row.version,request,actor.email,unit,action,reason,JSON.stringify(row),JSON.stringify(after),JSON.stringify(refs),hash,summary,now);
}
export async function mutate(db:D1Database,actor:Actor,id:string,input:Record<string,unknown>) {
  const row=await db.prepare("SELECT * FROM incidents WHERE id=?").bind(id).first<CaseRow>();
  if(!row)throw new CaseError(404,"not_found");
  const action=text(input.action,32),req=requestId(input),hash=await digest(input);
  requireRole(actor,row.province_code,action==="note"||action==="claim"||action==="close"||action==="evidence"?["officer","reviewer"]:["reviewer"]);
  const previous=await db.prepare("SELECT payload_hash,after_json FROM incident_actions WHERE actor_id=? AND request_id=? AND incident_id=?").bind(actor.email,req,id).first<{payload_hash:string;after_json:string}>();
  if(previous){if(previous.payload_hash!==hash)throw new CaseError(409,"request_reused");return JSON.parse(previous.after_json);}
  if(!Number.isInteger(input.version)||input.version!==row.version)throw new CaseError(409,"incident_conflict");
  const now=new Date().toISOString(),reason=text(input.reason,2000);
  const next={...row,version:row.version+1};
  let summary:string|null=null, refs:string[]=[];
  const extra:D1PreparedStatement[]=[];
  if(action==="claim"){
    if(row.assignee_id&&row.assignee_id!==actor.email)throw new CaseError(409,"already_assigned");
    next.assignee_id=actor.email;next.work_status="in_progress";
  }else if(action==="assign"){
    const email=text(input.assignee,254).toLowerCase();
    if(!await db.prepare("SELECT 1 FROM ops_memberships WHERE province_code=? AND email=? AND active=1 AND role IN ('officer','reviewer')").bind(row.province_code,email).first())throw new CaseError(400,"invalid_assignee");
    next.assignee_id=email;next.work_status="in_progress";
  }
  else if(action==="close"){next.work_status="closed";}
  else if(action==="note"){ /* internal only */ }
  else if(action==="publish"){next.is_public=1;summary="Hồ sơ được công khai; trạng thái xác minh được ghi riêng.";}
  else if(action==="unpublish"){next.is_public=0;}
  else if(action==="evidence"){
    const kind=text(input.kind,16);if(!["news","field","document"].includes(kind))throw new CaseError(400,"invalid_evidence_kind");
    const title=text(input.title,500),url=safeUrl(input.url),observed=input.observed_at?date(input.observed_at):null;
    if(!url)throw new CaseError(400,"invalid_url");
    if(kind==="document"&&!new URL(url).hostname.endsWith(".gov.vn"))throw new CaseError(400,"official_url_required");
    const publicFlag=input.public===true?1:0;if(publicFlag)requireRole(actor,row.province_code,["reviewer"]);
    const evidenceId=crypto.randomUUID();
    extra.push(db.prepare("INSERT INTO incident_evidence(id,incident_id,kind,title,url,observed_at,added_by,public,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .bind(evidenceId,id,kind,title,url,observed,actor.email,publicFlag,now));
    if(input.area_ha!=null){
      requireRole(actor,row.province_code,["reviewer"]);
      const area=input.area_ha;
      if(typeof area!=="number"||!Number.isFinite(area)||area<0||area>35000000)throw new CaseError(400,"invalid_input");
      extra.push(db.prepare("INSERT OR REPLACE INTO incident_impacts(incident_id,area_ha,evidence_id) VALUES(?,?,?)").bind(id,area,evidenceId));
      refs=[evidenceId];
    }
  } else if(action==="verify"||action==="not_fire"||action==="insufficient"){
    if(row.evidence_state==="confirmed"||row.evidence_state==="not_fire")throw new CaseError(409,"revoke_first");
    if(action==="insufficient"){
      next.evidence_state="insufficient";next.incident_type="unknown";next.fire_kind="unknown";
      summary="Chưa đủ căn cứ để kết luận.";
    }else{
    if(!Array.isArray(input.evidence_refs)||!input.evidence_refs.length||input.evidence_refs.length>50||input.evidence_refs.some(x=>typeof x!=="string"))throw new CaseError(400,"evidence_required");
    refs=[...new Set(input.evidence_refs as string[])];
    const available=await db.prepare("SELECT e.kind,e.url,e.title,EXISTS(SELECT 1 FROM reports r WHERE 'report-'||r.id=e.id AND r.incident_id=e.incident_id AND r.state='approved') approved FROM incident_evidence e WHERE e.incident_id=? AND e.id IN ("+refs.map(()=>"?").join(",")+")").bind(id,...refs).all<{kind:string;url:string|null;title:string;approved:number}>();
    if(available.results.length!==refs.length)throw new CaseError(400,"invalid_evidence");
    checkProof(available.results,input.reviewed_sources===true);
    const type=input.incident_type;
    if(!validIncidentType(type)||type==="unknown"||(action==="not_fire"&&type!=="industrial"))throw new CaseError(400,"invalid_type");
    next.incident_type=type;
    next.evidence_state=type==="industrial"?"not_fire":"confirmed";
    next.fire_kind=type==="forest"?"forest":type==="industrial"?"unknown":"other";
    summary=decisionLabel(next)+". Căn cứ được lưu trong hồ sơ.";
    }
  } else if(action==="revoke"){
    if(row.evidence_state!=="confirmed"&&row.evidence_state!=="not_fire")throw new CaseError(409,"not_confirmed");
    next.evidence_state="suspected";next.incident_type="unknown";next.fire_kind="unknown";summary="Đã thu hồi xác minh; hồ sơ cần được xem xét lại.";
  } else throw new CaseError(400,"invalid_action");
  const statements=[actionStatement(db,actor,row,action,reason,next,refs,req,hash,now,summary),...extra,
    db.prepare("UPDATE incidents SET evidence_state=?,fire_kind=?,incident_type=?,work_status=?,assignee_id=?,version=version+1,is_public=?,updated_at=? WHERE id=?")
      .bind(next.evidence_state,next.fire_kind,next.incident_type??'unknown',next.work_status,next.assignee_id,next.is_public,now,id)];
  try {await db.batch(statements);}catch(error){if(String(error).includes("incident_conflict")||String(error).includes("UNIQUE"))throw new CaseError(409,"incident_conflict");throw error;}
  return next;
}
