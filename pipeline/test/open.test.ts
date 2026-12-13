import {it,expect} from "vitest";
import {testDb,seed} from "./incidents-helpers.ts";
import {explorer,type ExplorerEnv} from "../src/incidents/open.ts";
import {yearly} from "../src/incidents/insights.ts";
import {IncidentStore} from "../src/incidents/store.ts";

function fixture(){
 const {sqlite,db}=testDb();
 for(const id of ["a","b","internal","merged","suspect","industrial","withdrawn"])seed(sqlite,id,"52",id==="internal"?0:1);
 sqlite.exec(`UPDATE incidents SET observed_from='2026-03-31T18:00:00.000Z',observed_to='2026-03-31T18:00:00.000Z',lat=14.123456;
 UPDATE incidents SET evidence_state='confirmed',fire_kind='forest' WHERE id NOT IN ('a','suspect');
 UPDATE incidents SET evidence_state='insufficient' WHERE id='withdrawn';
 UPDATE incidents SET fire_kind='other' WHERE id='industrial';
 INSERT INTO incident_links VALUES('merged','b','merged_into','now');
 INSERT INTO press_leads(id,province_code,day,place,note,priority) VALUES('lead','52','2026-04-01','test','private',1);
 INSERT INTO press_followups VALUES('lead','batch',1,'approved','a','2026-03-31','test','private','next',NULL,NULL,'admin','now');
 INSERT INTO incident_evidence(id,incident_id,kind,title,url,added_by,created_at) VALUES('signed','b','field','secret','https://test','tester','now');
 INSERT INTO incident_actions VALUES('one','b',1,'one','tester','unit','verify','reason','{}','{}','["signed"]','abc',NULL,'now');`);
 const env:ExplorerEnv={DB:db,P1_ENABLED:"true",DATA_LIMIT:{limit:async()=>({success:true})}};
 const call=async(q="",method="GET")=>(await explorer(new Request("https://test/api/open/v1/incidents"+q,{method}),env))!;
 return {db,sqlite,env,call};
}
it("projects only active reviewed public records using the same groups as search and local calendar months",async()=>{
 const {db,call}=fixture();
 const data=await (await call()).json<{items:{id:string;layer:string;day:string}[]}>();
 expect(data.items.map(c=>[c.id,c.layer,c.day])).toEqual([["a","source","2026-03-31"],["b","verified","2026-04-01"]]);
 expect(JSON.stringify(data)).not.toMatch(/secret|tester|private|14\.123456/);
 const entries=await (await yearly(db,"2026",Date.UTC(2026,11,13))).json<{items:unknown[]}>();
 expect(entries.items).toMatchObject([{month:"03",sourced:1,pending:0,verified:0},{month:"04",sourced:0,pending:1,verified:1}]);
 for(const [layer,id] of [["verified","b"],["source","a"],["suspected","suspect"]]){
   const r=await new IncidentStore(db).list(new URLSearchParams({layer}));
   expect(r.items.map(i=>i.id)).toEqual([id]);
 }
 const r=await call("?limit=1&year=2026&province=52&format=geojson");
 expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
 expect(await r.json()).toMatchObject({next_cursor:"a",features:[{geometry:{coordinates:[108,14.123]}}]});
 expect(await (await call("?cursor=a")).json()).toMatchObject({items:[{id:"b"}],next_cursor:null});
});
it("validates the open API and fails closed if control is unavailable",async()=>{
 const {call,env}=fixture();
 for(const q of ["?year=20","?format=html","?layer=suspected","?limit=51","?limit=1&limit=2","?unknown=y"])expect((await call(q)).status).toBe(400);
 expect((await call("","POST")).status).toBe(405);
 env.DATA_LIMIT={limit:async()=>({success:false})};
 expect((await call()).status).toBe(429);
 delete env.DATA_LIMIT;expect((await call()).status).toBe(503);
});
it("does not serve imagery for changed coordinates or unpublished cases",async()=>{
 const {env,sqlite}=fixture();
 const read=async()=> (await explorer(new Request("https://test/api/incidents/a/comparison"),env))!;
 const data={id:"a",day:"2026-03-31",lat:14.123456,lon:108,products:[{sensor:"Sentinel-2"}]};
 env.ASSETS={get:async()=>({json:async()=>data})} as unknown as ExplorerEnv["ASSETS"];
 expect(await (await read()).json()).toEqual(data);
 sqlite.exec("UPDATE incidents SET lat=15 WHERE id='a'");
 expect(await (await read()).json()).toEqual({products:[]});
 sqlite.exec("UPDATE incidents SET is_public=0 WHERE id='a'");
 expect((await read()).status).toBe(404);
});
