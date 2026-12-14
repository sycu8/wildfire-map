import {effectiveMatch} from "../store/forest.ts";
import {vnDay,type CrossPoint} from "../../../shared/pcccr.ts";
import {PROVINCE_CATALOG} from "../admin/provinces.ts";

export const isHotspotReport = (alias:string) =>
  `(${alias}.observation_id IS NOT NULL OR EXISTS (SELECT 1 FROM report_pcccr pc WHERE pc.report_id=${alias}.id))`;

export function sourceKey(value:string){
  const id=Number(value);
  return Number.isSafeInteger(id)&&id>0&&String(id)===value?id:null;
}

// The archive only contains forest passes resolved to a single image session.
// PCCCR independently establishes forest coverage. A linked FIRMS land-cover
// or urban exclusion only changes priority. Human decisions still take precedence.
export async function reportablePcccr(db:D1Database,now:number,source?:number){
  const since=now-86400000;
  const utc=(t:number)=>new Date(t).toISOString().slice(0,19)+"Z";
  const rows=await db.prepare(`SELECT p.source_id AS key,p.lat,p.lon,p.satellite,p.province,p.acquired_utc AS time,
        p.wgs84,coalesce(p.detection_id,d.id) AS match, CASE WHEN i.is_public=1 THEN i.id END AS incident,
        d.filter_reason IN ('near_built_up','urban','urban_unit') AS nearBuilt
    FROM pcccr_observations p
    LEFT JOIN detections d ON d.id=${effectiveMatch}
    LEFT JOIN incident_observations o ON o.detection_id=coalesce(p.detection_id,d.id)
    LEFT JOIN incidents i ON i.id=o.incident_id
    WHERE p.day BETWEEN ? AND ? AND p.acquired_utc BETWEEN ? AND ?
    ${source===undefined?"":"AND p.source_id=?"}
    AND (i.id IS NULL OR (i.evidence_state IN ('suspected','insufficient') AND i.work_status!='closed'
       AND NOT EXISTS (SELECT 1 FROM press_followups f WHERE f.incident_id=i.id AND f.start_day IS NOT NULL)))
    AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.observation_id=coalesce(p.detection_id,d.id) AND r.state='approved')
    AND NOT EXISTS (SELECT 1 FROM report_pcccr rp JOIN reports r ON r.id=rp.report_id
      WHERE rp.source_id=p.source_id AND r.state='approved')
    ORDER BY p.acquired_utc DESC LIMIT 10000`)
    .bind(vnDay(since),vnDay(now),utc(since),utc(now),...(source===undefined?[]:[source]))
    .all<Omit<CrossPoint,"wgs84"|"match">&{wgs84:number;match:string|null}>();
  return rows.results.filter(p=>sourceKey(String(p.key))&&PROVINCE_CATALOG.some(a=>a.code===p.province))
    .map(p=>({...p,match:p.match??undefined,incident:p.incident??undefined,nearBuilt:!!p.nearBuilt,wgs84:!!p.wgs84}));
}
