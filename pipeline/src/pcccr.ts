import {archive} from "./pcccr-archive.ts";
import {applyWgs,exportWgs} from "./pcccr-excel.ts";
import { PbfReader } from "pbf";
import { VectorTile } from "@mapbox/vector-tile";
import { vnDay,vt,type Level,type PassDay,type CrossPoint,type Warnings,type WarningArea } from "../../shared/pcccr.ts";

const api="https://v2.pcccr.vn/api/";
const z=6;
const tx=(lon:number)=>Math.floor((lon+180)/360*2**z);
const ty=(lat:number)=>Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z);
const rounded=(x:number)=>Math.round(x*1e5)/1e5;
async function read(path:string,body?:unknown){
  const r=await fetch(api+path,{redirect:"manual",signal:AbortSignal.timeout(15000),...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error("PCCCR "+r.status);
  return r;
}
async function tiles(keys:Set<string>,path:string,layer:string,hash="",zoom=z){
  const list=[...keys];
  if(list.length>32)throw Error("PCCCR extent");
  const result:ReturnType<import("@mapbox/vector-tile").VectorTileFeature["toGeoJSON"]>[]=[];
  for(let i=0;i<list.length;i+=3){
    await Promise.all(list.slice(i,i+3).map(async key=>{
      const [x,y]=key.split("/").map(Number);
      const data=await (await read(path+"/map/"+zoom+"/"+key+".pbf"+hash)).arrayBuffer();
      if(!data.byteLength)return;
      const l=new VectorTile(new PbfReader(new Uint8Array(data))).layers[layer];
      if(l)for(let j=0;j<l.length;j++)result.push(l.feature(j).toGeoJSON(x,y,zoom));
    }));
  }
  return result;
}
function extent(keys:Set<string>,[w,s,e,n]:number[]){
  if(!(w>=100&&w<=e&&e<=112&&s>=7&&s<=n&&n<=25))throw Error("Invalid bounds");
  for(let x=tx(w);x<=tx(e);x++)for(let y=ty(n);y<=ty(s);y++)keys.add(x+"/"+y);
}
export async function warnings(now:Date,body?:string):Promise<Warnings>{
  type Group={cap_chay:Level;total:number;data:{province:string;key_regions:{id:number;ten_vung:string;cap_chay:Level}[]}[]};
  const tree=JSON.parse(body??await (await read("khuvuc-trongdiem/tree")).text()) as {status:string;data:Group[]};
  if(tree.status!=="OK"||!Array.isArray(tree.data))throw Error("Invalid warning list");
  const areas=new Map<number,WarningArea["properties"]>();
  const counts={III:0,IV:0,V:0};
  for(const g of tree.data){
    if(!["III","IV","V"].includes(g.cap_chay))continue;
    for(const p of g.data)for(const a of p.key_regions){
      if(a.cap_chay!==g.cap_chay||!Number.isInteger(a.id)||areas.has(a.id))throw Error("Invalid warning");
      counts[a.cap_chay]++;
      areas.set(a.id,{id:a.id,name:a.ten_vung,province:p.province,level:a.cap_chay});
    }
    if(counts[g.cap_chay]!==g.total)throw Error("Warning count");
  }
  if(!tree.data.length)throw Error("Empty bulletin");
  const keys=new Set<string>();
  extent(keys,[102,8,110,23.5]);
  const features:WarningArea[]=[], seen=new Set<number>();
  for(const f of await tiles(keys,"khuvuc-trongdiem","keyRegions")){
    const a=areas.get(Number(f.properties?.id));
    if(!a||f.properties?.capchay!==a.level)continue;
    const geo=f.geometry;
    for(const polygon of geo.type==="Polygon"?[geo.coordinates]:geo.type==="MultiPolygon"?geo.coordinates:[]){
      features.push({type:"Feature",properties:a,geometry:{type:"Polygon",coordinates:polygon.map(ring=>ring.map(([x,y])=>[rounded(x),rounded(y)]))}});
      seen.add(a.id);
    }
  }
  if(seen.size!==areas.size)throw Error("Warning coverage "+seen.size+"/"+areas.size);
  return {day:vnDay(+now),fetched:now.toISOString(),counts,regions:{type:"FeatureCollection",features}};
}

type Group={bounds:number[];province_id:string;count:number};
type Session={time_received:string;satellite_name:string;fire_count:number;group_fire_points:Group[]};
type Query={status:string;data:Session[];metadata:string;recordsTotal:number};
export type Detection={id:string;province?:string;lat:number;lon:number;satellite:string;time:string};
export function linkPoints(points:CrossPoint[],rows:Detection[]){
  const byPass=new Map<string,Detection[]>();
  for(const r of rows){
    const key=vt(r.satellite)+Date.parse(r.time);
    if(!byPass.has(key))byPass.set(key,[]);
    byPass.get(key)!.push(r);
  }
  const selected=new Map<CrossPoint,{province:string;time:string;satellite:string}>();
  const proposed=new Map<string,CrossPoint[]>();
  for(const p of points){
    delete p.match;
    const options=(p.alternatives??[p]).flatMap(a=>(byPass.get(a.satellite+Date.parse(a.time))??[]).filter(r=>Math.hypot(r.lat-p.lat,r.lon-p.lon)<=(p.wgs84?0.00002:0.00065)).map(r=>({id:r.id,pass:a,province:r.province})));
    const candidates=options.length>1?options.filter(r=>r.province===r.pass.province):options;
    if(candidates.length!==1)continue;
    const {id,pass}=candidates[0];
    if(!proposed.has(id))proposed.set(id,[]);
    proposed.get(id)!.push(p);
    if(p.alternatives)selected.set(p,pass);
  }
  for(const [id,ps] of proposed)if(ps.length===1){
    const p=ps[0];
    Object.assign(p,selected.get(p),{match:id});
    delete p.alternatives;
  }
}
async function query(day:string,is_in_forest:boolean,start=Date.parse(day+"T00:00:00+07:00"),span=86400000){
    const result=await (await read("session/query",{draw:0,start:0,length:-1,filter:0,filter_text:"",search:{value:"",regex:true},from_date:new Date(start).toISOString(),to_date:new Date(start+span-1).toISOString(),is_in_forest})).json() as Query;
    if(result.status!=="OK"||result.recordsTotal!==result.data.length||result.data.some(s=>!Number.isInteger(s.fire_count)||s.fire_count<0||vnDay(Date.parse(s.time_received))!==day))throw Error("Invalid sessions");
    return result;
  };
  // Unchecked 'in forest' returns the complementary group on this API.
export async function passes(day:string,now:Date):Promise<PassDay>{
  const forest=await query(day,true),other=await query(day,false);
  const count=(a:Query)=>a.data.reduce((n,s)=>n+s.fire_count,0);
  return extractPasses(day,now,forest,count(other));
}
async function extractPasses(day:string,now:Date,forest:Query,outside:number):Promise<PassDay>{
  const n=forest.data.reduce((n,s)=>n+s.fire_count,0);
  const keys=new Set<string>();
  const groups=forest.data.flatMap(s=>s.group_fire_points.map(g=>({s,g})));
  for(const {g} of groups)if(g.count)extent(keys,g.bounds);
  if(n&&!/^[a-f0-9]{64}$/.test(forest.metadata))throw Error("Invalid session");
  const seen=new Set<number>(),points:CrossPoint[]=[];
  const fine=new Set<string>();
  for(const k of keys){
    const [x,y]=k.split("/").map(Number);
    for(const dx of [0,1])for(const dy of [0,1])fine.add((2*x+dx)+"/"+(2*y+dy));
  }
  for(const f of await tiles(fine,"session","fires","?hash="+forest.metadata,7)){
    if(f.geometry.type!=="Point")continue;
    const [lon,lat]=f.geometry.coordinates;
    const key=Number(f.properties?.id);
    if(!Number.isSafeInteger(key)||seen.has(key))continue;
    seen.add(key);
    const hits=groups.filter(({g:{bounds:[w,s,e,n]}})=>lon>=w-.0005&&lon<=e+.0005&&lat>=s-.0005&&lat<=n+.0005);
    if(!hits.length)continue;
    const {s,g}=hits[0];
    points.push({key,lat:rounded(lat),lon:rounded(lon),province:g.province_id,time:s.time_received,satellite:vt(s.satellite_name),
      ...(hits.length>1?{alternatives:hits.map(h=>({time:h.s.time_received,satellite:vt(h.s.satellite_name),province:h.g.province_id}))}:{})});
  }
  if(seen.size!==n||points.length!==n)throw Error("Fire coverage "+seen.size+"/"+n);
  return {day,fetched:now.toISOString(),total:n+outside,forest:n,points};
}

import {pack} from "../../shared/pcccr.ts";
// Resolve overlaps only if the very same public feature ID reappears in a single image pass.
export async function separatePasses(d:PassDay){
  const pending=d.points.filter(p=>p.alternatives);
  const times=new Set(pending.flatMap(p=>p.alternatives!.map(a=>a.time)));
  for(const time of [...times].slice(0,8)){
    const group=pending.filter(p=>p.alternatives?.some(a=>a.time===time));
    if(!group.length)continue;
    try{
      const result=await query(d.day,true,Date.parse(time),60000);
      if(result.data.length!==1||result.data[0].time_received!==time||!/^[a-f0-9]{64}$/.test(result.metadata))continue;
      const keys=new Set(group.map(p=>Math.floor((p.lon+180)/360*128)+"/"+Math.floor((1-Math.asinh(Math.tan(p.lat*Math.PI/180))/Math.PI)*64)));
      if(keys.size>5)continue;
      const ids=new Set((await tiles(keys,"session","fires","?hash="+result.metadata,7)).map(f=>Number(f.properties?.id)));
      for(const p of group){
        if(!ids.has(p.key))continue;
        const options=p.alternatives!.filter(a=>a.time===time&&a.satellite===vt(result.data[0].satellite_name));
        if(options.length===1){
          Object.assign(p,options[0]);delete p.alternatives;
        }
      }
    }catch{ /* Preserve unresolved rows for the audit only. */ }
  }
}
export function publishable(d:PassDay){
  return {...d,points:d.points.filter(p=>!p.alternatives)};
}
// The public catalogue is small. Compare counts by pass before requesting any geometry or workbook.
function byMinute(time:string){return Math.floor(Date.parse(time)/60000)}
export function changedRange(sessions:Session[],existing:CrossPoint[]){
  const old=new Map<string,number>();
  const code=(time:string,satellite:string)=>byMinute(time)+":"+vt(satellite);
  for(const p of existing){
    const k=code(p.time,p.satellite);
    old.set(k,(old.get(k)??0)+1);
  }
  const changed=sessions.filter(s=>s.fire_count>(old.get(code(s.time_received,s.satellite_name))??0));
  if(!changed.length)return null;
  const times=changed.map(s=>byMinute(s.time_received)*60000);
  return {start:Math.min(...times),end:Math.max(...times)+60000};
}
export function combine(old:CrossPoint[],fresh:CrossPoint[]){
  const merged=new Map(old.map(p=>[p.key,{...p}]));
  for(const p of fresh){
    const prev=merged.get(p.key);
    if(prev&&prev.wgs84&&!p.wgs84)continue;
    if(prev&&(Date.parse(prev.time)!==Date.parse(p.time)||prev.satellite!==p.satellite))throw Error("Conflicting PCCCR key");
    merged.set(p.key,{...p});
  }
  return [...merged.values()].sort((a,b)=>a.key-b.key);
}
const same=(p:CrossPoint,q?:CrossPoint)=>!!q&&p.key===q.key&&p.time===q.time&&p.lat===q.lat&&p.lon===q.lon&&p.match===q.match&&p.province===q.province&&p.satellite===q.satellite&&!!p.wgs84===!!q.wgs84;
export async function recent(env:{DB:D1Database;ASSETS:R2Bucket},day:string,now:Date){
  const key="pcccr/passes-"+day+".json";
  const object=await env.ASSETS.get(key);
  const saved=await object?.json<PassDay>();
  if(saved&&saved.day!==day)throw Error("PCCCR day mismatch");
  const old=saved?.points??[];
  const forest=await query(day,true),other=await query(day,false);
  const count=(a:Query)=>a.data.reduce((n,s)=>n+s.fire_count,0);
  const target=count(forest),total=target+count(other);
  if(saved&&(target<saved.forest||total<saved.total))throw Error("Incomplete PCCCR catalogue");
  const range=changedRange(forest.data,old);
  let fresh:CrossPoint[]=[];
  if(range){
    const {start,end}=range;
    const subset=await query(day,true,start,end-start);
    if(!subset.data.length||subset.data.some(s=>Date.parse(s.time_received)<start||Date.parse(s.time_received)>=end))throw Error("Bad PCCCR window");
    const window=await extractPasses(day,now,subset,0);
    // The public map is still usable if the Excel service is offline.
    try{
      const x=await exportWgs(start,end);
      if(x.length===window.forest)applyWgs(window.points,x);
    }catch{console.warn("PCCCR Excel unavailable; using mapped positions")}
    await separatePasses(window);
    fresh=window.points;
  }
  const points=combine(old,fresh);
  if(points.length>target)throw Error("PCCCR source mismatch");
  const pending=points.filter(p=>!p.match);
  if(pending.length){
    const seconds=pending.flatMap(p=>(p.alternatives??[p]).map(a=>Date.parse(a.time)));
    const utc=(x:number)=>new Date(x).toISOString().replace(".000Z","Z");
    const rows=await env.DB.prepare("SELECT id,province,lat,lon,satellite,acq_datetime_utc AS time FROM detections WHERE acq_datetime_utc>=? AND acq_datetime_utc<?")
      .bind(utc(Math.min(...seconds)),utc(Math.max(...seconds)+60000)).all<Detection>();
    const used=new Set(points.map(p=>p.match).filter(Boolean));
    linkPoints(pending,rows.results.filter(r=>!used.has(r.id)));
  }
  const next=publishable({day,fetched:now.toISOString(),total,forest:target,points});
  const previous=new Map(old.map(p=>[p.key,p]));
  const delta=next.points.filter(p=>!same(p,previous.get(p.key)));
  if(saved&&!delta.length&&total===saved.total&&target===saved.forest)return;
  if(next.points.length<old.length||old.some(p=>!next.points.some(q=>q.key===p.key)))throw Error("PCCCR snapshot would lose points");
  await archive(env.DB,next,delta);
  const ok=await env.ASSETS.put(key,JSON.stringify(next),{httpMetadata:{contentType:"application/json"},
    onlyIf:object?{etagMatches:object.etag}:{etagDoesNotMatch:"*"}});
  if(!ok)throw Error("Concurrent PCCCR update");
}
export function due(cron:string,now:Date){return cron==="*/5 * * * *"&&now.getUTCMinutes()%30===5}
export async function syncPcccr(env:{DB:D1Database;ASSETS:R2Bucket},now:Date){
  const day=vnDay(+now);
  const jobs:Promise<unknown>[]=[recent(env,day,now),(async()=>{
    const key="pcccr/warnings-"+day+".json";
    const [prev,body]=await Promise.all([env.ASSETS.head(key),(await read("khuvuc-trongdiem/tree")).text()]);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(body))),x=>x.toString(16).padStart(2,"0")).join("");
    if(prev?.customMetadata?.signature===hash)return;
    const a=await warnings(now,body);
    if(vnDay(Date.now())!==day)throw Error("PCCCR date changed");
    await env.ASSETS.put(key,JSON.stringify(pack(a)),{customMetadata:{signature:hash},httpMetadata:{contentType:"application/json"}});
  })()];
  // Brief rollover grace for late satellite arrivals. No scheduling of the historical crawler.
  if(now.getUTCHours()===18&&now.getUTCMinutes()===5)jobs.push(recent(env,vnDay(+now-86400000),now));
  const settled=await Promise.allSettled(jobs);
  const report=settled.map((r,i)=>[["passes","warnings","rollover"][i],r.status==="fulfilled"?"ok":String(r.reason).slice(0,110)]);
  await env.DB.prepare("INSERT INTO pcccr_sync_state(job,checked_at,result) VALUES ('latest',?,?) ON CONFLICT(job) DO UPDATE SET checked_at=excluded.checked_at,result=excluded.result").bind(now.toISOString(),JSON.stringify(report)).run();
  for(const r of settled)if(r.status==="rejected")console.warn("PCCCR refresh",String(r.reason).slice(0,120));
}
export async function pcccrApi(request:Request,bucket:R2Bucket){
  const path=new URL(request.url).pathname;
  const match=/^\/api\/pcccr\/(warnings|passes)\/(\d{4}-\d\d-\d\d)$/.exec(path);
  if(!match||request.method!=="GET"||!Number.isFinite(Date.parse(match[2]))||match[2]<"2021-01-01"||match[2]>vnDay(Date.now()))return new Response(null,{status:404});
  const tag=request.headers.get("If-None-Match")?.replace(/^W\//,"");
  const condition=tag&&/^"[^"]+"$/.test(tag)?{onlyIf:{etagDoesNotMatch:tag.slice(1,-1)}}:undefined;
  const obj=await bucket.get("pcccr/"+match[1]+"-"+match[2]+".json",condition);
  if(!obj)return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  const headers={"Content-Type":"application/json","Cache-Control":"public, max-age=300","X-Content-Type-Options":"nosniff","ETag":obj.httpEtag};
  if(!("body" in obj))return new Response(null,{status:304,headers});
  return new Response(obj.body,{headers});
}
