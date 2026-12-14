import {reportablePcccr,sourceKey} from "./pcccr.ts";
import {CaseError,response,text,date,validIncidentType} from "../incidents/model.ts";
import {digest,digestBytes} from "../incidents/actions.ts";
import {sameOriginWrite} from "../ops/auth.ts";
import {provinceCodeAt} from "../admin/provinces.ts";
import {bundledProvinceIndex} from "../boundaries/bundled.ts";
import {cleanPhoto,type ImageService} from "./media.ts";
export interface ReportEnv {DB:D1Database;REPORT_MEDIA?:R2Bucket;IMAGES?:ImageService;TURNSTILE_SECRET?:string;TURNSTILE_SITE_KEY?:string;REPORTS_ENABLED?:string}
export async function rate(db:D1Database,key:string,limit:number,expires:string) {
  const result=await db.prepare("INSERT INTO community_rate_limits(key,n,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n").bind(key,expires).first<{n:number}>();
  if(!result||result.n>limit)throw new CaseError(429,"too_many_submissions");
}
export async function verifyTurnstile(token:string,secret:string,hostname:string,fetcher:typeof fetch=fetch) {
  const checked=await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({secret,response:token}),signal:AbortSignal.timeout(10000)});
  const data=await checked.json() as {success?:boolean;hostname?:string;action?:string};
  if(!checked.ok||data.success!==true||data.hostname!==hostname||data.action!=="firetrace_report")throw new CaseError(400,"verification_failed");
}
export async function boundedForm(request:Request) {
  if(!request.headers.get("Content-Type")?.startsWith("multipart/form-data"))throw new CaseError(415,"multipart_required");
  const reader=request.body?.getReader();if(!reader)throw new CaseError(400,"invalid_body");
  const chunks:Uint8Array[]=[];let length=0;
  for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>16*1024*1024){await reader.cancel();throw new CaseError(413,"body_too_large");}chunks.push(value);}
  const blob=new Blob(chunks);
  return new Response(blob,{headers:{"Content-Type":request.headers.get("Content-Type")!}}).formData();
}
export async function reportApi(request:Request,env:ReportEnv) {
  try{
    const url=new URL(request.url);
    const publicId=/^\/api\/reports\/([a-f0-9-]{36})$/.exec(url.pathname)?.[1];
    if(publicId&&request.method==="GET"){
      const row=await env.DB.prepare("SELECT r.public_description AS description,r.lat,r.lon,r.observed_at,r.incident_id FROM reports r JOIN incidents i ON i.id=r.incident_id WHERE r.id=? AND r.state='approved' AND i.is_public=1").bind(publicId).first();
      if(!row)return response({error:"not_found"},404);
      const media=await env.DB.prepare("SELECT id FROM report_media WHERE report_id=?").bind(publicId).all();
      return response({...row,media:media.results});
    }
    const statusId=/^\/api\/reports\/([a-f0-9-]{36})\/status$/.exec(url.pathname)?.[1];
    if(statusId&&request.method==="GET"){
      const receipt=request.headers.get("X-Receipt-Token");
      if(!receipt||receipt.length<64||receipt.length>128)return response({error:"not_found"},404);
      const row=await env.DB.prepare("SELECT state,observed_at FROM reports WHERE id=? AND receipt_hash=?").bind(statusId,await digest(receipt)).first();
      return row?response(row):response({error:"not_found"},404);
    }
    if(url.pathname==="/api/reports/config"&&request.method==="GET")return response({enabled:env.REPORTS_ENABLED==="true"&&!!env.REPORT_MEDIA&&!!env.IMAGES&&!!env.TURNSTILE_SECRET,sitekey:env.TURNSTILE_SITE_KEY??null});
    if(url.pathname.startsWith("/api/report-media/")&&request.method==="GET")return await publicMedia(url.pathname.split("/").at(-1)!,env);
    if(url.pathname!=="/api/reports"||request.method!=="POST")return response({error:"not_found"},404);
    if(env.REPORTS_ENABLED!=="true"||!env.REPORT_MEDIA||!env.IMAGES||!env.TURNSTILE_SECRET)throw new CaseError(503,"reports_unavailable");
    sameOriginWrite(request);
    const now=new Date(),day=now.toISOString().slice(0,10),hour=now.toISOString().slice(0,13),month=day.slice(0,7);
    const ip=await digest([request.headers.get("CF-Connecting-IP")??"unknown",day,env.TURNSTILE_SECRET]);
    const expiry=new Date(now.getTime()+32*86400000).toISOString();
    await rate(env.DB,"ip:"+hour+":"+ip,5,expiry);
    const form=await boundedForm(request);
    const req=text(form.get("request_id"),96),receipt=text(form.get("receipt_token"),128);
    if(!/^[a-f0-9-]{36}$/.test(req)||receipt.length<64)throw new CaseError(400,"invalid_request_id");
    const description=text(form.get("description"),2000),observed=date(form.get("observed_at"));
    const reportedType=form.get("reported_type")??"unknown";
    if(!validIncidentType(reportedType))throw new CaseError(400,"invalid_type");
    const observation=form.has("observation_id")?text(form.get("observation_id"),160):null;
    const pc=form.has("pcccr_id")?sourceKey(String(form.get("pcccr_id"))):null;
    if(form.has("pcccr_id")&&(!pc||observation||form.has("case_id")))throw new CaseError(400,"invalid_observation");
    const lat=Number(form.get("lat")),lon=Number(form.get("lon"));
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||new Date(observed).getTime()>now.getTime()+300000)throw new CaseError(400,"invalid_location_or_time");
    let province:string|null;
    if(pc){
      const [point]=await reportablePcccr(env.DB,+now,pc);
      if(!point||point.lat!==lat||point.lon!==lon)throw new CaseError(400,"invalid_observation");
      province=point.province;
    }else if(observation){
      // A report for a selected point must keep the public observation's original location.
      const caseId=form.has("case_id")?text(form.get("case_id"),96):null;
      const point=caseId?await env.DB.prepare(`SELECT d.lat,d.lon,d.province FROM incidents i
        JOIN incident_observations o ON o.incident_id=i.id JOIN detections d ON d.id=o.detection_id
        WHERE i.id=? AND i.is_public=1 AND o.detection_id=? AND d.province=i.province_code
        AND NOT EXISTS(SELECT 1 FROM incident_links l WHERE l.from_id=i.id AND l.relation='merged_into')`)
        .bind(caseId,observation).first<{lat:number;lon:number;province:string}>()
        :await env.DB.prepare(`SELECT lat,lon,province FROM detections WHERE id=? AND province IS NOT NULL
        AND (filter_reason IS NULL OR filter_reason='') AND landcover_class IN (10,95)
        AND COALESCE(near_built_up,0)=0`).bind(observation).first<{lat:number;lon:number;province:string}>();
      if(!point||point.lat!==lat||point.lon!==lon)throw new CaseError(400,"invalid_observation");
      province=point.province;
    }else province=provinceCodeAt(bundledProvinceIndex,lon,lat);
    if(!province)throw new CaseError(400,"location_outside_vietnam");
    const files=form.getAll("photos").filter((f):f is File=>typeof f!=="string"&&f.size>0);
    if(files.length>3)throw new CaseError(400,"too_many_photos");
    const hashes=[];for(const f of files){if(f.size>5*1024*1024)throw new CaseError(400,"photo_too_large");hashes.push(await digestBytes(new Uint8Array(await f.arrayBuffer())));}
    const hash=await digest([description,observed,lat,lon,hashes,pc?"pcccr:"+pc:observation,reportedType]),receiptHash=await digest(receipt);
    const old=await env.DB.prepare("SELECT id,payload_hash,receipt_hash FROM reports WHERE request_id=?").bind(req).first<{id:string;payload_hash:string;receipt_hash:string}>();
    if(old){if(old.payload_hash!==hash||old.receipt_hash!==receiptHash)throw new CaseError(409,"request_reused");return response({id:old.id,state:"pending"});}
    const token=text(form.get("cf-turnstile-response"),2048);await verifyTurnstile(token,env.TURNSTILE_SECRET,url.hostname);
    try{await env.DB.prepare("INSERT INTO submission_tokens(token_hash,created_at) VALUES(?,?)").bind(await digest(token),now.toISOString()).run();}catch{throw new CaseError(400,"verification_reused");}
    await rate(env.DB,"reports:day:"+day,100,expiry);
    await rate(env.DB,"reports:month:"+month,150,expiry);
    const id=crypto.randomUUID(),media:{id:string;original_key:string;clean_key:string;sha:string;width:number;height:number}[]=[];
    const uploaded:string[]=[];let databaseAttempted=false;
    try{
      for(let i=0;i<files.length;i++){
        const clean=await cleanPhoto(files[i],env.IMAGES),mediaId=crypto.randomUUID(),prefix="reports/"+id+"/"+mediaId;
        const originalKey=prefix+"/original",cleanKey=prefix+"/public.jpg";
        await env.REPORT_MEDIA.put(originalKey,clean.original,{httpMetadata:{contentType:clean.type}});uploaded.push(originalKey);
        await env.REPORT_MEDIA.put(cleanKey,clean.clean,{httpMetadata:{contentType:"image/jpeg"}});uploaded.push(cleanKey);
        media.push({id:mediaId,original_key:originalKey,clean_key:cleanKey,sha:hashes[i],width:clean.width,height:clean.height});
      }
      databaseAttempted=true;
      await env.DB.batch([
        env.DB.prepare("INSERT INTO reports(id,request_id,receipt_hash,payload_hash,province_code,lat,lon,observed_at,description,created_at,observation_id,reported_type) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,req,receiptHash,hash,province,lat,lon,observed,description,now.toISOString(),observation,reportedType),
        ...(pc?[env.DB.prepare("INSERT INTO report_pcccr(report_id,source_id) VALUES(?,?)").bind(id,pc)]:[]),
        ...media.map(m=>env.DB.prepare("INSERT INTO report_media VALUES(?,?,?,?,?,?,?)").bind(m.id,id,m.original_key,m.clean_key,m.sha,m.width,m.height))
      ]);
    }catch(error){if(!databaseAttempted&&uploaded.length)await env.REPORT_MEDIA.delete(uploaded).catch(()=>{});throw error;}
    return response({id,state:"pending"},201);
  }catch(error){return error instanceof CaseError?response({error:error.code},error.status):response({error:"reports_unavailable"},503);}
}
export async function publicMedia(id:string,env:ReportEnv) {
  if(!/^[a-f0-9-]{36}$/.test(id)||!env.REPORT_MEDIA)return response({error:"not_found"},404);
  const row=await env.DB.prepare("SELECT m.clean_key FROM report_media m JOIN reports r ON r.id=m.report_id JOIN incidents i ON i.id=r.incident_id WHERE m.id=? AND r.state='approved' AND i.is_public=1").bind(id).first<{clean_key:string}>();
  if(!row)return response({error:"not_found"},404);const object=await env.REPORT_MEDIA.get(row.clean_key);
  if(!object)return response({error:"not_found"},404);
  return new Response(object.body,{headers:{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'"}});
}
