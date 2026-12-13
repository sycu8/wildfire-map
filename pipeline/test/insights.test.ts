import {it,expect} from "vitest";
import {testDb,seed,detection,reviewer} from "./incidents-helpers.ts";
import {usage,yearly} from "../src/incidents/insights.ts";
import {dispatchOps} from "../src/ops/api.ts";
import {mutate} from "../src/incidents/actions.ts";
import {IncidentStore} from "../src/incidents/store.ts";

it("uses Vietnam time, counts cases once, excludes merged, private, revoked and non-forest confirmations",async()=>{
 const {db,sqlite}=testDb();
 for(const id of ["a","b","c","d","e"])seed(sqlite,id,"52",id==="b"?0:1);
 detection(sqlite,"a","a");detection(sqlite,"bb","a");
 sqlite.exec(`UPDATE detections SET acq_datetime_utc='2025-12-31T18:00:00.000Z',landcover_class=10;
 UPDATE incidents SET observed_from='2025-12-31T18:00:00.000Z',evidence_state='confirmed',fire_kind='forest';
 UPDATE incidents SET fire_kind='other' WHERE id='c';
 UPDATE incidents SET evidence_state='suspected' WHERE id='d';
 INSERT INTO incident_links(from_id,to_id,relation,created_at) VALUES('e','a','merged_into','2026-01-02');`);
 const result=await yearly(db,"2026",Date.UTC(2026,11,12));
 expect(await result.json()).toMatchObject({items:[{province:"52",month:"01",hotspots:2,verified:0,pending:1,sourced:1}]});
 expect((await yearly(db,"2020")).status).toBe(400);
});
it("gates metrics, rejects custom data, honors DNT and scopes aggregate to admins",async()=>{
 const {db,sqlite}=testDb();
 const call=(event:string,origin="https://test",dnt="0")=>usage(new Request("https://test/api/usage?event="+event,{method:"POST",headers:{origin,dnt,"x-firetrace":"1"}}),db);
 expect((await call("report","https://other")).status).toBe(403);
 expect((await call("coords")).status).toBe(400);
 await call("map","https://test","1");await call("report");await call("report");
 expect(sqlite.prepare("SELECT event,n FROM usage_daily").all()).toEqual([{event:"report",n:2}]);
 await expect(dispatchOps(new Request("https://test/api/ops/usage"),db,reviewer)).rejects.toMatchObject({status:403});
});
it("binds impact to reviewed evidence and never exposes private evidence",async()=>{
 const {db,sqlite}=testDb();seed(sqlite);
 const args={request_id:"impact",action:"evidence",kind:"news",url:"https://example.org/source",title:"Source",version:1,reason:"checked",area_ha:3.5};
 await expect(mutate(db,reviewer,"case-a",{...args,area_ha:-1})).rejects.toMatchObject({status:400});
 await mutate(db,reviewer,"case-a",args);
 const store=new IncidentStore(db);
 expect((await store.detail("case-a",true))?.evidence[0].area_ha).toBe(3.5);
 expect((await store.detail("case-a"))?.evidence).toHaveLength(0);
 expect(sqlite.prepare("SELECT COUNT(*) n FROM incident_actions").get()).toMatchObject({n:1});
});

it("accepts a closed zero-byte stream for case metrics and rejects payloads",async()=>{
 const {db,sqlite}=testDb();
 const call=(body:string,privacy="0")=>usage(new Request("https://test/api/usage?event=cases",{method:"POST",headers:{origin:"https://test","x-firetrace":"1","sec-gpc":privacy},body}),db);
 expect((await call("x")).status).toBe(400);
 expect((await call("","1")).status).toBe(204);
 expect((await call("")).status).toBe(204);
 expect(sqlite.prepare("SELECT event,n FROM usage_daily").all()).toEqual([{event:"cases",n:1}]);
});
