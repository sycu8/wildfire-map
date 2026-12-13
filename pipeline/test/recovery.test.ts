import {expect,it} from "vitest";
import {publishYear} from "../src/jobs/recovery.ts";
import {pipelineRunOutcome} from "../src/store/runs.ts";
import type {D1FireStore} from "../src/store/d1.ts";


it("publishes a complete annual GeoJSON across page and multipart boundaries",async()=>{
 const data=Array.from({length:805},(_,i)=>({id:"đ"+i,centroid:{lat:14,lon:108},bbox:{},sum_frp:0,est_area_ha:0}));
 const parts:Uint8Array[]=[];
 let done=false;
 const bucket={createMultipartUpload:async()=>({
   uploadPart:async (_:number,bytes:Uint8Array)=>{parts.push(bytes);return {};},
   complete:async()=>{done=true;},abort:async()=>{}
 })};
 const store={listEventsOverlappingYear:async (_:number,cursor:unknown)=>cursor?data.slice(800):data.slice(0,800)};
 await publishYear(store as unknown as D1FireStore,bucket as unknown as R2Bucket,2026,4096);
 expect(done).toBe(true);
 expect(JSON.parse(await new Blob(parts).text()).features.map((f:{id:string})=>f.id)).toEqual(data.map(e=>e.id));
 expect(pipelineRunOutcome({cells:0,reason:"upstream_empty"}).status).toBe("failed");
});
