import { validIncidentType, CASE_ID, CaseError, EVIDENCE_STATES, date, type IncidentDetail, type IncidentSummary, type PublicEvidence, type PublicAction } from "./model.ts";
import {CATALOG,FIELD_CHECK} from "./catalog.ts";
const FIELDS = "i.id,i.title,i.province_code,i.lat,i.lon,i.observed_from,i.observed_to,i.evidence_state,i.fire_kind,i.incident_type,i.suggested_type,i.work_status,i.version,i.updated_at,(SELECT f.start_day FROM press_followups f WHERE f.incident_id=i.id) AS source_day,"+FIELD_CHECK;
const COUNT = "(SELECT COUNT(*) FROM incident_observations o WHERE o.incident_id=i.id) AS observation_count";
export class IncidentStore {
  constructor(public db: D1Database) {}
  async list(params: URLSearchParams, allowed?: string[]) {
    const where = [allowed ? "1=1" : "i.is_public=1"]; const args: (string|number)[] = [];
    if (allowed) { if (!allowed.length) return {items:[],next_cursor:null}; where.push("i.province_code IN ("+allowed.map(()=>"?").join(",")+")"); args.push(...allowed); }
    const province=params.get("province"); if(province) { if(!/^\d{2}$/.test(province)) throw new CaseError(400,"invalid_province"); where.push("i.province_code=?"); args.push(province); }
    const type=params.get("incident_type");
    if(type){if(!validIncidentType(type))throw new CaseError(400,"invalid_type");where.push("i.incident_type=?");args.push(type);}
    where.push("NOT EXISTS(SELECT 1 FROM incident_links l WHERE l.from_id=i.id AND l.relation='merged_into')");
    const layer=params.get("layer");
    if(layer){
      if(!["suspected","source","verified"].includes(layer)||allowed)throw new CaseError(400,"invalid_layer");
      where.push("i.id IN ("+CATALOG+" SELECT id FROM catalog WHERE layer=?)");args.push(layer);
    }
    const state=params.get("state"); if(state) { if(!(EVIDENCE_STATES as readonly string[]).includes(state)) throw new CaseError(400,"invalid_state"); where.push("i.evidence_state=?");args.push(state); }
    if(params.has("from")&&params.has("to")&&date(params.get("from"))>date(params.get("to")))throw new CaseError(400,"invalid_date_range");
    if(params.has("from")) {where.push("i.observed_to>=?"); args.push(date(params.get("from"))); }
    if(params.has("to")) {where.push("i.observed_from<=?");args.push(date(params.get("to"))); }
    const cursor=params.get("cursor"); if(cursor) {
      const parts=cursor.split("|"); if(parts.length!==2 || !CASE_ID.test(parts[1])) throw new CaseError(400,"invalid_cursor");
      const stamp=date(parts[0]); where.push("(i.updated_at<? OR (i.updated_at=? AND i.id<?))");args.push(stamp,stamp,parts[1]);
    }
    const limit=Number(params.get("limit")??50); if(!Number.isInteger(limit)||limit<1||limit>100) throw new CaseError(400,"invalid_limit");
    const {results}=await this.db.prepare("SELECT "+FIELDS+","+COUNT+" FROM incidents i WHERE "+where.join(" AND ")+" ORDER BY i.updated_at DESC,i.id DESC LIMIT ?").bind(...args,limit+1).all<IncidentSummary>();
    const items=results.slice(0,limit), last=items.at(-1);
    return {items,next_cursor:results.length>limit&&last ? last.updated_at+"|"+last.id:null};
  }
  async detail(id: string, internal=false): Promise<IncidentDetail|null> {
    if(!CASE_ID.test(id)) throw new CaseError(400,"invalid_id");
    const item=await this.db.prepare("SELECT "+FIELDS+","+COUNT+" FROM incidents i WHERE i.id=?"+(internal?"":" AND i.is_public=1")).bind(id).first<IncidentSummary>();
    if(!item) return null;
    const [evidence,history,links,observations]=await Promise.all([
      this.db.prepare("SELECT id,kind,title,url,observed_at,(SELECT area_ha FROM incident_impacts a WHERE a.incident_id=incident_evidence.incident_id AND a.evidence_id=incident_evidence.id) area_ha FROM incident_evidence WHERE incident_id=?"+(internal?"":" AND public=1")+" ORDER BY created_at DESC LIMIT 100").bind(id).all<PublicEvidence>(),
      this.db.prepare("SELECT id,action,public_summary AS summary,unit,created_at FROM incident_actions WHERE incident_id=? AND public_summary IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 100").bind(id).all<PublicAction>(),
      this.db.prepare("SELECT l.to_id AS incident_id,l.relation FROM incident_links l JOIN incidents i ON i.id=l.to_id WHERE l.from_id=?"+(internal?"":" AND i.is_public=1")).bind(id).all<{incident_id:string;relation:string}>(),
      this.db.prepare("SELECT d.id,d.lat,d.lon,d.acq_datetime_utc AS time,d.satellite,d.frp FROM incident_observations o JOIN detections d ON d.id=o.detection_id WHERE o.incident_id=? ORDER BY d.acq_datetime_utc DESC LIMIT 101").bind(id).all<IncidentDetail["observations"][number]>(),
    ]);
    return {...item,evidence:evidence.results,history:history.results,links:links.results,observations:observations.results.slice(0,100),observations_more:observations.results.length>100};
  }
}
