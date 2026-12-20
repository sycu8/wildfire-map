import {reportablePcccr} from "../reports/pcccr.ts";
import {yearly} from "./insights.ts";
import { CaseError, response } from "./model.ts";
import {FIELD_CHECK,CATALOG} from "./catalog.ts";
import { IncidentStore } from "./store.ts";
import { PROVINCE_CATALOG } from "../admin/provinces.ts";
export async function publicIncidents(request: Request, db: D1Database,published=false): Promise<Response> {
  try {
    if(request.method!=="GET" && request.method!=="HEAD") return response({error:"method_not_allowed"},405);
    const url=new URL(request.url), store=new IncidentStore(db);
    // Nationwide, like the map feed. The browser never requests a GPS-specific area.
    if(url.pathname==="/api/incidents/reportable"){
      const now=Date.now();
      const since=new Date(now-86400000).toISOString().slice(0,19)+"Z";
      const {results}=await db.prepare(`SELECT d.id, CASE WHEN i.is_public=1 THEN i.id END AS incident
        FROM detections d LEFT JOIN incident_observations o ON o.detection_id=d.id
        LEFT JOIN incidents i ON i.id=o.incident_id
        WHERE d.acq_datetime_utc>=? AND d.province IS NOT NULL
          AND (d.filter_reason IS NULL OR d.filter_reason='') AND d.landcover_class IN (10,95)
          AND (d.near_built_up IS NULL OR d.near_built_up=0)
          AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.observation_id=d.id AND r.state='approved')
          AND NOT EXISTS (SELECT 1 FROM pcccr_observations p JOIN report_pcccr rp ON rp.source_id=p.source_id
            JOIN reports r ON r.id=rp.report_id WHERE p.detection_id=d.id AND r.state='approved')
          AND (i.id IS NULL OR (i.evidence_state IN ('suspected','insufficient')
            AND i.work_status!='closed'
            AND NOT EXISTS (SELECT 1 FROM press_followups f WHERE f.incident_id=i.id AND f.start_day IS NOT NULL)))
        ORDER BY d.acq_datetime_utc DESC,d.id DESC LIMIT 10000`).bind(since).all();
      return response({items:results,pcccr:await reportablePcccr(db,now)});
    }
    if(url.pathname.startsWith("/api/incidents/observation/")){
      const detection=decodeURIComponent(url.pathname.slice("/api/incidents/observation/".length));
      if(!detection||detection.length>160)return response({error:"invalid_id"},400);
      const item=await db.prepare("SELECT i.id,i.evidence_state,i.fire_kind,i.incident_type,i.suggested_type,(SELECT f.start_day FROM press_followups f WHERE f.incident_id=i.id) AS source_day,"+FIELD_CHECK+" FROM incident_observations o JOIN incidents i ON i.id=o.incident_id WHERE o.detection_id=? AND i.is_public=1").bind(detection).first();
      return response({incident:item??null});
    }
    if(url.pathname==="/api/incidents/yearly")return await yearly(db,url.searchParams.get("year")??"");
    if(url.pathname==="/api/incidents/statistics"){
      // One published record per case, counted by start day in Vietnam.
      const counts=await db.prepare(`${CATALOG} SELECT
        count(*) FILTER(WHERE evidence_state='confirmed') verified,
        count(*) FILTER(WHERE evidence_state='confirmed' AND day BETWEEN '2025-01-01' AND '2025-04-17') verified_april,
        count(*) FILTER(WHERE evidence_state='confirmed' AND substr(day,1,4)='2025') verified_2025,
        count(*) FILTER(WHERE layer='source') sourced, count(*) FILTER(WHERE layer='verified') field,
        count(*) FILTER(WHERE layer='source' AND day BETWEEN '2025-01-01' AND '2025-04-17') sourced_april,
        count(*) FILTER(WHERE layer='verified' AND day BETWEEN '2025-01-01' AND '2025-04-17') field_april,
        count(*) FILTER(WHERE layer='source' AND substr(day,1,4)='2025') sourced_2025,
        count(*) FILTER(WHERE layer='verified' AND substr(day,1,4)='2025') field_2025
        FROM catalog WHERE layer IN ('source','verified')`).first();
      return response(counts);
    }
    if(url.pathname==="/api/incidents/options") return response({provinces: PROVINCE_CATALOG.map(p=>({code:p.code,name:p.name_vi}))});
    if(url.pathname==="/api/incidents"){
      const page=await store.list(url.searchParams);
      if(published)for(const c of page.items){c.lat=Math.round(c.lat*100)/100;c.lon=Math.round(c.lon*100)/100}
      return response(page);
    }
    const id=/^\/api\/incidents\/([A-Za-z0-9_-]{1,96})$/.exec(url.pathname)?.[1];
    if(!id) return response({error:"not_found"},404);
    const detail=await store.detail(id);
    if(published && detail){
      // A public case is not permission to disclose its raw linked detections.
      const merged=await db.prepare("SELECT 1 FROM incident_links WHERE from_id=? AND relation='merged_into'").bind(id).first();
      if(merged)return response({error:"not_found"},404);
      return response({...detail,lat:Math.round(detail.lat*100)/100,lon:Math.round(detail.lon*100)/100,observations:[],observations_more:false});
    }
    return detail ? response(detail) : response({error:"not_found"},404);
  } catch(error) {
    return error instanceof CaseError ? response({error:error.code},error.status) : response({error:"incidents_unavailable"},503);
  }
}
