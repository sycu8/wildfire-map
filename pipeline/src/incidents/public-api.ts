import { CaseError, response } from "./model.ts";
import { IncidentStore } from "./store.ts";
import { PROVINCE_CATALOG } from "../admin/provinces.ts";
export async function publicIncidents(request: Request, db: D1Database): Promise<Response> {
  try {
    if(request.method!=="GET" && request.method!=="HEAD") return response({error:"method_not_allowed"},405);
    const url=new URL(request.url), store=new IncidentStore(db);
    if(url.pathname.startsWith("/api/incidents/observation/")){
      const detection=decodeURIComponent(url.pathname.slice("/api/incidents/observation/".length));
      if(!detection||detection.length>160)return response({error:"invalid_id"},400);
      const item=await db.prepare("SELECT i.id,i.evidence_state,i.fire_kind,i.incident_type,i.suggested_type FROM incident_observations o JOIN incidents i ON i.id=o.incident_id WHERE o.detection_id=? AND i.is_public=1").bind(detection).first();
      return response({incident:item??null});
    }
    if(url.pathname==="/api/incidents/statistics"){
      // One published record per case, counted by start day in Vietnam.
      const counts=await db.prepare(`SELECT count(*) verified,
        count(*) FILTER (WHERE date(observed_from,'+7 hours') BETWEEN '2025-01-01' AND '2025-04-17') verified_april,
        count(*) FILTER (WHERE date(observed_from,'+7 hours') BETWEEN '2025-01-01' AND '2025-12-31') verified_2025
        FROM incidents WHERE is_public=1 AND evidence_state='confirmed' AND fire_kind='forest'
        AND NOT EXISTS(SELECT 1 FROM incident_links k WHERE k.from_id=incidents.id AND k.relation='merged_into')`).first();
      return response(counts);
    }
    if(url.pathname==="/api/incidents/options") return response({provinces: PROVINCE_CATALOG.map(p=>({code:p.code,name:p.name_vi}))});
    if(url.pathname==="/api/incidents") return response(await store.list(url.searchParams));
    const id=/^\/api\/incidents\/([A-Za-z0-9_-]{1,96})$/.exec(url.pathname)?.[1];
    if(!id) return response({error:"not_found"},404);
    const detail=await store.detail(id);
    return detail ? response(detail) : response({error:"not_found"},404);
  } catch(error) {
    return error instanceof CaseError ? response({error:error.code},error.status) : response({error:"incidents_unavailable"},503);
  }
}
