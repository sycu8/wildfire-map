import {it,expect} from "vitest";
import {testDb,reviewer,seed,detection} from "./incidents-helpers.ts";
import {mutate} from "../src/incidents/actions.ts";
import {createIncident} from "../src/incidents/create.ts";
import {reviewQueue,reviewSelection} from "../src/incidents/review.ts";
import {IncidentStore} from "../src/incidents/store.ts";
import {dispatchOps} from "../src/ops/api.ts";
import {checkProof} from "../src/incidents/proof.ts";

it("ranks genuine archived leads, excludes unrelated news and counts a group only once",async()=>{
 const {db,sqlite}=testDb();seed(sqlite,"old","52",0);
 detection(sqlite,"a","old");detection(sqlite,"bb","old");
 sqlite.exec(`DELETE FROM incident_observations;
 UPDATE detections SET landcover_class=10;
 UPDATE detections SET satellite='Aqua' WHERE id='bb';
 INSERT INTO fire_events(id,start,end,centroid_lat,centroid_lon,bbox_west,bbox_south,bbox_east,bbox_north,detection_count,max_frp,sum_frp,est_area_ha,province,cluster_eps_km,cluster_eps_hours,updated_at) VALUES ('cluster','2026-12-01','2026-12-02',14,108,108,14,108,14,2,1,2,1,'52',1,24,'2026-12-02');
 INSERT INTO event_detections VALUES('cluster','a'),('cluster','bb');
 INSERT INTO news_matches VALUES('n','a','cluster','https://news.test/1','Cháy rừng','Báo','2026-12-02',1,NULL,'52','2026-12-03'),
 ('wrong','a','cluster','https://news.test/2','Lũ lụt','Báo','2026-12-02',1,NULL,'52','2026-12-03'),
 ('late','a','cluster','https://news.test/3','Cháy rừng','Báo','2026-12-10',1,NULL,'52','2026-12-10')`);
 const first=(await reviewQueue(db,"52"))[0];
 expect(first.stories).toHaveLength(1);
 expect(first.signals).toMatchObject({passes:2,forest:1,reports:0});
 sqlite.exec("INSERT INTO reports(id,request_id,receipt_hash,payload_hash,province_code,lat,lon,observed_at,description,created_at,observation_id) VALUES('r','q','h','h','52',14,108,'2026-12-01','test','2026-12-02','a')");
 expect((await reviewQueue(db,"52"))[0].rank).toBeGreaterThan(first.rank);
 expect(await reviewSelection(db,"52","a",null)).toMatchObject({suggested_type:"forest",items:[{id:"a"},{id:"bb"}]});
 await expect(dispatchOps(new Request("https://test/api/ops/review?province=01"),db,reviewer)).rejects.toMatchObject({status:403});
 const data={province_code:"52",title:"One",reason:"review",request_id:"first",observed_from:"2026-12-01",observed_to:"2026-12-02",observation_ids:["a","bb"]};
 const item=await createIncident(db,reviewer,data);
 expect(item).toMatchObject({suggested_type:"forest",incident_type:"unknown",is_public:0});
 const store=new IncidentStore(db);
 expect((await store.detail(item.id,true))?.evidence).toHaveLength(1);
 expect(await reviewQueue(db,"52")).toHaveLength(0);
 expect(await reviewSelection(db,"52","a",null)).toEqual({incident_id:item.id});
 await expect(createIncident(db,reviewer,{...data,request_id:"again"})).rejects.toMatchObject({status:409});
 await mutate(db,reviewer,item.id,{action:"publish",reason:"checked",version:1,request_id:"publish"});
 const result=await store.list(new URLSearchParams());
 expect(result.items).toHaveLength(1);
 expect(result.items[0].observation_count).toBe(2);
 expect((await store.detail(item.id))?.evidence).toHaveLength(0);
});
it("requires linked, independent sources and explicit human review",()=>{
 const one={title:"one",kind:"news",approved:0,url:"https://abc.com.vn/1"};
 const two={...one,url:"https://two.vn/2",title:"two"};
 for(const rows of [[one],[one,{...two,url:"https://local.abc.com.vn/2"}],[one,{...two,title:"One!"}],[{...one,kind:"document"}],[{...one,kind:"field",url:null}],[one,{...two,kind:"report"}]]){
   expect(()=>checkProof(rows,true)).toThrow();
 }
 expect(()=>checkProof([one,two],false)).toThrow();
 expect(()=>checkProof([one,two],true)).not.toThrow();
 expect(()=>checkProof([{...one,kind:"document",url:"https://province.gov.vn/1"}],true)).not.toThrow();
});
it.each(["industrial","crop","waste","building","clearing","other"])("keeps %s out of verified forest alerts and allows revocation",async type=>{
 const {db,sqlite}=testDb();seed(sqlite);
 sqlite.prepare("UPDATE incidents SET observed_to=?").run(new Date().toISOString());
 sqlite.exec("INSERT INTO incident_evidence VALUES('e','case-a','field','Inspection','https://example.org/doc',NULL,'officer',0,'2026-12-01')");
 const command={action:"verify",incident_type:type,evidence_refs:["e"],reviewed_sources:true,request_id:"v",version:1,reason:"inspection"};
 await expect(mutate(db,reviewer,"case-a",{...command,incident_type:"unknown"})).rejects.toMatchObject({status:400});
 const row=await mutate(db,reviewer,"case-a",command);
 expect(row.evidence_state).toBe(type==="industrial"?"not_fire":"confirmed");
 expect(row.fire_kind).not.toBe("forest");
 expect((await new IncidentStore(db).list(new URLSearchParams({incident_type:type}))).items).toHaveLength(1);
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE kind='verified'").get()?.n).toBe(0);
 const reset=await mutate(db,reviewer,"case-a",{action:"revoke",request_id:"r",version:2,reason:"correction"});
 expect(reset.incident_type).toBe("unknown");
});
