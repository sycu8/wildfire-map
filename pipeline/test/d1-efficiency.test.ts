import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { testDb } from "./incidents-helpers.ts";
import { fixturePath } from "./helpers.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { queueExports, recover } from "../src/jobs/recovery.ts";
import type { FireEvent } from "../src/types.ts";

const day = "2026-12-18";
const stamp = day+"T12:00:00Z";
const event:FireEvent = {
  id:"e", start:stamp, end:stamp, centroid:{lat:14,lon:108}, bbox:{west:108,south:14,east:108,north:14},
  detection_count:1, max_frp:3, sum_frp:3, est_area_ha:1, province:"52", detection_ids:["a"],
  cluster_eps_km:1.5, cluster_eps_hours:36,
};
const daily = {event_id:event.id,day,detection_count:1,max_frp:3,sum_frp:3,est_area_ha:1};
const input = {events:[event],daily:[daily],touchedEventIds:["e"],retiredEventIds:[],updatedAt:stamp};
function setup(){
  const {db,sqlite} = testDb();
  for(const file of ["0008_province_daily_stats","0010_public_daily_stats","0019_pipeline_recovery","0036_stac_priority"])
    sqlite.exec(readFileSync(fixturePath("migrations/"+file+".sql"),"utf8"));
  return {db,sqlite,store:new D1FireStore(db)};
}

it("pages through equal timestamps without losing detections at either page boundary",async()=>{
  const {store,sqlite}=setup();
  const add=sqlite.prepare(`INSERT INTO detections(id,satellite,instrument,acq_datetime_utc,lat,lon,lat_e4,lon_e4,confidence,daynight,source,ingested_at)
    VALUES(?,'N','VIIRS',?,14,108,?,1080000,'h','D','test',?)`);
  add.run("old","2026-12-17T03:00:00Z",0,stamp);
  for(let i=1;i<=1001;i++) add.run("id"+i,stamp,i,stamp);
  add.run("late","2026-12-19T01:00:00Z",1002,stamp);
  const ids=await store.detectionIdsSince(stamp);
  expect(ids.size).toBe(1002);
  expect([...ids].slice(-2)).toEqual(["id1001","late"]);
  expect(ids.has("old")).toBe(false);
});

it("skips unchanged writes, preserves inherited coverage and repairs interrupted or changed clusters",async()=>{
  const {store,sqlite}=setup();
  await store.replaceEvents(input);
  const count=()=>sqlite.prepare("SELECT total_changes() n").get()?.n;
  const before=count();
  const updatedAt="2026-12-18T15:00:00Z";
  await store.replaceEvents({...input,events:[{...event,province:null}],updatedAt});
  expect(count()).toBe(before);
  expect(sqlite.prepare("SELECT province,updated_at FROM fire_events").get()).toMatchObject({province:"52",updated_at:stamp});
  sqlite.exec("DELETE FROM event_detections");
  await store.replaceEvents({...input,updatedAt});
  expect(sqlite.prepare("SELECT detection_id FROM event_detections").get()?.detection_id).toBe("a");
  await store.replaceEvents({...input,daily:[{...daily,public_detection_count:1}],updatedAt});
  expect(sqlite.prepare("SELECT public_detection_count FROM event_daily_stats").get()?.public_detection_count).toBe(1);
  await store.replaceEvents({...input,events:[{...event,province:"11",detection_ids:["b"]}],updatedAt});
  expect(sqlite.prepare("SELECT detection_id FROM event_detections").all()).toEqual([{detection_id:"b"}]);
  expect(sqlite.prepare("SELECT province FROM fire_events").get()?.province).toBe("11");
  await store.replaceEvents({...input,events:[event,{...event,id:"e2",detection_ids:["b"]}],updatedAt});
  expect(sqlite.prepare("SELECT count(*) n FROM fire_events").get()?.n).toBe(2);
  await store.replaceEvents({...input,events:[{...event,detection_ids:["a","b"],detection_count:2}],
    touchedEventIds:["e","e2"],retiredEventIds:["e2"],updatedAt});
  expect(sqlite.prepare("SELECT id FROM fire_events").all()).toEqual([{id:"e"}]);
  expect(sqlite.prepare("SELECT distinct event_id FROM event_detections").all()).toEqual([{event_id:"e"}]);
  expect((await store.listEventsMissingImagery(8)).map(e=>e.id)).toEqual(["e"]);
});

it("coalesces annual work but keeps a new request arriving during upload",async()=>{
  const {store,db,sqlite}=setup();
  await store.replaceEvents(input);
  const complete=vi.fn().mockImplementationOnce(async()=>enqueue("during"));
  const bucket={put:async()=>{},createMultipartUpload:async()=>({uploadPart:async()=>({}),complete,abort:async()=>{}})} as unknown as R2Bucket;
  const enqueue=(key:string)=>queueExports(db,bucket,[event],new Map(),key);
  const pending=()=>sqlite.prepare("SELECT id FROM refresh_tasks WHERE kind='year'").all();
  await enqueue("one");
  await enqueue("two");
  expect(pending()).toHaveLength(1);
  sqlite.exec("UPDATE refresh_tasks SET available_at='2099' WHERE kind='details'");
  await recover(db,bucket,async()=>{},5);
  expect(pending()).toHaveLength(1);
  sqlite.exec("UPDATE refresh_tasks SET available_at='2099' WHERE kind='details'");
  await recover(db,bucket,async()=>{},5);
  expect(complete).toHaveBeenCalledTimes(2);
  expect(pending()).toHaveLength(0);
});
