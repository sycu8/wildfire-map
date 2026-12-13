import {vnDay,type PassDay,type CrossPoint} from "../../shared/pcccr.ts";

export function values(day:string,items:CrossPoint[]){
  return items.map(p=>{
    const date=new Date(p.time);
    if(vnDay(+date)!==day||p.alternatives||!Number.isSafeInteger(p.key)||!p.province||!p.satellite)throw Error("Invalid PCCCR observation");
    return [p.key,day,date.toISOString().replace(".000Z","Z"),p.satellite,p.province,p.lat,p.lon,p.wgs84?1:0,p.match??null];
  });
}
export const upsert=`INSERT INTO pcccr_observations
(source_id,day,acquired_utc,satellite,province,lat,lon,wgs84,detection_id)
SELECT value->>0,value->>1,value->>2,value->>3,value->>4,value->>5,value->>6,value->>7,value->>8
FROM json_each(?) WHERE 1
ON CONFLICT(source_id) DO UPDATE SET
  province=excluded.province,lat=excluded.lat,lon=excluded.lon,wgs84=excluded.wgs84,
  detection_id=coalesce(excluded.detection_id,pcccr_observations.detection_id),updated_at=CURRENT_TIMESTAMP
WHERE excluded.acquired_utc=pcccr_observations.acquired_utc AND excluded.satellite=pcccr_observations.satellite
AND excluded.wgs84>=pcccr_observations.wgs84 AND (
  excluded.wgs84>pcccr_observations.wgs84 OR excluded.lat!=pcccr_observations.lat OR excluded.lon!=pcccr_observations.lon
  OR excluded.province!=pcccr_observations.province
  OR (excluded.detection_id IS NOT NULL AND pcccr_observations.detection_id IS NOT excluded.detection_id))`;
export async function archive(db:D1Database,d:PassDay,changed:CrossPoint[]){
  for(let i=0;i<changed.length;i+=150){
    await db.prepare(upsert).bind(JSON.stringify(values(d.day,changed.slice(i,i+150)))).run();
  }
}
