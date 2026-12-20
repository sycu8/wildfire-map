import { log } from "../log.ts";
import { D1FireStore } from "../store/d1.ts";
import { r2Keys } from "../export/keys.ts";
import { eventsToGeoJson, eventDetailGeoJson } from "../export/geojson.ts";
import type { Detection, FireEvent } from "../types.ts";

type Task = {id:string; kind:string; payload:string; cursor:number; attempts:number};
export const MAINTENANCE = "*/5 * * * *";

export function filterPending(db:D1Database, stamp:string, done:boolean) {
  const stmt = done ? db.prepare("DELETE FROM refresh_tasks WHERE id=?").bind("filter:"+stamp)
    : db.prepare("INSERT OR IGNORE INTO refresh_tasks(id,kind,payload,available_at) VALUES (?,'filter',?,datetime('now','+16 minutes'))").bind("filter:"+stamp,stamp);
  return stmt.run().then(()=>{});
}

export async function queueExports(db:D1Database, bucket:R2Bucket, events:FireEvent[], members:Map<string,Detection[]>, stamp:string) {
  if(!events.length) return;
  const key="pending/exports/"+stamp+".json";
  const years=new Set(events.flatMap(e=>[e.start.slice(0,4),e.end.slice(0,4)]));
  await bucket.put(key,JSON.stringify(events.map(e=>[e.id,eventDetailGeoJson(e,members.get(e.id)??[])])));
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO refresh_tasks(id,kind,payload) VALUES (?,'details',?)").bind(key,key),
    ...[...years].map(year=>db.prepare(`INSERT INTO refresh_tasks(id,kind,payload) VALUES (?,'year',?)
      ON CONFLICT(id) DO UPDATE SET cursor=refresh_tasks.cursor+1`).bind("year:"+year,year))
  ]);
}

// Use an ordered cursor and fixed-size multipart writes. A failed run leaves
// the previous complete annual object visible, never a partial collection.
export async function publishYear(store:D1FireStore, bucket:R2Bucket, year:number, partSize=5*1024*1024) {
  const upload=await bucket.createMultipartUpload(r2Keys.yearEvents(year),{httpMetadata:{contentType:"application/geo+json"}});
  const parts:R2UploadedPart[]=[];
  const enc=new TextEncoder();
  const part=new Uint8Array(partSize);
  let used=0;
  const append=async (text:string)=>{
    const bytes=enc.encode(text);
    for(let i=0;i<bytes.length;){
      const n=Math.min(partSize-used,bytes.length-i);
      part.set(bytes.subarray(i,i+n),used);
      i+=n;used+=n;
      if(used===partSize){parts.push(await upload.uploadPart(parts.length+1,part.slice()));used=0;}
    }
  };
  try {
    let last:FireEvent|undefined;
    await append('{"type":"FeatureCollection","features":[');
    for(;;){
      const page:FireEvent[]=await store.listEventsOverlappingYear(year,last,800);
      if(!page.length)break;
      const features=eventsToGeoJson(page).features;
      await append((last?",":"")+features.map(x=>JSON.stringify(x)).join(","));
      last=page[page.length-1];
      if(page.length<800)break;
    }
    if(!last)throw Error("empty annual export");
    await append("]}");
    if(used)parts.push(await upload.uploadPart(parts.length+1,part.slice(0,used)));
    await upload.complete(parts);
  } catch(e){await upload.abort().catch(()=>{});throw e;}
}

// A D1 cluster can be unchanged while its R2 file is missing after a failed
// export. Compare the actual stored JSON, including all member properties.
async function publishDetail(bucket:R2Bucket, id:string, data:unknown):Promise<boolean> {
  const key = r2Keys.event(id);
  const body = JSON.stringify(data);
  const current = await bucket.get(key);
  if (current) {
    const type = current.httpMetadata?.contentType?.split(";")[0].trim().toLowerCase();
    if (type === "application/json" && !current.httpMetadata?.contentEncoding) {
      if (await current.text() === body) return false;
    } else {
      await current.body.cancel();
    }
  }
  await bucket.put(key,body,{httpMetadata:{contentType:"application/json"}});
  return true;
}

