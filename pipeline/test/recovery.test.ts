import {expect,it,vi} from "vitest";
import {recover,publishYear} from "../src/jobs/recovery.ts";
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

it("skips idle writes and never replays an overloaded claim", async () => {
  const first = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ready:1})
    .mockRejectedValueOnce(new Error("D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window."))
    .mockRejectedValueOnce(new Error("D1_ERROR: missing table"));
  const prepare = vi.fn(() => ({first}));
  const refresh = vi.fn();
  const run = () => recover({prepare} as unknown as D1Database, {} as R2Bucket, refresh, 5);
  const warn = vi.spyOn(console,"warn").mockImplementation(() => {});
  try {
    await run();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith(expect.stringMatching(/^SELECT 1 FROM refresh_tasks/));
    await run();
    expect(prepare).toHaveBeenCalledTimes(3);
    expect(prepare).toHaveBeenLastCalledWith(expect.stringMatching(/^UPDATE refresh_tasks/));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("recovery_deferred"));
    expect(refresh).not.toHaveBeenCalled();
    await expect(run()).rejects.toThrow("missing table");
  } finally {
    warn.mockRestore();
  }
});
