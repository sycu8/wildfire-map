import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fixturePath } from "./helpers.ts";
import type { Actor } from "../src/ops/permissions.ts";
export function testDb() {
  const sqlite=new DatabaseSync(":memory:");sqlite.exec("PRAGMA foreign_keys=ON");
  for(const name of ["0001_init.sql","0002_landcover.sql","0003_province.sql","0009_filter_reason.sql","0011_verified_fires.sql","0016_incident_cases.sql","0017_community_reports.sql","0018_area_subscriptions.sql","0020_follow_push.sql","0025_observation_review.sql","0026_report_observation.sql","0027_review_notifications.sql","0028_press_review.sql","0029_pcccr.sql","0030_review_insights.sql","0031_press_followups.sql","0032_pcccr_reports.sql"])sqlite.exec(readFileSync(fixturePath("migrations/"+name),"utf8"));
  function statement(sql:string,args:unknown[]=[]):D1PreparedStatement {
    const values: unknown[] = [];
    const query = sql.replace(/\?(\d+)/g, (_,n) => { values.push(args[Number(n)-1]); return "?"; });
    const rows=()=>sqlite.prepare(query).all(...(values.length ? values : args) as never[]);
    return {bind:(...values:unknown[])=>statement(sql,values),
      all:async()=>({success:true,results:rows(),meta:{}}),
      first:async(column?:string)=>{const row=rows()[0] as Record<string,unknown>|undefined;return column?row?.[column]??null:row??null;},
      run:async()=>{sqlite.prepare(query).run(...(values.length ? values : args) as never[]);return {success:true,results:[],meta:{changes:Number(sqlite.prepare("SELECT changes() AS n").get()?.n)}};},
      raw:async()=>rows().map(row=>Object.values(row)),
    } as unknown as D1PreparedStatement;
  }
  const db={prepare:statement,batch:async(statements:D1PreparedStatement[])=>{
    sqlite.exec("BEGIN");try{const results=[];for(const stmt of statements)results.push(await stmt.all());sqlite.exec("COMMIT");return results;}
    catch(error){sqlite.exec("ROLLBACK");throw error;}
  }} as unknown as D1Database;
  return {db,sqlite};
}
export const reviewer:Actor={email:"reviewer@example.test",memberships:[{email:"reviewer@example.test",province_code:"52",role:"reviewer",unit:"Đơn vị thử nghiệm Gia Lai"}]};
export function seed(sqlite:DatabaseSync,id="case-a",province="52",publicFlag=1) {
  sqlite.prepare("INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,version,is_public,created_at,updated_at) VALUES(?,?,?,14,108,'2026-12-01T00:00:00.000Z','2026-12-01T01:00:00.000Z',1,?,'2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')").run(id,id,province,publicFlag);
}
export function detection(sqlite:DatabaseSync,id:string,incident:string) {
  sqlite.prepare("INSERT INTO detections(id,satellite,instrument,acq_datetime_utc,lat,lon,lat_e4,lon_e4,confidence,daynight,source,ingested_at,province) VALUES(?,'N','VIIRS','2026-12-01T00:00:00.000Z',14,108,?,?, 'h','D','test','2026-12-01T00:00:00.000Z','52')").run(id,id.length,id.charCodeAt(0));
  sqlite.prepare("INSERT INTO incident_observations(detection_id,incident_id) VALUES(?,?)").run(id,incident);
}
