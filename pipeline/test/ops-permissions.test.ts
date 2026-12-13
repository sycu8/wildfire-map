import { readFileSync } from "node:fs";
import { fixturePath } from "./helpers.ts";
import {it,expect} from "vitest";
import {testDb,seed,reviewer} from "./incidents-helpers.ts";
import {dispatchOps,csvCell} from "../src/ops/api.ts";
import {authenticate,sameOriginWrite,validateAccess} from "../src/ops/auth.ts";
import type {Actor} from "../src/ops/permissions.ts";
it("scopes list, detail, writes and CSV on the server",async()=>{
 const {db,sqlite}=testDb();seed(sqlite);seed(sqlite,"other","48");
 const result=await dispatchOps(new Request("https://test/api/ops/incidents"),db,reviewer);
 expect((await result.json() as {items:unknown[]}).items).toHaveLength(1);
 await expect(dispatchOps(new Request("https://test/api/ops/incidents/other"),db,reviewer)).rejects.toMatchObject({status:403});
 const admin:Actor={email:"admin@example.test",memberships:[{email:"admin@example.test",province_code:"52",role:"admin",unit:"Pilot"}]};
 await expect(dispatchOps(new Request("https://test/api/ops/incidents/case-a/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"verify",version:1,request_id:"r",reason:"x"})}),db,admin)).rejects.toMatchObject({status:403});
 const exported=await dispatchOps(new Request("https://test/api/ops/export"),db,reviewer);
 expect(await exported.text()).not.toContain("other");expect(exported.headers.get("Cache-Control")).toBe("no-store");
 expect(csvCell(" =IMPORTXML(test)")).toBe('"\' =IMPORTXML(test)"');
});
it("rejects spoofed headers, expired/untrusted JWT and cross-origin writes",async()=>{
 const {db}=testDb();
 await expect(authenticate(new Request("https://test",{headers:{"Cf-Access-Authenticated-User-Email":reviewer.email}}),{DB:db,ACCESS_TEAM_DOMAIN:"team.cloudflareaccess.com",ACCESS_AUD:"app"})).rejects.toMatchObject({status:401});
 expect(()=>sameOriginWrite(new Request("https://test",{method:"POST",headers:{Origin:"https://evil.test"}}))).toThrow("cross_origin");
 const encoded=(obj:unknown)=>btoa(JSON.stringify(obj)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
 const token=encoded({alg:"none",kid:"fake"})+"."+encoded({email:reviewer.email,exp:1})+".bad";
 await expect(validateAccess(token,"team.cloudflareaccess.com","app")).rejects.toMatchObject({status:401});
});

it("limits operational health and run logs to administrators", async () => {
  const {db,sqlite}=testDb();
  const request=new Request("https://test/api/ops/data-health");
  for (const role of ["officer","reviewer"] as const) {
    const actor = {...reviewer, memberships: reviewer.memberships.map(m=>({...m,role}))};
    await expect(dispatchOps(request, db, actor)).rejects.toMatchObject({status:403});
  }
  sqlite.exec(readFileSync(fixturePath("migrations/0004_pipeline_runs.sql"),"utf8"));
  const admin:Actor = {...reviewer, memberships: reviewer.memberships.map(m=>({...m,role:"admin"}))};
  const result=await dispatchOps(request, db, admin);
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(await result.json()).toMatchObject({health:{status:"degraded",jobs:expect.any(Array)},runs:[]});
});
