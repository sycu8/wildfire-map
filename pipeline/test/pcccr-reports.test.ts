import {readFileSync} from "node:fs";
import {fixturePath} from "./helpers.ts";
import {it,expect,vi} from "vitest";
import {testDb,seed,detection,reviewer} from "./incidents-helpers.ts";
import {reportApi,type ReportEnv} from "../src/reports/api.ts";
import {reportOps} from "../src/reports/moderation.ts";
import {reviewAlerts} from "../src/notifications/review.ts";
import {reportablePcccr} from "../src/reports/pcccr.ts";
import {vnDay} from "../../shared/pcccr.ts";
import {publicIncidents} from "../src/incidents/public-api.ts";

function setup(){
  const {sqlite,db}=testDb();
  const now=Date.now(),at=now-3600000;
  sqlite.prepare("INSERT INTO ops_memberships VALUES(?,?,'reviewer','unit',1)").run(reviewer.email,"52");
  const add=(key:number,ms:number)=>sqlite.prepare("INSERT INTO pcccr_observations(source_id,day,acquired_utc,satellite,province,lat,lon,wgs84) VALUES(?,?,?,'N20','52',14.12,108.35,1)").run(key,vnDay(ms),new Date(ms).toISOString().replace(/\.\d+Z/,"Z"));
  add(919,at);add(920,now-90000000);add(921,now+600000);
  const env={DB:db,REPORTS_ENABLED:"true",REPORT_MEDIA:{} as R2Bucket,IMAGES:{} as ReportEnv["IMAGES"],TURNSTILE_SECRET:"local"};
  const fields={description:"Điểm khói ở ven rừng",observed_at:new Date(at).toISOString(),reported_type:"crop",
    pcccr_id:"919",lat:"14.12",lon:"108.35",request_id:crypto.randomUUID(),receipt_token:"b".repeat(64),"cf-turnstile-response":"test"};
  const post=async(extra:Record<string,string>={})=>{
    const form=new FormData();
    for(const [k,v] of Object.entries({...fields,...extra}))form.set(k,v);
    return reportApi(new Request("https://test/api/reports",{method:"POST",headers:{Origin:"https://test"},body:form}),env);
  };
  const link=()=>{
    seed(sqlite);detection(sqlite,"late","case-a");
    sqlite.prepare("UPDATE detections SET acq_datetime_utc=?,landcover_class=10").run(new Date(at).toISOString());
    sqlite.exec("UPDATE pcccr_observations SET detection_id='late' WHERE source_id=919");
  };
  return {env,db,sqlite,post,link};
}

it("only current, eligible PCCCR sources can be used; mixed sources and edited coordinates fail before Turnstile",async()=>{
  const {post,db,sqlite,link}=setup();
  expect((await reportablePcccr(db,Date.now())).map(p=>p.key)).toEqual([919]);
  for(const patch of [{lat:"14.13"},{pcccr_id:"920"},{pcccr_id:"999"},{observation_id:"fake"},{case_id:"fake"}] as Record<string,string>[]){
    const r=await post(patch);
    expect(r.status).toBe(400);expect(await r.json()).toMatchObject({error:"invalid_observation"});
  }
  link();
  sqlite.exec("UPDATE incidents SET evidence_state='confirmed',fire_kind='forest'");
  expect(await reportablePcccr(db,Date.now())).toEqual([]);
  expect(sqlite.prepare("SELECT * FROM reports").all()).toHaveLength(0);
});

it.each([false,true])("PCCCR submission, retry, bell, moderation and no automatic confirmation (late match %s)",async late=>{
  const {post,db,env,sqlite,link}=setup();
  vi.stubGlobal("fetch",async()=>Response.json({success:true,hostname:"test",action:"firetrace_report"}));
  let id:string;
  try{
    const r=await post();
    expect(r.status).toBe(201);
    id=(await r.json() as {id:string}).id;
    expect(await (await post()).json()).toEqual({id,state:"pending"});
  }finally{vi.unstubAllGlobals()}
  expect(sqlite.prepare("SELECT source_id FROM report_pcccr").all()).toEqual([{source_id:919}]);
  expect(sqlite.prepare("SELECT id FROM detections").all()).toHaveLength(0);
  const bell=async()=> (await reviewAlerts(new Request("https://test/api/ops/review-alerts"),env,reviewer)).json();
  expect(await bell()).toMatchObject({items:[{province_code:"52",n:1}]});
  if(late)link();
  const api="https://test/api/ops/reports";
  const get=async(path:string)=>(await reportOps(new Request(api+path),env,reviewer))!.json();
  expect(await get("?province=52&hotspots=1")).toMatchObject({items:[{id}]});
  expect(await get("/"+id)).toMatchObject({pcccr_id:919,pcccr_satellite:"N20",observation_incident:late?"case-a":null});
  const data={action:"approve",title:"Kiểm tra khói",privacy_reviewed:true,public_description:"Khói tại khu vực",version:1,reason:"Đã kiểm tra",request_id:"pc-request-01",
     incident_id:late?"case-a":null,incident_version:late?1:null};
  const r=await reportOps(new Request(api+"/"+id,{method:"POST",body:JSON.stringify(data),headers:{"Content-Type":"application/json"}}),env,reviewer);
  expect(r?.status).toBe(200);
  expect(await bell()).toMatchObject({items:[]});
  expect(sqlite.prepare("SELECT evidence_state FROM incidents").all()).toEqual([{evidence_state:"suspected"}]);
  const nearby=await publicIncidents(new Request("https://test/api/incidents/reportable"),db);
  expect(await nearby.json()).toEqual({items:[],pcccr:[]});
});

