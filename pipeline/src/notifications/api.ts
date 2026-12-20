import {body,CaseError,response,text} from "../incidents/model.ts";
import {digest} from "../incidents/actions.ts";
import {sameOriginWrite} from "../ops/auth.ts";
import {mapEvents,optIn,type PushEnv} from "./push.ts";
import areas from "./areas.json" with {type:"json"};
import {rate} from "../reports/api.ts";
import {PROVINCE_CATALOG} from "../admin/provinces.ts";
const COOKIE="__Host-FireTraceFollow";
export async function subscriptionApi(request:Request,env:PushEnv) {
 try{
  const cookie=request.headers.get("Cookie")??"";
  const raw=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);
  const valid=raw&&/^[a-f0-9]{64}$/.test(raw)?raw:null;
  let hash=valid?await digest(valid):null;
  const now=new Date().toISOString(),expiry=new Date(Date.now()+90*86400000).toISOString();
  if(hash&&!await env.DB.prepare("SELECT token_hash FROM subscriber_sessions WHERE token_hash=? AND expires_at>?").bind(hash,now).first())hash=null;
  if(request.method==="GET"){
   const scope=new URL(request.url).searchParams.get("province");
   if(scope)return response({communes:/^\d{2}$/.test(scope)?(areas as Record<string,string[]>)[scope]??[]:[]});
   if(!hash)return response({subscriptions:[],items:[]});
   await mapEvents(env.DB);
   const pushKey=env.WEB_PUSH_PRIVATE_KEY?env.WEB_PUSH_PUBLIC_KEY:null;
   const push=!!await env.DB.prepare("SELECT 1 FROM push_devices WHERE token_hash=?").bind(hash).first();
   const subscriptions=await env.DB.prepare("SELECT id,province_code,commune,include_suspected,active FROM subscriptions WHERE token_hash=? AND active=1").bind(hash).all();
   const feed=await env.DB.prepare(`SELECT e.id,e.incident_id,e.kind,e.evidence_state,e.fire_kind,e.created_at,i.title,s.id AS subscription_id
     FROM subscriptions s JOIN notification_outbox e ON e.province_code=s.province_code JOIN incidents i ON i.id=e.incident_id
     WHERE s.token_hash=? AND s.active=1 AND i.is_public=1 AND (s.commune IS NULL OR s.commune=e.commune) AND e.created_at>=s.created_at AND e.available_at<=?
     AND (e.kind='revoked' OR (e.kind='verified' AND e.fire_kind='forest' AND i.fire_kind='forest' AND i.evidence_state='confirmed')
       OR (s.include_suspected=1 AND e.evidence_state='suspected' AND i.evidence_state='suspected' AND i.suggested_type IN ('forest','unknown')))
     AND NOT EXISTS(SELECT 1 FROM notification_outbox newer WHERE newer.incident_id=e.incident_id AND newer.revision>e.revision)
     ORDER BY e.created_at DESC LIMIT 50`).bind(hash,now).all<{id:string;subscription_id:string;[key:string]:unknown}>();
   if(feed.results.length)await env.DB.batch(feed.results.map(e=>env.DB.prepare("INSERT OR IGNORE INTO notification_deliveries(subscription_id,event_id,delivered_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM subscriptions WHERE id=? AND active=1 AND token_hash=?)").bind(e.subscription_id,e.id,now,e.subscription_id,hash)));
   return response({pushKey,push,subscriptions:subscriptions.results,items:feed.results.map(({subscription_id:_,...e})=>e)});
  }
  if(request.method!=="POST")throw new CaseError(405,"method_not_allowed");
  sameOriginWrite(request);
  const input=await body(request);
  if("push" in input)return optIn(env,hash,input,now).catch(error=>error instanceof CaseError?response({error:error.code},error.status):response({error:"push_unavailable"},503));
  const province=text(input.province_code,2);
  const commune=input.commune?text(input.commune,150):null;
  if(commune&&!(areas as Record<string,string[]>)[province]?.includes(commune))throw new CaseError(400,"invalid_commune");
  if(!PROVINCE_CATALOG.some(p=>p.code===province)||typeof input.active!=="boolean"||typeof input.include_suspected!=="boolean")throw new CaseError(400,"invalid_subscription");
  if(input.active&&input.consent!==true)throw new CaseError(400,"consent_required");
  let setCookie:string|null=null;
  if(!hash){
    if(!input.active)return response({ok:true});
    if(!env.TURNSTILE_SECRET)throw new CaseError(503,"subscriptions_unavailable");
    const day=now.slice(0,10),ip=await digest([request.headers.get("CF-Connecting-IP")??"unknown",day,env.TURNSTILE_SECRET]);
    await rate(env.DB,"followers:"+day+":"+ip,10,expiry);
    const token=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,"0")).join("");
    hash=await digest(token);
    await env.DB.prepare("INSERT INTO subscriber_sessions VALUES(?,?,?)").bind(hash,now,expiry).run();
    setCookie=COOKIE+"="+token+"; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=7776000";
  }
  // Fixed catalog bounds each device to at most 34 province subscriptions.
  const upsert=env.DB.prepare("INSERT INTO subscriptions(id,token_hash,province_code,include_suspected,active,created_at,commune) VALUES(?,?,?,?,?,?,?) ON CONFLICT(token_hash,province_code) DO UPDATE SET include_suspected=excluded.include_suspected,active=excluded.active,commune=excluded.commune,created_at=CASE WHEN subscriptions.commune IS NOT excluded.commune OR subscriptions.active=0 OR subscriptions.include_suspected<>excluded.include_suspected THEN excluded.created_at ELSE subscriptions.created_at END")
    .bind(crypto.randomUUID(),hash,province,input.include_suspected?1:0,input.active?1:0,now,commune);
  // Read the unique device/province key in the same transaction as the
  // write so concurrent edits to an active subscription don't count twice.
  let activated=false;
  if(input.active && !setCookie){
    const previous=env.DB.prepare("SELECT active FROM subscriptions WHERE token_hash=? AND province_code=?").bind(hash,province);
    const [before]=await env.DB.batch<{active:number}>([previous,upsert]);
    activated=before.results[0]?.active!==1;
  }else{
    await upsert.run();
    activated=input.active;
  }
  if(!input.active)await env.DB.prepare("DELETE FROM push_devices WHERE token_hash=? AND NOT EXISTS(SELECT 1 FROM subscriptions WHERE token_hash=? AND active=1)").bind(hash,hash).run();
  const result=response({ok:true,activated});if(setCookie)result.headers.set("Set-Cookie",setCookie);return result;
 }catch(error){return error instanceof CaseError?response({error:error.code},error.status):response({error:"subscriptions_unavailable"},503);}
}
