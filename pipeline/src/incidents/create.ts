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
  if(ids.length){
    // Chunks stay below D1's bound-parameter limit.
    const points:{lat:number;lon:number;time:string;province:string}[]=[];
    for(let i=0;i<ids.length;i+=80){
      const part=ids.slice(i,i+80);
      const rows=await db.prepare("SELECT lat,lon,acq_datetime_utc AS time,province FROM detections WHERE id IN ("+part.map(()=>"?").join(",")+")").bind(...part).all<typeof points[number]>();
      points.push(...rows.results);
    }
    if(points.length!==ids.length||points.some(p=>p.province!==province))throw new CaseError(400,"invalid_observations");
    lat=points.reduce((sum,p)=>sum+p.lat,0)/points.length;lon=points.reduce((sum,p)=>sum+p.lon,0)/points.length;
    const dates=points.map(p=>p.time).sort();from=dates[0];to=dates.at(-1)!;
  } else if(!Number.isFinite(lat)||!Number.isFinite(lon)||provinceCodeAt(bundledProvinceIndex,lon,lat)!==province)throw new CaseError(400,"location_outside_scope");
  if(from>to)throw new CaseError(400,"invalid_date_range");
  const id=crypto.randomUUID(),now=new Date().toISOString();
  const row:CaseRow={id,title,province_code:province,lat,lon,observed_from:from,observed_to:to,evidence_state:"suspected",fire_kind:"unknown",work_status:"unassigned",assignee_id:null,version:0,is_public:0};
  const next={...row,version:1};
  await db.batch([
    db.prepare("INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id,title,province,lat,lon,from,to,now,now),
    ...ids.map(detection=>db.prepare("INSERT INTO incident_observations(detection_id,incident_id) VALUES(?,?)").bind(detection,id)),
    actionStatement(db,actor,row,"create",reason,next,[],req,hash,now,"Mở hồ sơ nghi vấn; chưa xác minh có cháy."),
    db.prepare("UPDATE incidents SET version=1 WHERE id=?").bind(id),
  ]);
  return next;
}
