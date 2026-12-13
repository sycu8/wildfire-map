import {pressEvidence} from "./press.ts";
import {suggestSelection} from "./review.ts";
import { CaseError, date, text } from "./model.ts";
import { actionStatement, digest, requestId, type CaseRow } from "./actions.ts";
import { requireRole,type Actor } from "../ops/permissions.ts";
import { provinceCodeAt } from "../admin/provinces.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
export async function createIncident(db:D1Database,actor:Actor,input:Record<string,unknown>) {
  const province=text(input.province_code,2);requireRole(actor,province,["officer","reviewer"]);
  const req=requestId(input), hash=await digest(input);
  const existing=await db.prepare("SELECT payload_hash,after_json FROM incident_actions WHERE actor_id=? AND request_id=? AND action='create' LIMIT 1").bind(actor.email,req).first<{payload_hash:string;after_json:string}>();
  if(existing){if(existing.payload_hash!==hash)throw new CaseError(409,"request_reused");return JSON.parse(existing.after_json);}
  const title=text(input.title,180),reason=text(input.reason,2000);
  const ids=input.observation_ids??[];
  if(!Array.isArray(ids)||ids.length>500||ids.some(x=>typeof x!=="string"||x.length>160)||new Set(ids).size!==ids.length)throw new CaseError(400,"invalid_observations");
  let lat=Number(input.lat),lon=Number(input.lon),from=date(input.observed_from),to=date(input.observed_to);
  const {points,suggested_type,stories}=await suggestSelection(db,province,ids as string[]);
  if(points.length){
    lat=points.reduce((sum,p)=>sum+p.lat,0)/points.length;lon=points.reduce((sum,p)=>sum+p.lon,0)/points.length;
    const dates=points.map(p=>p.time).sort();from=dates[0];to=dates.at(-1)!;
  } else if(!Number.isFinite(lat)||!Number.isFinite(lon)||provinceCodeAt(bundledProvinceIndex,lon,lat)!==province)throw new CaseError(400,"location_outside_scope");
  if(from>to)throw new CaseError(400,"invalid_date_range");
  const lead=input.lead_id?text(input.lead_id,200):null;
  if(lead && (!points.length && (input.lat==null||input.lon==null) || Date.parse(to)>Date.now()))throw new CaseError(400,"invalid_input");
  const evidence=lead?await pressEvidence(db,lead,province):[];
  const sources=[...new Map([...evidence,...stories].map(s=>[s.url,s])).values()];
  const id=crypto.randomUUID(),now=new Date().toISOString();
  const row:CaseRow={id,title,province_code:province,lat,lon,observed_from:from,observed_to:to,evidence_state:"suspected",fire_kind:"unknown",work_status:"unassigned",assignee_id:null,version:0,is_public:0};
  const next={...row,incident_type:'unknown',suggested_type,version:1};
  await db.batch([
    db.prepare("INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,title,province,lat,lon,from,to,now,now),
    ...ids.map(detection=>db.prepare("INSERT INTO incident_observations(detection_id,incident_id) VALUES(?,?)").bind(detection,id)),
    ...sources.map(story=>db.prepare("INSERT INTO incident_evidence(id,incident_id,kind,title,url,added_by,public,created_at) VALUES(?,?,'news',?,?,?,0,?)")
      .bind(crypto.randomUUID(),id,story.title,story.url,"FireTrace",now)),
    ...(lead?[db.prepare("INSERT INTO press_decisions(lead_id,incident_id,actor,reason) VALUES(?,?,?,?)").bind(lead,id,actor.email,reason)]:[]),
    actionStatement(db,actor,row,"create",reason,next,[],req,hash,now,"Mở hồ sơ nghi vấn; chưa xác minh có cháy."),
    db.prepare("UPDATE incidents SET version=1,suggested_type=? WHERE id=?").bind(suggested_type,id),
  ]);
  return next;
}
