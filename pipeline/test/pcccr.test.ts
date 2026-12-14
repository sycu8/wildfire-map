import {it,expect} from "vitest";
import {linkPoints,publishable,pcccrApi} from "../src/pcccr.ts";
import {contains,pack,unpack,vnDay,vt,type Warnings,type CrossPoint} from "../../shared/pcccr.ts";

it("revalidates daily geometry without transferring an unchanged document",async()=>{
 const url="https://example.com/api/pcccr/warnings/2025-01-01";
 const bucket={get:async(key:string,opt?:{onlyIf:{etagDoesNotMatch:string}})=>{
   expect(key).toBe("pcccr/warnings-2025-01-01.json");
   const meta={httpEtag:'"abc"'};
   return opt?.onlyIf.etagDoesNotMatch==="abc"?meta:{...meta,body:"{}"};
 }} as unknown as R2Bucket;
 for(const tag of ['"abc"','W/"abc"','"old"',""]){
   const r=await pcccrApi(new Request(url,{headers:{"If-None-Match":tag}}),bucket);
   expect(r.status).toBe(tag.includes("abc")?304:200);
   expect(r.headers.get("etag")).toBe('"abc"');
   expect(await r.text()).toBe(r.status===304?"":"{}");
 }
});
const point=():CrossPoint=>({key:201,lat:13.123,lon:108.123,satellite:"N20",time:"2026-12-13T00:01:00+07:00",province:"52"});
const det={...point(),satellite:"NOAA-20",id:"a",lat:13.12316,time:"2026-12-12T17:01:00Z"};
it("matches UTC across midnight using the correct pass",()=>{
  expect(vnDay(Date.parse(det.time))).toBe("2026-12-13");
  expect(vt("Aqua")).toBe("AQUA");
  const p=point();linkPoints([p],[det]);expect(p.match).toBe(det.id);

});
it("rejects incorrect sensor, time, location and duplicate matches",()=>{
  for(const rows of [[{...det,satellite:"N21"}],[{...det,time:"2026-12-12T17:03:00Z"}],[{...det,lon:109}],[det,{...det,id:"b"}]]){
    const p=point();linkPoints([p],rows);expect(p.match).toBeUndefined();
  }
  const pts=[point(),{...point(),key:2}];linkPoints(pts,[det]);expect(pts.every(p=>!p.match)).toBe(true);
});
it("does not publish ambiguous passes or auto-verify",()=>{
  const p=point();p.alternatives=[point(),{...point(),satellite:"N21"}];
  const d={points:[p],total:2,forest:1,day:"2026-12-13",fetched:det.time};
  expect(publishable(d).points.length).toBe(0);
  linkPoints([p],[det]);
  expect(publishable(d).points[0].match).toBe(det.id);
});
it("preserves nested rings, coordinates and warning levels",()=>{
  const rings=[[[107,12],[109,12],[109,14],[107,14],[107,12]],[[107.1,12.1],[107.5,12.1],[107.5,12.5],[107.1,12.5],[107.1,12.1]]];
  expect(contains(rings,107.3,12.2)).toBe(false);
  const a:Warnings={day:"2026-12-13",fetched:det.time,counts:{III:0,IV:0,V:1},regions:{type:"FeatureCollection",features:[{type:"Feature",properties:{id:1,level:"V",name:"A",province:"B"},geometry:{type:"Polygon",coordinates:rings}}]}};
  expect(unpack(pack(a))).toEqual(a);expect(contains(rings,108,13)).toBe(true);
});
it("never proxies arbitrary resources",async()=>{
  expect((await pcccrApi(new Request("https://example.com/api/pcccr/other/2026-01-01"),{} as R2Bucket)).status).toBe(404);
});


import {combine,changedRange,due} from "../src/pcccr.ts";
import {applyWgs} from "../src/pcccr-excel.ts";
it("runs at :05 and :35 only on maintenance",()=>{
 const ticks=Array.from({length:60},(_,m)=>m).filter(m=>due("*/5 * * * *",new Date(Date.UTC(2026,11,13,1,m))));
 expect(ticks).toEqual([5,35]);expect(due("0 */3 * * *",new Date(0))).toBe(false);
});
it("limits the export to newly received minutes and preserves old records",()=>{
 const p=point(),s={time_received:p.time,satellite_name:p.satellite,fire_count:1,group_fire_points:[]};
 expect(changedRange([s],[p])).toBeNull();
 const time="2026-12-13T12:01:00+07:00";
 const n={...s,time_received:time};
 expect(changedRange([s,n],[p])).toEqual({start:Date.parse(time),end:Date.parse(time)+60000});
 expect(combine([p],[p,{...p,key:2,time}])).toHaveLength(2);
 expect(combine([{...p,wgs84:true}],[{...p,lat:20}])[0].lat).toBe(p.lat);
 expect(()=>combine([p],[{...p,time}])).toThrow();
});
it("only adopts unambiguous Excel coordinates",()=>{
 const p=point(),r={...point(),lon:p.lon+.00011};
 expect(applyWgs([p],[r,r])).toBe(1);
 expect(p.wgs84).toBe(true);expect(p.lon).toBe(r.lon);
 const q=point();expect(applyWgs([q],[r,{...r,lon:q.lon}])).toBe(0);
 expect(q.wgs84).toBeUndefined();
});
