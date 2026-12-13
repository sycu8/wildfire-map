import {buildPushPayload} from "@block65/webcrypto-web-push";
import {CaseError,response} from "../incidents/model.ts";
import {communeAt} from "../admin/commune-polygons.ts";
import type {ReportEnv} from "../reports/api.ts";

export interface PushEnv extends ReportEnv {WEB_PUSH_PUBLIC_KEY?:string;WEB_PUSH_PRIVATE_KEY?:string}

export async function mapEvents(db:D1Database){
 const {results}=await db.prepare("SELECT e.id,i.lat,i.lon FROM notification_outbox e JOIN incidents i ON i.id=e.incident_id WHERE e.commune IS NULL ORDER BY e.created_at DESC LIMIT 40").all<{id:string;lat:number;lon:number}>();
 if(results.length)await db.batch(results.map(row=>db.prepare("UPDATE notification_outbox SET commune=? WHERE id=? AND commune IS NULL").bind(communeAt(row.lat,row.lon)?.vi??"",row.id)));
}

export function allowedEndpoint(endpoint:string){
 try{
  const u=new URL(endpoint);
  return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&u.pathname.length>1&&
    (["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"].includes(u.hostname)||u.hostname.endsWith(".notify.windows.com"));
 }catch{return false;}
}

export async function optIn(env:PushEnv,hash:string|null,input:Record<string,unknown>,now:string){
 if(!hash)throw new CaseError(400,"subscription_required");
 if(input.push===false){
  await env.DB.prepare("DELETE FROM push_devices WHERE token_hash=?").bind(hash).run();
  return response({ok:true});
 }
 if(!env.WEB_PUSH_PRIVATE_KEY||!env.WEB_PUSH_PUBLIC_KEY)throw new CaseError(503,"push_unavailable");
 const {endpoint,keys}=input.device as {endpoint?:string;keys?:{auth:string;p256dh:string}}??{};
 if(input.push!==true||input.consent!==true||typeof endpoint!=="string"||endpoint.length>2048||!allowedEndpoint(endpoint)
 ||!keys||!/^[\w-]{22}$/.test(keys.auth)||!/^B[\w-]{86}$/.test(keys.p256dh))throw new CaseError(400,"invalid_push");
 if(!await env.DB.prepare("SELECT 1 FROM subscriptions WHERE token_hash=? AND active=1").bind(hash).first())throw new CaseError(400,"subscription_required");
 await env.DB.prepare("INSERT INTO push_devices VALUES(?,?,?,?,?) ON CONFLICT(token_hash) DO UPDATE SET endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,opted_at=excluded.opted_at").bind(hash,endpoint,keys.p256dh,keys.auth,now).run();
 return response({ok:true});
}

type Pending={sid:string;eid:string;incident:string;kind:string;hash:string;endpoint:string;p256dh:string;auth:string};
export async function sendPending(env:PushEnv,send:typeof fetch=fetch){
 const {DB:db,WEB_PUSH_PUBLIC_KEY:publicKey,WEB_PUSH_PRIVATE_KEY:privateKey}=env;
 if(!publicKey||!privateKey)return;
 await mapEvents(db);
 const now=new Date().toISOString(),retry=new Date(Date.now()+12*60000).toISOString();
 const rows=await db.prepare(`SELECT s.id sid,e.id eid,e.incident_id incident,e.kind,d.token_hash hash,d.endpoint,d.p256dh,d.auth
 FROM push_devices d JOIN subscriber_sessions t ON t.token_hash=d.token_hash
 JOIN subscriptions s ON s.token_hash=d.token_hash JOIN notification_outbox e ON e.province_code=s.province_code
 JOIN incidents i ON i.id=e.incident_id LEFT JOIN push_attempts a ON a.subscription_id=s.id AND a.event_id=e.id
 WHERE t.expires_at>?1 AND s.active=1 AND i.is_public=1 AND e.available_at<=?1 AND e.created_at>=d.opted_at AND e.created_at>=s.created_at
 AND e.created_at>=?2 AND (s.commune IS NULL OR s.commune=e.commune)
 AND (e.kind='revoked' OR (e.kind='verified' AND e.fire_kind='forest' AND i.fire_kind='forest' AND i.evidence_state='confirmed')
       OR (s.include_suspected=1 AND e.evidence_state='suspected' AND i.evidence_state='suspected' AND i.suggested_type IN ('forest','unknown')))
 AND NOT EXISTS(SELECT 1 FROM notification_outbox n WHERE n.incident_id=e.incident_id AND n.revision>e.revision)
 AND (a.event_id IS NULL OR (a.done=0 AND a.attempts<3 AND a.retry_at<=?1))
 ORDER BY e.kind='revoked' DESC,e.created_at LIMIT 20`).bind(now,new Date(Date.now()-86400000).toISOString()).all<Pending>();
 for(const row of rows.results){
  const claimed=await db.prepare(`INSERT INTO push_attempts(subscription_id,event_id,attempts,retry_at)
   SELECT ?,?,1,? WHERE EXISTS(SELECT 1 FROM subscriptions s JOIN push_devices d ON d.token_hash=s.token_hash JOIN incidents i ON i.id=? WHERE s.id=? AND s.active=1 AND d.endpoint=? AND i.is_public=1)
   ON CONFLICT(subscription_id,event_id) DO UPDATE SET attempts=attempts+1,retry_at=excluded.retry_at
   WHERE done=0 AND attempts<3 AND retry_at<=? RETURNING attempts`).bind(row.sid,row.eid,retry,row.incident,row.sid,row.endpoint,now).first();
  if(!claimed||!allowedEndpoint(row.endpoint))continue;
  try{
   const data=JSON.stringify({incident:row.incident,kind:row.kind});
   const payload=await buildPushPayload({data,options:{ttl:3600}},{endpoint:row.endpoint,expirationTime:null,keys:{auth:row.auth,p256dh:row.p256dh}},{subject:"https://chayrung.vn/",publicKey,privateKey});
   const result=await send(row.endpoint,{...payload,redirect:"error",signal:AbortSignal.timeout(8000)});
   if(result.status===410||result.status===404)await db.prepare("DELETE FROM push_devices WHERE token_hash=? AND endpoint=?").bind(row.hash,row.endpoint).run();
   if(result.ok||[400,404,410].includes(result.status))await db.prepare("UPDATE push_attempts SET done=1 WHERE subscription_id=? AND event_id=?").bind(row.sid,row.eid).run();
  }catch{console.warn("push_delivery_failed");}
 }
}
