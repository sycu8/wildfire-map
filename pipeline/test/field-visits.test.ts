import {expect,test,vi} from "vitest";
import {fieldVisit} from "../src/ops/visits.ts";
import type {ReportEnv} from "../src/reports/api.ts";
import type {Actor} from "../src/ops/permissions.ts";
vi.mock("../src/admin/provinces.ts",()=>({provinceCodeAt:(_:unknown,lon:number)=>lon===108?"52":"01"}));
vi.mock("../src/boundaries/bundled.ts",()=>({bundledProvinceIndex:{}}));
const actor:Actor={email:"a",memberships:[{role:"officer",email:"a",province_code:"52",unit:"x"}]};
function fixture(){
 const put=vi.fn(),batch=vi.fn();
 const row={id:"case",province_code:"52",work_status:"unassigned",version:1};
 const env={DB:{prepare:(sql:string)=>({bind:(...values:unknown[])=>({sql,values,first:async()=>row})}),batch},
 REPORT_MEDIA:{put},IMAGES:{info:async()=>({width:2,height:2}),input:()=>({transform:()=>({output:async()=>({response:()=>new Response(new Uint8Array([255,216,255,225,0,3,1,255,217]))})})})}} as unknown as ReportEnv;
 return {env,put,batch};
}
function request(fields:Record<string,string>={}){
 const form=new FormData();
 for(const [k,v] of Object.entries({lat:"14",lon:"108",accuracy:"10",at:String(Date.now()),status:"closed",version:"1",note:"Xong",...fields}))form.set(k,v);
 form.set("photo",new File([new Uint8Array([255,216,255,217])],"p.jpg",{type:"image/jpeg"}));
 return new Request("https://chayrung.vn/api/ops/incidents/case/visits",{method:"POST",body:form,headers:{"content-length":"2048"}});
}
test("field access, freshness, location and version checks precede storage",async()=>{
 const {env,put}=fixture();
 await expect(fieldVisit(request(),env,{...actor,memberships:[]})).rejects.toMatchObject({status:403});
 for(const [key,value,code] of [["lon","105","location_outside_scope"],["at","0","gps_expired"],["version","0","incident_conflict"]]){
  await expect(fieldVisit(request({[key]:value}),env,actor)).rejects.toMatchObject({code});
 }
 expect(put).not.toHaveBeenCalled();
});
test("private metadata-free photo and atomic close without changing fire evidence",async()=>{
 const {env,put,batch}=fixture();
 expect((await fieldVisit(request(),env,actor))?.status).toBe(201);
 expect(put.mock.calls[0][1]).toEqual(new Uint8Array([255,216,255,217]));
 const statements=batch.mock.calls[0][0];
 expect(statements).toHaveLength(3);
 expect(statements[1].sql).toContain("field_visits");
 expect(statements[2].values[0]).toBe("closed");
 expect(statements[2].sql).not.toMatch(/is_public|evidence_state/);
});
