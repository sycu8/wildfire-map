import {it,expect} from "vitest";
import {testDb,seed,reviewer} from "./incidents-helpers.ts";
import {subscriptionApi} from "../src/notifications/api.ts";
import {mutate} from "../src/incidents/actions.ts";
it("requires opt-in, deduplicates delivery, prioritizes revocation and respects cancellation",async()=>{
 const {db,sqlite}=testDb();seed(sqlite,"case-a","52",0);
 const now=new Date().toISOString();sqlite.prepare("UPDATE incidents SET observed_from=?,observed_to=?").run(now,now);
 const env={DB:db,TURNSTILE_SECRET:"test-only"};
 const write=(body:unknown,cookie="")=>new Request("https://test/api/subscriptions",{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://test",Cookie:cookie},body:JSON.stringify(body)});
 const follow={province_code:"52",active:true,include_suspected:false,consent:true};
 expect((await subscriptionApi(write({...follow,consent:false}),env)).status).toBe(400);
 const subscribed=await subscriptionApi(write(follow),env);expect(subscribed.status).toBe(200);
 const cookie=subscribed.headers.get("Set-Cookie")!.split(";")[0];
 sqlite.exec("INSERT INTO incident_evidence VALUES('e','case-a','field','Proof','https://unit.example/record',NULL,'officer',1,'2026-12-01')");
 await mutate(db,reviewer,"case-a",{action:"publish",version:1,request_id:"publish",reason:"Publish"});
 await mutate(db,reviewer,"case-a",{action:"verify",version:2,request_id:"verify",reason:"Checked",evidence_refs:["e"],incident_type:"forest",reviewed_sources:true});
 sqlite.exec("UPDATE notification_outbox SET available_at='2020-01-01'");
 const read=()=>subscriptionApi(new Request("https://test/api/subscriptions",{headers:{Cookie:cookie}}),env);
 const feed=await (await read()).json() as {items:{kind:string}[]};expect(feed.items).toHaveLength(1);expect(feed.items[0].kind).toBe("verified");
 await read();expect(sqlite.prepare("SELECT COUNT(*) AS n FROM notification_deliveries").get()?.n).toBe(1);
 await mutate(db,reviewer,"case-a",{action:"revoke",version:3,request_id:"revoke",reason:"Mismatch"});
 const revoked=await (await read()).json() as {items:{kind:string}[]};expect(revoked.items[0].kind).toBe("revoked");
 await subscriptionApi(write({...follow,active:false,consent:false},cookie),env);
 expect((await (await read()).json() as {items:unknown[]}).items).toEqual([]);
 const other=await subscriptionApi(new Request("https://test/api/subscriptions"),env);
 expect((await other.json() as {items:unknown[]}).items).toEqual([]);
});
it("does not announce historical imports as new incidents",async()=>{
 const {db,sqlite}=testDb();seed(sqlite,"historic","52",0);
 sqlite.exec("UPDATE incidents SET observed_to='2020-01-01'");
 await mutate(db,reviewer,"historic",{action:"publish",version:1,request_id:"publish",reason:"Archive"});
 expect(sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox").get()?.n).toBe(0);
});

it("marks only first saves and reactivations as new subscriptions",async()=>{
 const {db}=testDb();
 const env={DB:db,TURNSTILE_SECRET:"test-only"};
 let cookie="";
 async function save(active:boolean, suspected=false, province="52") {
   const result=await subscriptionApi(new Request("https://test/api/subscriptions",{
     method:"POST",headers:{"Content-Type":"application/json",Origin:"https://test",Cookie:cookie},
     body:JSON.stringify({province_code:province,active,include_suspected:suspected,consent:active}),
   }),env);
   expect(result.status).toBe(200);
   cookie=result.headers.get("Set-Cookie")?.split(";")[0]??cookie;
   return (await result.json() as {activated:boolean}).activated;
 }
 expect(await save(true)).toBe(true);
 expect(await save(true)).toBe(false);
 expect(await save(true,true)).toBe(false);
 expect(await save(true,false,"48")).toBe(true);
 expect(await save(false)).toBe(false);
 expect(await save(true)).toBe(true);
});
