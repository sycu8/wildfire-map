import {CATALOG} from "./catalog.ts";
import {forestSql} from "../filter/public.ts";
import {response} from "./model.ts";
import {vnDay} from "../../../shared/pcccr.ts";

// Aggregate independent sources before combining. Never multiply incidents by observations.
export async function yearly(db:D1Database,year:string,now=Date.now()){
  const today=vnDay(now), y=Number(year);
  if(!/^20\d\d$/.test(year)||y<2021||y>Number(today.slice(0,4)))return response({error:"invalid_year"},400);
  const start=new Date(Date.UTC(y,0,1,-7)).toISOString(),end=new Date(Math.min(now,Date.UTC(y+1,0,1,-7))).toISOString();
  const rows=await db.prepare(`${CATALOG}, counts AS (
    SELECT province,strftime('%m',acq_datetime_utc,'+7 hours') month,count(*) hotspots,0 verified,0 pending,0 sourced
    FROM detections WHERE acq_datetime_utc>=?1 AND acq_datetime_utc<?2
    AND (filter_reason IS NULL OR filter_reason='') AND ${forestSql("landcover_class")}
    AND province IS NOT NULL AND (near_built_up IS NULL OR near_built_up=0)
    GROUP BY 1,2
    UNION ALL
    SELECT province,substr(day,6,2),0,
      count(*) FILTER(WHERE layer='verified'),count(*) FILTER(WHERE layer='suspected'),count(*) FILTER(WHERE layer='source')
    FROM catalog WHERE day>=?3 AND day<=?4 AND layer IS NOT NULL
    GROUP BY 1,2
  ) SELECT province,month,sum(hotspots) hotspots,sum(verified) verified,sum(pending) pending,sum(sourced) sourced FROM counts GROUP BY 1,2 ORDER BY 1,2`)
    .bind(start,end,year+"-01-01",today.slice(0,4)===year?today:year+"-12-31").all();
  return response({year,until:today,items:rows.results});
}
const allowed=["map","local","cases","case","report","submitted","follow","layers","history","near_prompt","near_open","near_sent"];
// Only an allowlisted event and a daily counter persist. No visitor identifier.
const limits=new Map<string,number>();
export async function usage(request:Request,db:D1Database){
  const u=new URL(request.url),event=u.searchParams.get("event")??"";
  if(request.method!=="POST"||request.headers.get("origin")!==u.origin||request.headers.get("x-firetrace")!=="1")return response({error:"forbidden"},403);
  // A zero-byte POST can arrive at the Worker as a closed stream instead of null.
  if(!allowed.includes(event))return response({error:"invalid_event"},400);
  if(request.body){
    const reader=request.body.getReader();
    try{
      if(!(await reader.read()).done){
        void reader.cancel().catch(()=>{});
        return response({error:"invalid_event"},400);
      }
    }finally{reader.releaseLock();}
  }
  const empty=()=>new Response(null,{status:204});
  if(request.headers.get("dnt")==="1"||request.headers.get("sec-gpc")==="1")return empty();
  const now=Date.now(),bucket=Math.floor(now/60000);
  // Transient per-isolate throttle. Never write a network address to D1.
  const key=bucket+"/"+(request.headers.get("cf-connecting-ip")||"local");
  if(limits.size>=4096)for(const k of limits.keys())if(!k.startsWith(bucket+"/"))limits.delete(k);
  const count=limits.get(key)??0;
  if(count>=60||limits.size>=4096)return empty();
  limits.set(key,count+1);
  await db.prepare("INSERT INTO usage_daily(day,event,n) VALUES(?,?,1) ON CONFLICT(day,event) DO UPDATE SET n=n+1").bind(vnDay(now),event).run();
  return empty();
}
