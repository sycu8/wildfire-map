import {expect,test} from "vitest";
import {dispatchOps,opsApi} from "../src/ops/api.ts";
import type {Actor,Role} from "../src/ops/permissions.ts";
const url="https://chayrung.vn/api/ops/weekly.pdf?province=52&end=2025-01-01";
function actor(role:Role,province_code="52"):Actor{
  return {email:"test@example.org",memberships:[{email:"test@example.org",province_code,role,unit:"Test"}]};
}
const db={
  prepare:()=>({bind:()=>({})}),
  batch:async()=>[{results:[]},{results:[]},{results:[{n:0}]}]
} as unknown as D1Database;
test("weekly report requires authentication and a scoped officer or admin",async()=>{
  const req=new Request(url);
  expect((await opsApi(req,{DB:db,ACCESS_TEAM_DOMAIN:"test.cloudflareaccess.com",ACCESS_AUD:"test"})).status).toBe(401);
  for(const user of [actor("reviewer"),actor("officer","01"),actor("admin","01")]){
    await expect(dispatchOps(req,db,user)).rejects.toMatchObject({status:403});
  }
  await expect(dispatchOps(new Request(url.replace("2025-01-01","2025-02-30")),db,actor("admin"))).rejects.toMatchObject({status:400});
  for(const user of [actor("officer"),actor("admin")]){
    const result=await dispatchOps(req,db,user);
    expect(result.headers.get("Cache-Control")).toContain("no-store");
    expect(result.headers.get("Content-Type")).toBe("application/pdf");
    expect(result.headers.get("Content-Disposition")).toContain("FireTrace-52-2025-01-01.pdf");
    expect(new TextDecoder().decode((await result.arrayBuffer()).slice(0,5))).toBe("%PDF-");
  }
});
