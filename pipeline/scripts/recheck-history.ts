// Read-only replay. Each audit-YYYY.json is Wrangler --json output from snapshotSql.
// SQL patches are emitted for inspection, never sent to a binding by this script.
import {readFileSync, readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";
import assert from "node:assert/strict";
import {classifyDetections,detectionToClassified} from "../src/filter/public.ts";

const scope = "(filter_reason IS NULL OR filter_reason='') AND landcover_class IN (10,95) AND coalesce(near_built_up,0)=0 AND province IS NOT NULL AND lon BETWEEN 102 AND 117.5 AND lat BETWEEN 6.5 AND 23.5";
export function snapshotSql(year:number){
  if(!Number.isInteger(year))throw Error("bad year");
  return `SELECT json_group_array(json_array(id,lat,lon,satellite,acq_datetime_utc,frp,confidence,landcover_class,province,filter_reason,label,type,commune_kind,district_kind)) AS obs
  FROM detections WHERE ${scope.replace("filter_reason=''","filter_reason IN ('','duplicate')")}
  AND acq_datetime_utc>='${year}-01-01T00:00:00Z' AND acq_datetime_utc<'${year+1}-01-01T00:00:00Z'
  GROUP BY substr(acq_datetime_utc,1,10)`;
}
const dir=process.argv[2];
if(dir==="--query"){ console.log(snapshotSql(Number(process.argv[3])));process.exit(0); }
const db=new DatabaseSync(":memory:");
db.exec("CREATE TABLE detections(id TEXT PRIMARY KEY,filter_reason TEXT,label TEXT,landcover_class INTEGER,near_built_up INTEGER,province TEXT,lon REAL,lat REAL); CREATE TABLE incident_observations(detection_id TEXT PRIMARY KEY)");
const insert=db.prepare("INSERT INTO detections VALUES(?,?,?,?,0,?,?,?)");
const files=readdirSync(dir).filter(f=>/^audit-\d{4}\.json$/.test(f)).sort();
assert(files.length);
const heat=new Set<string>();
const rows=files.flatMap(file=>{
 const [snapshot]=JSON.parse(readFileSync(join(dir,file),"utf8"));
 assert(snapshot.success);
 return snapshot.results.flatMap(({obs}:{obs:string})=>JSON.parse(obs).map(([id,lat,lon,satellite,acq_datetime_utc,frp,confidence,landcover_class,province,reason,label,type,commune_kind,district_kind]:any[])=>{
   assert(/^det_[a-zA-Z0-9_-]+$/.test(id));
   insert.run(id,reason,label,landcover_class,province,lon,lat);
   if(!reason && label==="heat")heat.add(id);
   return {...detectionToClassified({id,lat,lon,satellite,acq_datetime_utc,frp,confidence,landcover_class,province,type} as Parameters<typeof detectionToClassified>[0]),commune_kind,district_kind};
 }));
});
// Replay once across year boundaries. Never restore suppressed points or downgrade
// a label based on a partial neighbourhood. Never change a human-linked observation.
const {publicPoints}=classifyDetections(rows);
const ids=publicPoints.filter(p=>p.label==="likely_fire" && heat.has(p.id)).map(p=>p.id);
function patch(before:string,after:string){
 const sql=[];
 for(let i=0;i<ids.length;i+=250){
   const keys=ids.slice(i,i+250).map(id=>"'"+id+"'").join(",");
   sql.push(`UPDATE detections SET label='${after}' WHERE id IN (${keys}) AND label='${before}' AND ${scope} AND NOT EXISTS (SELECT 1 FROM incident_observations o WHERE o.detection_id=detections.id);`);
 }
 return sql.join("\n");
}
const apply=patch("heat","likely_fire"),undo=patch("likely_fire","heat");
const count=()=>Number(db.prepare("SELECT COUNT(*) n FROM detections WHERE label='likely_fire'").get()?.n);
const before=count();
db.exec(apply);db.exec(apply);assert.equal(count(),before+ids.length);
db.exec(undo);assert.equal(count(),before);
writeFileSync(join(dir,"repair.sql"),apply);
writeFileSync(join(dir,"restore.sql"),undo);
console.log({input:rows.length,before,changes:ids.length,after:before+ids.length,giaLai:ids.includes("det_N_20231105T062900Z_141521_1089648")});
