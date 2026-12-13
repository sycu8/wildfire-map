import { CaseError,text } from "./model.ts";
import { actionStatement,digest,requestId,type CaseRow } from "./actions.ts";
import { requireRole,type Actor } from "../ops/permissions.ts";
export async function restructure(db:D1Database,actor:Actor,sourceId:string,input:Record<string,unknown>) {
  const source=await db.prepare("SELECT * FROM incidents WHERE id=?").bind(sourceId).first<CaseRow>();
  if(!source)throw new CaseError(404,"not_found");requireRole(actor,source.province_code,["reviewer"]);
  const req=requestId(input),hash=await digest(input),kind=text(input.action,16),reason=text(input.reason,2000);
  if(kind!=="split"&&kind!=="merge")throw new CaseError(400,"invalid_action");
  const prev=await db.prepare("SELECT payload_hash,after_json FROM incident_actions WHERE incident_id=? AND actor_id=? AND request_id=?").bind(sourceId,actor.email,req).first<{payload_hash:string;after_json:string}>();
  if(prev){if(prev.payload_hash!==hash)throw new CaseError(409,"request_reused");return JSON.parse(prev.after_json);}
  if(source.version!==input.version)throw new CaseError(409,"incident_conflict");
  if(await db.prepare("SELECT 1 FROM incident_links WHERE from_id=? AND relation='merged_into'").bind(sourceId).first())throw new CaseError(409,"already_merged");
  const now=new Date().toISOString();
  const members=await db.prepare("SELECT detection_id FROM incident_observations WHERE incident_id=? LIMIT 501").bind(sourceId).all<{detection_id:string}>();
  if(members.results.length>500)throw new CaseError(400,"too_many_observations");
  let target:CaseRow, moved:string[], newCase=false;
  const statements:D1PreparedStatement[]=[];
  if(kind==="merge"){
    const targetId=text(input.target_id,96);if(targetId===sourceId)throw new CaseError(400,"same_incident");
    const found=await db.prepare("SELECT * FROM incidents WHERE id=?").bind(targetId).first<CaseRow>();
    if(!found)throw new CaseError(404,"target_not_found");target=found;
    requireRole(actor,target.province_code,["reviewer"]);
    if(target.version!==input.target_version)throw new CaseError(409,"incident_conflict");
    if(await db.prepare("SELECT 1 FROM incident_links WHERE from_id=? AND relation='merged_into'").bind(targetId).first())throw new CaseError(409,"already_merged");
    const count=await db.prepare("SELECT COUNT(*) AS n FROM incident_observations WHERE incident_id=?").bind(targetId).first<{n:number}>();
    if((count?.n??0)+members.results.length>500)throw new CaseError(400,"too_many_observations");
    moved=members.results.map(p=>p.detection_id);
  }else {
    if(!Array.isArray(input.observation_ids)||!input.observation_ids.length||input.observation_ids.some(id=>typeof id!=="string"))throw new CaseError(400,"invalid_observations");
    moved=[...new Set(input.observation_ids as string[])];
    if(moved.length>=members.results.length||moved.some(id=>!members.results.some(p=>p.detection_id===id)))throw new CaseError(400,"invalid_split");
    const id=crypto.randomUUID();
    target={...source,id,title:text(input.title,180),version:0,evidence_state:"suspected",fire_kind:"unknown",work_status:"unassigned",assignee_id:null,is_public:0};
    newCase=true;
    statements.push(db.prepare("INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,target.title,target.province_code,target.lat,target.lon,target.observed_from,target.observed_to,now,now));
  }
  const outcome={source_id:sourceId,target_id:target.id,moved,action:kind};
  statements.push(actionStatement(db,actor,source,kind,reason,outcome,[],req,hash,now,kind==="merge"?"Hồ sơ đã được gộp; xem hồ sơ đích.":"Đã tách một phần quan sát; cần xem xét lại kết luận."));
  statements.push(actionStatement(db,actor,target,kind,reason,outcome,[],req,hash,now,"Phạm vi hồ sơ thay đổi; cần xác minh lại."));
  for(let i=0;i<moved.length;i+=80){const part=moved.slice(i,i+80);statements.push(db.prepare("UPDATE incident_observations SET incident_id=? WHERE incident_id=? AND detection_id IN ("+part.map(()=>"?").join(",")+")").bind(target.id,sourceId,...part));}
  // Retain original evidence and explicit links. No automatic copying of a confirmation.
  statements.push(db.prepare("INSERT INTO incident_links(from_id,to_id,relation,created_at) VALUES(?,?,?,?)").bind(kind==="merge"?sourceId:target.id,kind==="merge"?target.id:sourceId,kind==="merge"?"merged_into":"split_from",now));
  for(const row of [source,target]){
    statements.push(db.prepare("UPDATE incidents SET evidence_state='suspected',fire_kind='unknown',incident_type='unknown',suggested_type='unknown',version=version+1,updated_at=?,work_status=? WHERE id=?").bind(now,kind==="merge"&&row.id===sourceId?"closed":row.work_status,row.id));
    statements.push(db.prepare("UPDATE incidents SET lat=COALESCE((SELECT AVG(d.lat) FROM incident_observations o JOIN detections d ON d.id=o.detection_id WHERE o.incident_id=?),lat),lon=COALESCE((SELECT AVG(d.lon) FROM incident_observations o JOIN detections d ON d.id=o.detection_id WHERE o.incident_id=?),lon),observed_from=COALESCE((SELECT MIN(d.acq_datetime_utc) FROM incident_observations o JOIN detections d ON d.id=o.detection_id WHERE o.incident_id=?),observed_from),observed_to=COALESCE((SELECT MAX(d.acq_datetime_utc) FROM incident_observations o JOIN detections d ON d.id=o.detection_id WHERE o.incident_id=?),observed_to) WHERE id=?").bind(row.id,row.id,row.id,row.id,row.id));
  }
  if(newCase)statements.push(db.prepare("UPDATE incidents SET is_public=? WHERE id=?").bind(source.is_public,target.id));
  try{await db.batch(statements);}catch(error){if(String(error).includes("incident_conflict")||String(error).includes("UNIQUE"))throw new CaseError(409,"incident_conflict");throw error;}
  return outcome;
}
