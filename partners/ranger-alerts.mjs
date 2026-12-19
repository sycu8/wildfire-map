const post=async (url,data,headers={})=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json",...headers},
 body:JSON.stringify(data),redirect:"error",signal:AbortSignal.timeout(8000)});
export async function mail(env,to,subject,text,key){
 if(env.RANGER_MAIL){
  await env.RANGER_MAIL.send({from:"kiemlam@alerts.chayrung.vn",to,subject,text});
  return true;
 }
 return (await post("https://api.resend.com/emails",{from:env.RANGER_FROM,to:[to],subject,text},
 {Authorization:"Bearer "+env.RESEND_API_KEY,"Idempotency-Key":key})).ok;
}
const telegram=(env,method,data)=>post("https://api.telegram.org/bot"+env.RANGER_BOT_TOKEN+"/"+method,data);
export async function connect(env){
 const db=env.DB;
 if(!env.RANGER_BOT_TOKEN||!await db.prepare("SELECT 1 FROM ranger_links WHERE expires>? LIMIT 1").bind(Date.now()).first())return;
 const state=await db.prepare("SELECT v FROM ranger_state WHERE k='offset'").first();
 const res=await telegram(env,"getUpdates",{offset:Number(state?.v||0),limit:30,allowed_updates:["message"]});
 if(!res.ok)return;
 const updates=(await res.json()).result;
 for(const u of updates){
  const msg=u.message;
  const token=/^\/start ([a-f0-9-]{36})$/.exec(msg?.text||"")?.[1];
  if(!token||msg.chat?.type!=="private"||!Number.isSafeInteger(msg.chat.id)||msg.chat.id!==msg.from?.id)continue;
  await db.batch([
   db.prepare(`INSERT OR REPLACE INTO ranger_channels SELECT email,province,'telegram',?,? FROM ranger_links l
    WHERE token=? AND expires>? AND EXISTS(SELECT 1 FROM ops_memberships m WHERE m.email=l.email AND m.province_code=l.province AND m.active=1)`)
    .bind(String(msg.chat.id),new Date().toISOString(),token,Date.now()),
   db.prepare("DELETE FROM ranger_links WHERE token=?").bind(token)
  ]);
 }
 if(updates.length)await db.prepare("INSERT OR REPLACE INTO ranger_state VALUES('offset',?)").bind(String(updates.at(-1).update_id+1)).run();
}
const events=`WITH events AS (
 SELECT 'r-'||r.id event,r.province_code province,r.created_at stamp,'pending' kind FROM reports r
 WHERE r.state='pending' AND r.created_at>=?1 AND (r.observation_id IS NOT NULL OR EXISTS(SELECT 1 FROM report_pcccr pc WHERE pc.report_id=r.id))
 UNION ALL
 SELECT 'i-'||e.id,e.province_code,e.created_at,e.kind FROM notification_outbox e JOIN incidents i ON i.id=e.incident_id
 WHERE e.created_at>=?1 AND e.available_at<=?2 AND i.is_public=1 AND i.province_code=e.province_code
 AND (e.kind='revoked' OR (e.kind='verified' AND e.fire_kind='forest' AND i.fire_kind='forest' AND i.evidence_state='confirmed'))
 AND NOT EXISTS(SELECT 1 FROM notification_outbox n WHERE n.incident_id=e.incident_id AND n.revision>e.revision)
), eligible AS (
 SELECT e.*,c.email,c.channel,c.destination FROM events e JOIN ranger_channels c ON c.province=e.province AND c.since<=e.stamp
 WHERE EXISTS(SELECT 1 FROM ops_memberships m WHERE m.email=c.email AND m.active=1 AND m.province_code=e.province)
)`;
export async function dispatch(env,catalog){
 const db=env.DB,now=Date.now(),email=!!(env.RANGER_MAIL||env.RESEND_API_KEY&&env.RANGER_FROM),chat=!!env.RANGER_BOT_TOKEN;
 if(!email&&!chat)return;
 const args=[new Date(now-86400000).toISOString(),new Date(now).toISOString()];
 const jobs=await db.prepare(events+` SELECT e.* FROM eligible e LEFT JOIN ranger_delivery d USING(event,email,province,channel)
 WHERE (d.event IS NULL OR (d.done=0 AND d.attempts<3 AND d.retry<=?3)) AND e.channel IN (?4,?5)
 ORDER BY e.kind='revoked' DESC,e.stamp LIMIT 12`).bind(...args,now,email?"email":"",chat?"telegram":"").all();
 async function deliver(j){
  const key=[j.event,j.email,j.province,j.channel];
  const claim=await db.prepare(events+` INSERT INTO ranger_delivery(event,email,province,channel,retry)
   SELECT event,email,province,channel,?3 FROM eligible WHERE event=?4 AND email=?5 AND province=?6 AND channel=?7 AND destination=?8
   ON CONFLICT(event,email,province,channel) DO UPDATE SET attempts=attempts+1,retry=excluded.retry
   WHERE attempts<3 AND done=0 AND retry<=?9 RETURNING attempts`).bind(...args,now+240000,...key,j.destination,now).first();
  if(!claim)return;
  const title={pending:"Ghi nhận điểm nhiệt chờ duyệt",verified:"Cháy rừng đã xác nhận",revoked:"Đã thu hồi xác minh"}[j.kind];
  const subject="FireTrace · "+catalog.find(r=>r.code===j.province)?.name_vi+" · "+title;
  const text=subject+"\n"+new Date(j.stamp).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"})+"\nhttps://chayrung.vn/kiem-lam?"+(j.kind==="pending"?"alerts=1":"province="+j.province);
  try{
   const id=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(key))))).join("-");
   const ok=j.channel==="email"?await mail(env,j.email,subject,text,id):(await telegram(env,"sendMessage",{chat_id:j.destination,text,link_preview_options:{is_disabled:true}})).ok;
   if(ok)await db.prepare("UPDATE ranger_delivery SET done=1 WHERE event=? AND email=? AND province=? AND channel=?").bind(...key).run();
  }catch{console.warn("ranger_delivery_failed")}
 }
 for(let i=0;i<jobs.results.length;i+=4)await Promise.all(jobs.results.slice(i,i+4).map(deliver));
}

// A dedicated bot only needs a token. Never render or log it.
export async function botName(env){
 if(!env.RANGER_BOT_TOKEN)return "";
 try{
  const name=env.RANGER_BOT_NAME||(await (await telegram(env,"getMe",{})).json()).result?.username;
  return /^[a-zA-Z0-9_]{5,32}$/.test(name||"")?name:"";
 }catch{return ""}
}