import {combinedCounts,provinceHotspots} from "../src/store/forest.ts";
import {D1FireRead} from "../src/store/read.ts";
import {routeApi} from "../src/api/handler.ts";

it("PCCCR forest classification wins over a built-up exclusion; metadata, counts and report submission agree",async()=>{
 const {sqlite,db,post,link}=setup();
 link();
 sqlite.exec("UPDATE detections SET near_built_up=1, filter_reason='near_built_up'");
 const end=Math.floor(Date.now()/300000)*300000;
 const iso=(t:number)=>new Date(t).toISOString().slice(0,19)+"Z";
 const win={start:iso(end-86400000),end:iso(end)};
 sqlite.exec(readFileSync(fixturePath("migrations/0004_pipeline_runs.sql"),"utf8"));
 const api=new D1FireRead(db);
 const rows=await api.forestPasses({...win,bbox:{minLon:102,maxLon:117,minLat:7,maxLat:24}});
 expect(rows).toHaveLength(1);
 expect(rows[0]).toMatchObject({key:919,match:"late",nearBuilt:true});
 expect(combinedCounts([],rows)).toMatchObject([{province_code:"52",count:1}]);
 expect(provinceHotspots([],rows,5)).toMatchObject([{province_code:"52",lat:14.12,lon:108.35}]);
 const u="https://test/api/";
 const args="?from="+vnDay(end-86400000)+"&to="+vnDay(end)+"&period=24h&sources=combined&asof="+end;
 const query=async(path:string)=>await (await routeApi(new URL(u+path+args),{api})).json();
 expect(await query("detections")).toMatchObject({total:0,combined_total:1,pcccr:[{key:919}]});
 expect(await query("stats")).toMatchObject({total:1,sources:{firms:0,pcccr:1,overlap:0}});
 expect(await (await publicIncidents(new Request(u+"incidents/reportable"),db)).json()).toMatchObject({items:[],pcccr:[{key:919,match:"late",nearBuilt:true}]});
 sqlite.exec("UPDATE detections SET near_built_up=0,filter_reason=NULL");
 expect(await query("stats")).toMatchObject({total:1,sources:{firms:1,pcccr:1,overlap:1}});
 sqlite.exec("UPDATE detections SET filter_reason='cropland',landcover_class=40");
 vi.stubGlobal("fetch",async()=>Response.json({success:true,hostname:"test",action:"firetrace_report"}));
 try{expect((await post()).status).toBe(201)}finally{vi.unstubAllGlobals()}
 expect(sqlite.prepare("SELECT source_id FROM report_pcccr").get()).toEqual({source_id:919});
});

it("bridges late FIRMS imports by exact pass and location only, with no new archive writes",async()=>{
  const {sqlite,db,link}=setup();
  link();
  sqlite.exec("UPDATE pcccr_observations SET detection_id=NULL; UPDATE detections SET satellite='NOAA-20',lat=14.12,lon=108.35,acq_datetime_utc=(SELECT acquired_utc FROM pcccr_observations WHERE source_id=919)");
  const win={start:new Date(Date.now()-86400000).toISOString(),end:new Date().toISOString()};
  const api=new D1FireRead(db);
  expect((await api.forestPasses(win))[0]?.match).toBe("late");
  expect((await reportablePcccr(db,Date.now()))[0]?.match).toBe("late");
  expect(sqlite.prepare("SELECT detection_id FROM pcccr_observations WHERE source_id=919").get()?.detection_id).toBeNull();
  sqlite.exec("UPDATE detections SET satellite='N21'");
  expect((await api.forestPasses(win))[0]?.match).toBeUndefined();
  sqlite.exec("UPDATE detections SET satellite='N20',lon=108.36");
  expect((await api.forestPasses(win))[0]?.match).toBeUndefined();
});
