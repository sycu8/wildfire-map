import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {issue,accept,ranger} from "../ranger.mjs";
import {refresh,trends} from "../trends.mjs";
import {dispatch,connect,mail,botName} from "../ranger-alerts.mjs";
const catalog=[{code:"52",name_vi:"Gia Lai"},{code:"01",name_vi:"Hà Nội"}];
function setup(){
 const s=new DatabaseSync(":memory:");
 s.exec(`CREATE TABLE ops_memberships(email,province_code,role,unit,active,PRIMARY KEY(email,province_code,role));
 CREATE TABLE ops_membership_audit(id,actor_id,subject,province_code,role,active,created_at);
 INSERT INTO ops_memberships VALUES('a','52','admin','x',1);
 CREATE TABLE detections(province,acq_datetime_utc,filter_reason);
 CREATE TABLE incidents(id,province_code,is_public,evidence_state,fire_kind,observed_from);
 CREATE TABLE notification_outbox(id,province_code,incident_id,revision,kind,created_at,available_at,fire_kind);
 CREATE TABLE reports(id,province_code,created_at,state,observation_id);
 CREATE TABLE report_pcccr(report_id);`);
 s.exec(readFileSync(new URL("../../pipeline/migrations/0033_ranger.sql",import.meta.url),"utf8"));
 const db={prepare(sql){
  const stmt=s.prepare(sql.replace(/\?(\d+)/g,":p$1"));
  let args=[];
  return {bind(...a){args=sql.match(/\?\d/)?[Object.fromEntries(a.map((v,i)=>["p"+(i+1),v]))]:a;return this},
   first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)}),all:()=>({results:stmt.all(...args)})};
 },batch:items=>items.map(i=>i.run())};
 return {s,db};
}
test("scope, identity, replay, expiry, admin revocation and audit",async()=>{
 const {s,db}=setup();
 await assert.rejects(issue(db,"a","b","01","u"));
 const id=await issue(db,"a","b","52","u");
 await assert.rejects(accept(db,id,"x"));
 await accept(db,id,"b");await assert.rejects(accept(db,id,"b"));
 assert.equal(s.prepare("SELECT role FROM ops_membership_audit").get().role,"officer");
 const old=await issue(db,"a","c","52","u");
 s.exec("UPDATE ranger_invites SET expires=0");await assert.rejects(accept(db,old,"c"));
 const next=await issue(db,"a","c","52","u");
 s.exec("UPDATE ops_memberships SET active=0 WHERE email='a'");await assert.rejects(accept(db,next,"c"));
 assert.equal((await ranger(new Request("https://chayrung.vn/kiem-lam/dia-ban"),{DB:db,P1_ENABLED:"true"},catalog)).status,401);
});
test("local day cutoffs, hidden rows, AI allowlist",async()=>{
 const {s,db}=setup(),now=new Date("2026-12-19T06:00:00Z");
 s.exec(`INSERT INTO detections VALUES('52','2026-12-11T16:59:59Z',NULL),('52','2026-12-11T17:00:00Z',''),
 ('52','2026-12-12T17:00:00Z',NULL),('52','2026-12-18T16:59:59Z',NULL),('52','2026-12-18T17:00:00Z',NULL),('52','2026-12-17T17:00:00Z','hidden');`);
 const {rows,through}=await trends(db,catalog,now);
 assert.deepEqual([rows[0].current,rows[0].previous,through],[3,1,"2026-12-18"]);
 await refresh({DB:db,AI:{run:async()=>({response:'["52","01","99"]'})}},catalog,now);
 assert.deepEqual(JSON.parse(s.prepare("SELECT v FROM ranger_state").get().v).focus,["52"]);
});
test("private bot pairing, scoped delivery, retry, duplicate prevention and opt-out on revocation",async t=>{
 const {s,db}=setup(),env={DB:db,RESEND_API_KEY:"mock",RANGER_FROM:"mock",RANGER_BOT_TOKEN:"mock"};
 const code=crypto.randomUUID();
 s.exec(`INSERT INTO ranger_links VALUES('${code}','a','52',${Date.now()+60000});
 INSERT INTO ranger_channels VALUES('a','52','email','a','2020');
 INSERT INTO reports VALUES('1','52','${new Date().toISOString()}','pending','point'),('2','01','${new Date().toISOString()}','pending','point');`);
 let sends=0;
 t.mock.method(globalThis,"fetch",async url=>url.endsWith("getUpdates")?Response.json({result:[{update_id:1,message:{text:"/start "+code,chat:{type:"private",id:12},from:{id:12}}}]}):new Response("",{status:++sends===1?503:200}));
 await connect(env);s.exec("UPDATE ranger_channels SET since='2020'");await dispatch(env,catalog);await dispatch(env,catalog);
 assert.equal(sends,2);
 s.exec("UPDATE ranger_delivery SET retry=0");await dispatch(env,catalog);assert.equal(sends,3);
 s.exec("UPDATE ops_memberships SET active=0");assert.equal(s.prepare("SELECT count(*) n FROM ranger_channels").get().n,0);
});
test("native email sender and dedicated bot discovery",async t=>{
 const sent=[];
 const env={RANGER_MAIL:{send:async msg=>sent.push(msg)},RANGER_BOT_TOKEN:"local"};
 t.mock.method(globalThis,"fetch",async url=>{
  assert.ok(url.endsWith("/getMe"));return Response.json({result:{username:"test_bot"}});
 });
 assert.ok(await mail(env,"a@example.org","subject","text","id"));
 assert.deepEqual(sent,[{from:"kiemlam@alerts.chayrung.vn",to:"a@example.org",subject:"subject",text:"text"}]);
 assert.equal(await botName(env),"test_bot");
 assert.equal(await botName({}),"");
});

test("only the public intelligence page advertises a canonical",async()=>{
 const {db}=setup();
 const env={DB:db,P1_ENABLED:"true"};
 const page=await ranger(new Request("https://chayrung.vn/intelligence"),env,catalog);
 assert.equal(page.status,200);
 assert.match(await page.text(),/<link rel="canonical" href="https:\/\/chayrung\.vn\/intelligence">/);
 for(const path of ["/kiem-lam/dia-ban","/intelligence"]){
  const error=await ranger(new Request("https://chayrung.vn"+path),{DB:db},catalog);
  assert.doesNotMatch(await error.text(),/canonical/);
 }
});
