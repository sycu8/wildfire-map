import {provinceCodeAt} from "../admin/provinces.ts";
import {bundledProvinceIndex} from "../boundaries/bundled.ts";
import {actionStatement,digest,type CaseRow} from "../incidents/actions.ts";
import {CaseError,response,text} from "../incidents/model.ts";
import {cleanPhoto,MAX_PHOTO} from "../reports/media.ts";
import type {ReportEnv} from "../reports/api.ts";
import {requireRole,type Actor} from "./permissions.ts";

export async function fieldVisit(request:Request,env:ReportEnv,actor:Actor){
 const match=/^\/api\/ops\/incidents\/([\w-]{1,96})\/visits(?:\/([a-f0-9-]{36}))?$/.exec(new URL(request.url).pathname);
 if(!match)return null;
 const [,id,photo]=match,db=env.DB,bucket=env.REPORT_MEDIA;
 const row=await db.prepare("SELECT * FROM incidents WHERE id=?").bind(id).first<CaseRow>();
 if(!row)throw new CaseError(404,"not_found");
 requireRole(actor,row.province_code,["officer","reviewer"]);
 if(request.method==="GET"){
  if(!photo)return response((await db.prepare(`SELECT id,actor,recorded_at,lat,lon,accuracy,note,status
   FROM field_visits WHERE incident_id=? AND province_code=? ORDER BY version DESC LIMIT 50`).bind(id,row.province_code).all()).results);
  if(!await db.prepare("SELECT 1 FROM field_visits WHERE incident_id=? AND province_code=? AND id=?").bind(id,row.province_code,photo).first())throw new CaseError(404,"not_found");
  const object=await bucket?.get("visits/"+photo+".jpg");
  if(!object)throw new CaseError(404,"not_found");
  return new Response(object.body,{headers:{"Content-Type":"image/jpeg","Cache-Control":"private,no-store","X-Content-Type-Options":"nosniff","Cross-Origin-Resource-Policy":"same-origin"}});
 }
 if(request.method!=="POST"||photo)throw new CaseError(405,"method_not_allowed");
 if(!bucket||!env.IMAGES)throw new CaseError(503,"unavailable");
 if(!request.headers.get("Content-Type")?.startsWith("multipart/form-data")||Number(request.headers.get("Content-Length")??Infinity)>MAX_PHOTO+16384)throw new CaseError(413,"photo_too_large");
 const data=await request.formData();
 const number=(key:string)=>Number(text(data.get(key),32));
 const lat=number("lat"),lon=number("lon"),accuracy=number("accuracy"),at=number("at");
 const status=text(data.get("status"),16),note=text(data.get("note"),1000);
 if(![lat,lon,accuracy,at].every(Number.isFinite)||accuracy<=0||Math.abs(Date.now()-at)>600000)throw new CaseError(400,"gps_expired");
 if(provinceCodeAt(bundledProvinceIndex,lon,lat)!==row.province_code)throw new CaseError(400,"location_outside_scope");
 if(status!=="closed"&&status!=="in_progress")throw new CaseError(400,"invalid_input");
 if(number("version")!==row.version||row.work_status==="closed")throw new CaseError(409,"incident_conflict");
 if(row.assignee_id&&row.assignee_id!==actor.email)throw new CaseError(409,"already_assigned");
 const file=data.get("photo");
 if(!file||typeof file==="string")throw new CaseError(400,"invalid_input");
 const {clean}=await cleanPhoto(file,env.IMAGES);
 const visit=crypto.randomUUID(),key="visits/"+visit+".jpg",now=new Date().toISOString();
 const next={...row,work_status:status,assignee_id:actor.email,version:row.version+1};
 const action=status==="closed"?"close":"claim";
 const statements=[
  actionStatement(db,actor,row,action,"Kiểm tra hiện trường · "+note,next,[],visit,await digest({visit,id,status}),now,null),
  db.prepare(`INSERT INTO field_visits(id,incident_id,province_code,actor,recorded_at,lat,lon,accuracy,note,status,version)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(visit,id,row.province_code,actor.email,new Date(at).toISOString(),lat,lon,accuracy,note,status,next.version),
  db.prepare("UPDATE incidents SET work_status=?,assignee_id=?,version=version+1,updated_at=? WHERE id=? AND version=?").bind(status,actor.email,now,id,row.version)
 ];
 await bucket.put(key,clean,{httpMetadata:{contentType:"image/jpeg"}});
 try{await db.batch(statements);}
 catch(err){
  if(!await db.prepare("SELECT 1 FROM field_visits WHERE id=?").bind(visit).first())await bucket.delete(key);
  if(/incident_conflict|UNIQUE/.test(String(err)))throw new CaseError(409,"incident_conflict");
  throw err;
 }
 return response({id:visit},201);
}
