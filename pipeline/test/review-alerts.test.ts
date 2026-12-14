import {it,expect} from "vitest";
import {testDb,seed,detection,reviewer} from "./incidents-helpers.ts";
import {reviewAlerts,sendReviewAlerts} from "../src/notifications/review.ts";
import {reportOps} from "../src/reports/moderation.ts";
import type {Actor} from "../src/ops/permissions.ts";

const endpoint="https://fcm.googleapis.com/fcm/send/";
const request=(data?:unknown)=>new Request("https://test/api/ops/notifications",data?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)}:{});
async function setup(){
 const {db,sqlite}=testDb();
 seed(sqlite);detection(sqlite,"obs","case-a");
 const pair=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]) as CryptoKeyPair;
 const secret=(await crypto.subtle.exportKey("jwk",pair.privateKey) as JsonWebKey).d;
 const base64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
 const key=base64(new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey) as ArrayBuffer));
 const env={DB:db,WEB_PUSH_PUBLIC_KEY:key,WEB_PUSH_PRIVATE_KEY:secret};
 const actor=(email:string,role:"admin"|"reviewer"|"officer",province_code:string):Actor=>{
   sqlite.prepare("INSERT INTO ops_memberships VALUES(?,?,?,'unit',1)").run(email,province_code,role);
   return {email,memberships:[{email,province_code,role,unit:"unit"}]};
 };
 const admin=actor("a","admin","52"),officer=actor("b","officer","52"),other=actor("c","reviewer","01");
 admin.memberships.push(...actor("a","reviewer","52").memberships);
 const device=(name:string)=>({endpoint:endpoint+name,keys:{auth:base64(new Uint8Array(16).fill(1)),p256dh:key}});
 for(const user of [admin,officer,other])await reviewAlerts(request({action:"enable",consent:true,device:device(user.email)}),env,user);
 const add=(province:string,obs=true)=>{
   const id=crypto.randomUUID();
   sqlite.prepare("INSERT INTO reports(id,request_id,receipt_hash,payload_hash,province_code,lat,lon,observed_at,description,created_at,observation_id) VALUES(?,?,'hash','hash',?,14,108,'2024-01-01','private text',?,?)")
    .run(id,id,province,new Date().toISOString(),obs?"obs":null);return id;
 };
 const counts=async(user:Actor)=>(await (await reviewAlerts(request(),env,user)).json() as {items:{n:number;review:boolean;province_code:string}[]}).items;
 return {sqlite,env,admin,officer,other,add,device,counts};
}
it("isolates review alerts from public subscriptions and deduplicates roles and concurrent senders",async()=>{
 const {sqlite,env,admin,officer,other,add,counts}=await setup();
 const id=add("52");add("52",false);
 const sent:string[]=[];
 const send=(async(url:unknown,init?:RequestInit)=>{
  expect(new Headers(init?.headers).has("authorization")).toBe(true);
  sent.push(String(url));return new Response(null,{status:201});
 }) as typeof fetch;
 await Promise.all([sendReviewAlerts(env,id,send),sendReviewAlerts(env,undefined,send)]);
 expect(sent.sort()).toEqual([endpoint+"a",endpoint+"b"]);
 expect(await counts(admin)).toMatchObject([{n:1,review:true}]);
 expect(JSON.stringify(await counts(admin))).not.toContain("private text");
 expect(await counts(officer)).toMatchObject([{n:1,review:false}]);
 expect(await counts(other)).toHaveLength(0);
 const url="https://test/api/ops/reports?province=52&state=pending&hotspots=1&report="+id;
 await expect(reportOps(new Request(url),env,officer)).rejects.toMatchObject({status:403});
 const page=await reportOps(new Request(url),env,reviewer);
 expect((await page!.json() as {items:unknown[]}).items).toHaveLength(1);
 sqlite.exec("UPDATE reports SET state='rejected'");
 expect(await counts(admin)).toHaveLength(0);
 add("01");expect(await counts(admin)).toMatchObject([{n:1,province_code:"01",review:false}]);
 expect(await counts(officer)).toHaveLength(0);
 expect(sqlite.prepare("SELECT COUNT(*) n FROM notification_outbox").get()?.n).toBe(0);
});
it("rechecks roles, honors device opt-out, retries temporary failures, and removes expired endpoints",async()=>{
 const {sqlite,env,admin,add,device}=await setup();
 const id=add("52");
 sqlite.exec("UPDATE ops_memberships SET active=0 WHERE email='b'");
 let sent=0;
 const send=(async()=>new Response(null,{status:++sent===1?503:410})) as typeof fetch;
 await sendReviewAlerts(env,id,send);await sendReviewAlerts(env,id,send);
 expect(sent).toBe(1);
 sqlite.exec("UPDATE review_deliveries SET retry_at='2000'");
 await sendReviewAlerts(env,undefined,send);expect(sent).toBe(2);
 expect(sqlite.prepare("SELECT id FROM review_devices WHERE email='a'").get()).toBeUndefined();
 await expect(reviewAlerts(request({action:"enable",device:device("a")}),env,admin)).rejects.toMatchObject({status:400});
 await reviewAlerts(request({action:"enable",device:device("a"),consent:true}),env,admin);
 await reviewAlerts(request({action:"disable",device:device("a")}),env,admin);
 await sendReviewAlerts(env,add("52"),send);expect(sent).toBe(2);
});

it("PCCCR-only reports send one alert per local device despite simultaneous delivery jobs",async()=>{
 const {sqlite,env,admin,officer,other,add,counts}=await setup();
 const id=add("52",false);
 sqlite.exec("INSERT INTO pcccr_observations(source_id,day,acquired_utc,satellite,province,lat,lon,wgs84) VALUES(919,'2026-12-13','2026-12-13T03:00:00Z','N20','52',14,108,1)");
 sqlite.prepare("INSERT INTO report_pcccr(report_id,source_id) VALUES(?,919)").run(id);
 const sent:string[]=[];
 const send=(async(url:unknown)=>{sent.push(String(url));return new Response(null,{status:201})}) as typeof fetch;
 await Promise.all([sendReviewAlerts(env,id,send),sendReviewAlerts(env,undefined,send)]);
 expect(sent.sort()).toEqual([endpoint+"a",endpoint+"b"]);
 expect(await counts(admin)).toMatchObject([{n:1}]);
 expect(await counts(officer)).toMatchObject([{n:1}]);
 expect(await counts(other)).toHaveLength(0);
 expect(sqlite.prepare("SELECT COUNT(*) n FROM notification_outbox").get()?.n).toBe(0);
});
