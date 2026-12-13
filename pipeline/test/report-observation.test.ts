import {it,expect,vi} from "vitest";
import {testDb,seed,detection,reviewer} from "./incidents-helpers.ts";
import {reportOps} from "../src/reports/moderation.ts";
import {reportApi,type ReportEnv} from "../src/reports/api.ts";
const headers={Origin:"https://test"};
it("stores a proposal on a public observation, validates its location and links only after review",async()=>{
 const {db,sqlite}=testDb();
 seed(sqlite,"prior","52",0);detection(sqlite,"a","prior");
 sqlite.exec("DELETE FROM incident_observations;UPDATE detections SET landcover_class=10");
 const env:ReportEnv={DB:db,REPORTS_ENABLED:"true",TURNSTILE_SECRET:"test",REPORT_MEDIA:{} as R2Bucket,IMAGES:{} as ReportEnv["IMAGES"]};
 const form=new FormData();
 for(const [key,value] of Object.entries({request_id:crypto.randomUUID(),receipt_token:"a".repeat(64),description:"Cánh đồng",observed_at:"2024-01-01",lat:"14",lon:"108",observation_id:"a",reported_type:"crop","cf-turnstile-response":"one"}))form.set(key,value);
 const submit=()=>reportApi(new Request("https://test/api/reports",{method:"POST",headers,body:form}),env);
 vi.stubGlobal("fetch",async()=>Response.json({success:true,action:"firetrace_report",hostname:"test"}));
 try{
   form.set("lat","15");expect((await submit()).status).toBe(400);form.set("lat","14");
   form.set("reported_type","fake");expect((await submit()).status).toBe(400);form.set("reported_type","crop");
   sqlite.exec("UPDATE detections SET filter_reason='duplicate'");expect((await submit()).status).toBe(400);
   sqlite.exec("UPDATE detections SET filter_reason=NULL");
   const res=await submit();expect(res.status).toBe(201);
   const {id}=await res.json() as {id:string};
   expect(sqlite.prepare("SELECT reported_type,observation_id,state FROM reports").get()).toEqual({reported_type:"crop",observation_id:"a",state:"pending"});
   expect(sqlite.prepare("SELECT * FROM incident_observations").get()).toBeUndefined();
   const url="https://test/api/ops/reports/"+id;
   const approve=(target:string|null)=>reportOps(new Request(url,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({action:"approve",title:"New",incident_id:target,incident_version:1,privacy_reviewed:true,public_description:"Approved",reason:"Seen",request_id:crypto.randomUUID(),version:1})}),env,reviewer);
   await expect(approve("prior")).rejects.toMatchObject({status:409});
   expect((await approve(null))?.status).toBe(200);
   expect(sqlite.prepare("SELECT i.evidence_state,i.is_public,i.incident_type FROM incidents i JOIN incident_observations o ON i.id=o.incident_id WHERE o.detection_id='a'").get()).toEqual({evidence_state:"suspected",is_public:0,incident_type:"unknown"});
   form.set("request_id",crypto.randomUUID());form.set("cf-turnstile-response","two");
   expect((await submit()).status).toBe(201);
   const second=sqlite.prepare("SELECT id FROM reports WHERE state='pending'").get()!;
   const detail=await reportOps(new Request("https://test/api/ops/reports/"+second.id),env,reviewer);
   const linked=await detail!.json() as {observation_incident:string};
   expect(linked.observation_incident).toBe(sqlite.prepare("SELECT incident_id FROM incident_observations").get()!.incident_id);
 }finally{vi.unstubAllGlobals();}
});

it("accepts a reference only on its public case at the original coordinates",async()=>{
 const {db,sqlite}=testDb();seed(sqlite,"ref","52",0);detection(sqlite,"test","ref");
 sqlite.exec("UPDATE detections SET near_built_up=1");
 const env:ReportEnv={DB:db,REPORTS_ENABLED:"true",TURNSTILE_SECRET:"test",REPORT_MEDIA:{} as R2Bucket,IMAGES:{} as ReportEnv["IMAGES"]};
 const form=new FormData();
 for(const [key,value] of Object.entries({request_id:crypto.randomUUID(),receipt_token:"a".repeat(64),description:"Thông tin",observed_at:"2024-01-01",lat:"14",lon:"108",observation_id:"test",case_id:"ref",reported_type:"unknown","cf-turnstile-response":"one"}))form.set(key,value);
 const submit=()=>reportApi(new Request("https://test/api/reports",{method:"POST",headers,body:form}),env);
 vi.stubGlobal("fetch",async()=>Response.json({success:true,action:"firetrace_report",hostname:"test"}));
 try{
   expect((await submit()).status).toBe(400);
   sqlite.exec("UPDATE incidents SET is_public=1");
   form.set("case_id","other");expect((await submit()).status).toBe(400);
   form.set("case_id","ref");form.set("lat","15");expect((await submit()).status).toBe(400);
   form.set("lat","14");expect((await submit()).status).toBe(201);
   expect(sqlite.prepare("SELECT observation_id,state FROM reports").get()).toEqual({observation_id:"test",state:"pending"});
 }finally{vi.unstubAllGlobals();}
});