export async function recover(db:D1Database,bucket:R2Bucket,refresh:(job:string)=>Promise<unknown>,km:number) {
  // Avoid a write on idle ticks. Keep selection and leasing atomic even if
  // another invocation takes the last task between the probe and the claim.
  let task: Task | null;
  try {
    const ready = await db.prepare(
      "SELECT 1 FROM refresh_tasks WHERE available_at <= CURRENT_TIMESTAMP LIMIT 1"
    ).first();
    if (!ready) return;
    task = await db.prepare(`UPDATE refresh_tasks SET attempts=attempts+1,available_at=datetime('now','+16 minutes')
      WHERE id=(SELECT id FROM refresh_tasks WHERE available_at<=CURRENT_TIMESTAMP
      ORDER BY CASE kind WHEN 'refresh' THEN 0 WHEN 'filter' THEN 1 ELSE 2 END,created_at,id LIMIT 1)
      RETURNING *`).first<Task>();
  } catch (error) {
    if (!/D1 DB is overloaded/i.test(String(error))) throw error;
    // Never replay a possibly committed claim. The next tick checks availability
    // again and any unacknowledged lease will expire on its own.
    log("warn", "recovery_deferred", { reason: "d1_overloaded" });
    return;
  }
  if(!task)return;
  const store=new D1FireStore(db);
  try {
    if(task.kind==="filter")await store.recomputeIngestedFilter(task.payload,new Date().toISOString(),km);
    else if(task.kind==="year"){
      await publishYear(store,bucket,Number(task.payload));
      // A new request during multipart upload increments this year's revision.
      // Never erase that request or unlock a newer lease.
      await db.batch([
        db.prepare("DELETE FROM refresh_tasks WHERE id=? AND cursor=? AND attempts=?").bind(task.id,task.cursor,task.attempts),
        db.prepare("UPDATE refresh_tasks SET available_at=CURRENT_TIMESTAMP,last_error=NULL WHERE id=? AND cursor<>? AND attempts=?")
          .bind(task.id,task.cursor,task.attempts),
      ]);
      return;
    }
    else if(task.kind==="refresh")await refresh(task.payload);
    else if(task.kind==="details"){
      const file=await bucket.get(task.payload);
      if(!file)throw Error("missing batch");
      const records=await file.json<[string,unknown][]>();
      const to=Math.min(task.cursor+200,records.length);
      let written=0;
      for(let i=task.cursor;i<to;i+=5) {
        const batch=await Promise.allSettled(records.slice(i,Math.min(to,i+5)).map(([id,data])=>
          publishDetail(bucket,id,data)));
        for(const item of batch){
          if(item.status==="rejected") throw item.reason;
          if(item.value) written++;
        }
        if((i+5)%50===0 && i+5<to)
          await db.prepare("UPDATE refresh_tasks SET cursor=? WHERE id=?").bind(i+5,task.id).run();
      }
      log("info","detail_export",{checked:to-task.cursor,written,unchanged:to-task.cursor-written});
      if(to<records.length){
        await db.prepare("UPDATE refresh_tasks SET cursor=?,attempts=0,available_at=CURRENT_TIMESTAMP WHERE id=?").bind(to,task.id).run();
        return;
      }
    }else throw Error("unknown recovery task");
    await db.prepare("DELETE FROM refresh_tasks WHERE id=?").bind(task.id).run();
    if(task.kind==="details")await bucket.delete(task.payload);
  } catch(e){
    await db.prepare("UPDATE refresh_tasks SET last_error=?,available_at=datetime('now',?) WHERE id=?")
      .bind(task.kind+" failed",task.attempts<3?"+6 minutes":"+1 hour",task.id).run();
    throw e;
  }
}
