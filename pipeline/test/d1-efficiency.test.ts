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

it("seeks cross-year and current events without rescanning history or losing ties",async()=>{
  const {store,db,sqlite}=setup();
  const add=sqlite.prepare(`INSERT INTO fire_events(id,start,end,centroid_lat,centroid_lon,
    bbox_west,bbox_south,bbox_east,bbox_north,detection_count,sum_frp,est_area_ha,
    cluster_eps_km,cluster_eps_hours,updated_at) VALUES(?,?,?,14,108,108,14,108,14,1,3,1,1,36,?)`);
  const jan="2026-01-01T00:00:00Z";
  const dec="2025-12-31T23:59:59Z";
  const next="2027-01-01T00:00:00Z";
  for (const [id,start,end] of [
    ["old",dec,dec],["spans","2024-12-30T06:00:00Z",next],["before",dec,jan],
    ["also",dec,stamp],["start",jan,stamp],["tie",jan,jan],["late",stamp,next],
    ["future",next,next],["fractional","2026-01-01T00:00:00.000Z",stamp],
  ]) add.run(id,start,end,stamp);
  const expected=sqlite.prepare(`SELECT id FROM fire_events WHERE start < ? AND end >= ?
      ORDER BY start,id`).all(next,jan).map(r=>r.id);
  expect((await store.listEventsOverlappingYear(2026)).map(e=>e.id)).toEqual(expected);
  sqlite.exec(readFileSync(fixturePath("migrations/0035_news_event_window.sql"),"utf8"));
  sqlite.exec(readFileSync(fixturePath("migrations/0037_fire_export_carry.sql"),"utf8"));
  const spy=vi.spyOn(db,"prepare");
  const ids:string[]=[];
  let after:FireEvent|undefined;
  for(let i=0;i<=expected.length;i++){
    const page:FireEvent[]=await store.listEventsOverlappingYear(2026,after,2);
    if(!page.length)break;
    ids.push(...page.map(e=>e.id));
    after=page.at(-1);
  }
  expect(ids).toEqual(expected);
  expect(await store.listEventsOverlappingYear(2028)).toEqual([]);
  const plan=(i:number)=>sqlite.prepare("EXPLAIN QUERY PLAN "+spy.mock.calls[i][0])
    .all().map(r=>r.detail).join(" ");
  expect(plan(0)).toContain("fire_export_carry");
  expect(plan(0)).toContain("fire_export_order");
  expect(plan(0)).not.toMatch(/TEMP B-TREE|SCAN fire_events/);
  expect(plan(2)).not.toContain("fire_export_carry");
});

function detailBatch(n:number){
  const {db,sqlite}=setup();
  const key="pending/exports/test.json";
  const rows=Array.from({length:n},(_,i)=>["e"+i,{id:i,name:"Điểm "+i}]);
  sqlite.prepare("INSERT INTO refresh_tasks(id,kind,payload) VALUES (?,'details',?)").run(key,key);
  const file=(i:number)=>"fires/geojson/events/e"+i+".geojson";
  const files=new Map(rows.map((r,i)=>[file(i),JSON.stringify(r[1])]));
  const get=vi.fn(async (path:string)=>{
    if(path===key)return {json:async()=>rows};
    const value=files.get(path);
    return value===undefined?null:{text:async()=>value,httpMetadata:{contentType:"application/json; charset=utf-8"}};
  });
  const put=vi.fn(async(path:string,value:string)=>{files.set(path,value)});
  const remove=vi.fn();
  const bucket={get,put,delete:remove} as unknown as R2Bucket;
  const run=()=>recover(db,bucket,async()=>{},5);
  return {sqlite,files,file,put,get,remove,run,key};
}

it("reads each detail once and writes only missing or different content across ticks",async()=>{
  const {sqlite,files,file,put,get,remove,run,key}=detailBatch(201);
  files.delete(file(2));
  files.set(file(4),'{"id":4,"name":"outdated"}');
  files.delete(file(200));
  await run();
  expect(put).toHaveBeenCalledTimes(2);
  expect(files.get(file(4))).toBe('{"id":4,"name":"Điểm 4"}');
  expect(sqlite.prepare("SELECT cursor FROM refresh_tasks").get()?.cursor).toBe(200);
  expect(remove).not.toHaveBeenCalled();
  await run();
  expect(put).toHaveBeenCalledTimes(3);
  expect(get).toHaveBeenCalledTimes(203);
  expect(remove).toHaveBeenCalledWith(key);
  expect(sqlite.prepare("SELECT count(*) n FROM refresh_tasks").get()?.n).toBe(0);
});

it("resumes after a read failure and skips an object already written by the failed group",async()=>{
  const {sqlite,files,file,put,get,remove,run}=detailBatch(3);
  files.delete(file(0));
  files.delete(file(1));
  get.mockResolvedValueOnce({json:async()=>[["e0",{id:0,name:"Điểm 0"}],["e1",{id:1,name:"Điểm 1"}],["e2",{id:2,name:"Điểm 2"}]]})
    .mockRejectedValueOnce(new Error("read interrupted"));
  await expect(run()).rejects.toThrow("read interrupted");
  expect(remove).not.toHaveBeenCalled();
  expect(sqlite.prepare("SELECT cursor FROM refresh_tasks").get()?.cursor).toBe(0);
  expect(put).toHaveBeenCalledTimes(1);
  sqlite.exec("UPDATE refresh_tasks SET available_at=CURRENT_TIMESTAMP");
  await run();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledTimes(2);
  expect(files.get(file(0))).toBe('{"id":0,"name":"Điểm 0"}');
});
