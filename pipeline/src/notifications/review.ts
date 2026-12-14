import {buildPushPayload} from "@block65/webcrypto-web-push";
import {PROVINCE_CATALOG} from "../admin/provinces.ts";
import {body,CaseError,response} from "../incidents/model.ts";
import type {Actor} from "../ops/permissions.ts";
import {allowedEndpoint,type PushEnv} from "./push.ts";

// Admins get counts across provinces. Only a local reviewer gets an actionable report ID.
const eligible = `EXISTS(SELECT 1 FROM ops_memberships m WHERE m.email=d.email AND m.active=1 AND
  (m.role='admin' OR (m.province_code=r.province_code AND m.role IN ('officer','reviewer'))))`;
const canReview = `EXISTS(SELECT 1 FROM ops_memberships m WHERE m.email=d.email AND m.active=1
  AND m.province_code=r.province_code AND m.role='reviewer')`;
import {isHotspotReport} from "../reports/pcccr.ts";
const pending=isHotspotReport("r")+" AND r.state='pending'";

export async function reviewAlerts(request:Request,env:PushEnv,actor:Actor){
  const db=env.DB;
  const pushKey=env.WEB_PUSH_PRIVATE_KEY&&env.WEB_PUSH_PUBLIC_KEY||null;
  if(request.method==="GET"){
    const {results}=await db.prepare(`SELECT r.province_code,count(*) AS n,max(r.created_at) AS latest
      FROM reports r CROSS JOIN (SELECT ? AS email) d WHERE ${pending} AND ${eligible}
      GROUP BY r.province_code ORDER BY latest DESC`).bind(actor.email).all<{province_code:string;n:number;latest:string}>();
    const items=results.map(row=>({...row,name:PROVINCE_CATALOG.find(p=>p.code===row.province_code)?.name_vi??row.province_code,review:actor.memberships.some(m=>m.role==="reviewer" && m.province_code===row.province_code)}));
    return response({items,pushKey});
  }
  if(request.method!=="POST")throw new CaseError(405,"method_not_allowed");
  const input=await body(request);
  const {endpoint,keys}=input.device as {endpoint?:string;keys?:{auth:string;p256dh:string}}??{};
  if(typeof endpoint!=="string"||endpoint.length>2048||!allowedEndpoint(endpoint))throw new CaseError(400,"invalid_push");
  if(input.action==="status"){
    const active=await db.prepare("SELECT 1 FROM review_devices WHERE email=? AND endpoint=?").bind(actor.email,endpoint).first();
    return response({active:!!active});
  }
  if(input.action==="disable"){
    await db.prepare("DELETE FROM review_devices WHERE email=? AND endpoint=?").bind(actor.email,endpoint).run();
    return response({active:false});
  }
  if(!pushKey)throw new CaseError(503,"push_unavailable");
  if(input.action!=="enable"||input.consent!==true||!keys||!/^[\w-]{22}$/.test(keys.auth)||!/^B[\w-]{86}$/.test(keys.p256dh))throw new CaseError(400,"invalid_push");
  const now=new Date().toISOString();
  await db.batch([
    db.prepare("DELETE FROM review_devices WHERE endpoint=? AND email<>?").bind(endpoint,actor.email),
    db.prepare(`INSERT INTO review_devices(id,email,endpoint,p256dh,auth,opted_at) VALUES(?,?,?,?,?,?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth=excluded.auth`)
      .bind(crypto.randomUUID(),actor.email,endpoint,keys.p256dh,keys.auth,now)
  ]);
  return response({active:true});
}

type Job={device:string;report:string;endpoint:string;p256dh:string;auth:string;province_code:string};
export async function sendReviewAlerts(env:PushEnv,reportId?:string,send:typeof fetch=fetch){
  const {DB:db,WEB_PUSH_PUBLIC_KEY:publicKey,WEB_PUSH_PRIVATE_KEY:privateKey}=env;
  if(!publicKey||!privateKey)return;
  const now=new Date().toISOString(),retry=new Date(Date.now()+4*60000).toISOString();
  const {results}=await db.prepare(`SELECT d.id device,r.id report,d.endpoint,d.auth,d.p256dh,r.province_code
    FROM reports r JOIN review_devices d ON d.opted_at<=r.created_at
    LEFT JOIN review_deliveries a ON a.report_id=r.id AND a.device_id=d.id
    WHERE ${pending} AND ${eligible} AND r.created_at>=? AND (? IS NULL OR r.id=?)
    AND (a.device_id IS NULL OR (a.done=0 AND a.attempts<3 AND a.retry_at<=?))
    ORDER BY r.created_at LIMIT 20`)
    .bind(new Date(Date.now()-86400000).toISOString(),reportId??null,reportId??null,now).all<Job>();
  async function deliver(job:Job){
    // Recheck the account and queue at claim time. A concurrent cron or submission cannot send twice.
    const claim=await db.prepare(`INSERT INTO review_deliveries(device_id,report_id,attempts,retry_at)
      SELECT d.id,r.id,1,? FROM review_devices d JOIN reports r ON r.id=?
      WHERE d.id=? AND d.endpoint=? AND ${pending} AND ${eligible}
      ON CONFLICT(device_id,report_id) DO UPDATE SET attempts=attempts+1,retry_at=excluded.retry_at
      WHERE done=0 AND attempts<3 AND retry_at<=? RETURNING attempts`).bind(retry,job.report,job.device,job.endpoint,now).first();
    if(!claim||!allowedEndpoint(job.endpoint))return;
    const reviewer=await db.prepare(`SELECT 1 FROM review_devices d JOIN reports r ON r.id=?
      WHERE d.id=? AND ${pending} AND ${canReview}`).bind(job.report,job.device).first();
    try{
      const data=JSON.stringify({kind:"review",province:job.province_code,report:reviewer?job.report:undefined});
      const payload=await buildPushPayload({data,options:{ttl:900}},
        {endpoint:job.endpoint,expirationTime:null,keys:{p256dh:job.p256dh,auth:job.auth}},
        {subject:"https://chayrung.vn/",publicKey,privateKey});
      const result=await send(job.endpoint,{...payload,redirect:"error",signal:AbortSignal.timeout(8000)});
      if(result.status===410||result.status===404){
        await db.prepare("DELETE FROM review_devices WHERE id=? AND endpoint=?").bind(job.device,job.endpoint).run();
      }else if(result.ok||result.status===400){
        await db.prepare("UPDATE review_deliveries SET done=1 WHERE device_id=? AND report_id=?").bind(job.device,job.report).run();
      }
    }catch{console.warn("review_push_failed");}
  }
  for(let i=0;i<results.length;i+=4)await Promise.all(results.slice(i,i+4).map(deliver));
}
