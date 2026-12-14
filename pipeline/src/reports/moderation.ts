import {effectiveMatch} from "../store/forest.ts";
import {isHotspotReport} from "./pcccr.ts";
import {body,CaseError,response,text} from "../incidents/model.ts";
import {actionStatement,digest,requestId,type CaseRow} from "../incidents/actions.ts";
import {requireRole,scopes,type Actor} from "../ops/permissions.ts";
import type {ReportEnv} from "./api.ts";
interface Report {observation_id:string|null;reported_type:string;id:string;province_code:string;lat:number;lon:number;observed_at:string;description:string;state:string;incident_id:string|null;version:number}
export async function reportOps(request:Request,env:ReportEnv,actor:Actor):Promise<Response|null>{
  const url=new URL(request.url),match=/^\/api\/ops\/reports(?:\/([a-f0-9-]{36})(?:\/media\/([a-f0-9-]{36}))?)?$/.exec(url.pathname);
  if(!match)return null;
  const id=match[1],mediaId=match[2];
  if(!id&&request.method==="GET"){
    const scope=url.searchParams.get("province")??scopes(actor)[0];requireRole(actor,scope,["reviewer"]);
    const state=url.searchParams.get("state"),offset=Number(url.searchParams.get("offset")??0);
    if(!Number.isSafeInteger(offset)||offset<0||state&&!["pending","approved","withdrawn","rejected"].includes(state))throw new CaseError(400,"invalid_filter");
    const hotspots=url.searchParams.get("hotspots")==="1"?" AND "+isHotspotReport("reports"):"";
    const reportId=url.searchParams.get("report");
    if(reportId&&!/^[a-f0-9-]{36}$/.test(reportId))throw new CaseError(400,"invalid_filter");
    const rows=await env.DB.prepare("SELECT id,province_code,lat,lon,observed_at,description,state,incident_id,observation_id,reported_type,version,created_at FROM reports WHERE province_code=? AND (? IS NULL OR state=?)"+hotspots+" AND (? IS NULL OR id=?) ORDER BY created_at DESC,id LIMIT 51 OFFSET ?").bind(scope,state,state,reportId,reportId,offset).all();
    return response({items:rows.results.slice(0,50),more:rows.results.length>50});
  }
  const report=await env.DB.prepare("SELECT id,province_code,lat,lon,observed_at,description,state,incident_id,observation_id,reported_type,version FROM reports WHERE id=?").bind(id).first<Report>();
  if(!report)throw new CaseError(404,"not_found");requireRole(actor,report.province_code,["reviewer"]);
  const pc=report.observation_id?null:await env.DB.prepare(`SELECT p.source_id,p.acquired_utc AS time,p.satellite,
    d.id AS detection_id,o.incident_id AS matched_incident,
    (SELECT r.incident_id FROM report_pcccr other JOIN reports r ON r.id=other.report_id
     WHERE other.source_id=p.source_id AND r.province_code=? AND r.state='approved' LIMIT 1) AS prior_incident
    FROM report_pcccr rp JOIN pcccr_observations p ON p.source_id=rp.source_id
    LEFT JOIN detections d ON d.id=${effectiveMatch} AND d.province=?
    LEFT JOIN incident_observations o ON o.detection_id=d.id WHERE rp.report_id=?`)
    .bind(report.province_code,report.province_code,id)
    .first<{source_id:number;time:string;satellite:string;detection_id:string|null;matched_incident:string|null;prior_incident:string|null}>();
  const detection=report.observation_id??pc?.detection_id;
  const point=pc?{time:pc.time,incident_id:pc.matched_incident??pc.prior_incident}:report.observation_id?await env.DB.prepare(`SELECT d.acq_datetime_utc AS time,o.incident_id
    FROM detections d LEFT JOIN incident_observations o ON o.detection_id=d.id
    WHERE d.id=? AND d.province=?`).bind(report.observation_id,report.province_code).first<{time:string;incident_id:string|null}>():null;
  if(request.method==="GET"){
    if(mediaId){
      const media=await env.DB.prepare("SELECT clean_key FROM report_media WHERE id=? AND report_id=?").bind(mediaId,id).first<{clean_key:string}>();
      const object=media&&env.REPORT_MEDIA?await env.REPORT_MEDIA.get(media.clean_key):null;
      if(!object)throw new CaseError(404,"not_found");
      return new Response(object.body,{headers:{"Content-Type":"image/jpeg","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    }
    const photos=await env.DB.prepare("SELECT id,width,height FROM report_media WHERE report_id=?").bind(id).all();
    const nearby=await env.DB.prepare("SELECT id,observed_at,state FROM reports WHERE province_code=? AND id<>? AND ABS(lat-?)<0.02 AND ABS(lon-?)<0.02 AND ABS(julianday(observed_at)-julianday(?))<=2 ORDER BY created_at DESC LIMIT 10").bind(report.province_code,id,report.lat,report.lon,report.observed_at).all();
    return response({...report,pcccr_id:pc?.source_id,pcccr_satellite:pc?.satellite,observation_incident:point?.incident_id??null,observation_time:point?.time??null,media:photos.results,possible_duplicates:nearby.results});
  }
  if(request.method!=="POST"||mediaId)throw new CaseError(405,"method_not_allowed");
  const input=await body(request),req=requestId(input),action=text(input.action,16),reason=text(input.reason,2000);
  const payloadHash=await digest(input);
  const previous=await env.DB.prepare("SELECT payload_hash,outcome_json FROM report_actions WHERE actor_id=? AND request_id=?").bind(actor.email,req).first<{payload_hash:string;outcome_json:string}>();
  if(previous){if(previous.payload_hash!==payloadHash)throw new CaseError(409,"request_reused");return response(JSON.parse(previous.outcome_json));}
  if(!["approve","reject","withdraw"].includes(action))throw new CaseError(400,"invalid_action");
  if(input.version!==report.version)throw new CaseError(409,"report_conflict");
  if(action==="withdraw"&&report.state!=="approved"||action==="approve"&&report.state==="approved")throw new CaseError(409,"report_conflict");
  const now=new Date().toISOString(),statements:D1PreparedStatement[]=[];
  const state=action==="approve"?"approved":action==="reject"?"rejected":"withdrawn";
  if(action==="reject"&&report.state==="approved")throw new CaseError(409,"use_withdraw");
  let incidentId=report.incident_id,publicDescription:string|null=null;
  if(action==="approve"){
    if(input.privacy_reviewed!==true)throw new CaseError(400,"privacy_review_required");
    publicDescription=text(input.public_description,2000);
    let row:CaseRow;
    const targetId=input.incident_id||report.incident_id;
    if((report.observation_id||pc?.matched_incident||pc?.prior_incident)&&(!point||point.incident_id!== (targetId||null)))throw new CaseError(409,"observation_conflict");
    if(report.incident_id&&targetId!==report.incident_id)throw new CaseError(409,"report_already_linked");
    if(targetId){
      const existing=await env.DB.prepare("SELECT * FROM incidents WHERE id=?").bind(text(targetId,96)).first<CaseRow>();
      if(!existing)throw new CaseError(404,"incident_not_found");row=existing;
      requireRole(actor,row.province_code,["reviewer"]);
      if(row.province_code!==report.province_code)throw new CaseError(400,"different_province");
      if(input.incident_version!==row.version)throw new CaseError(409,"incident_conflict");
    }else{
      const newId=crypto.randomUUID();
      row={id:newId,title:text(input.title,180),province_code:report.province_code,lat:report.lat,lon:report.lon,observed_from:point?.time??report.observed_at,observed_to:point?.time??report.observed_at,evidence_state:"suspected",fire_kind:"unknown",work_status:"unassigned",assignee_id:null,version:0,is_public:0};
      statements.push(env.DB.prepare("INSERT INTO incidents(id,title,province_code,lat,lon,observed_from,observed_to,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(row.id,row.title,row.province_code,row.lat,row.lon,row.observed_from,row.observed_to,now,now));
    }
    if(detection&&!point?.incident_id){
      statements.push(env.DB.prepare("INSERT INTO incident_observations(detection_id,incident_id) VALUES(?,?)").bind(detection,row.id));
    }
    incidentId=row.id;
    const hash=await digest(input),evidenceId="report-"+id;
    statements.push(actionStatement(env.DB,actor,row,"report_approved",reason,{...row,version:row.version+1},[evidenceId],req,hash,now,"Bổ sung ghi nhận đã duyệt; không tự xác nhận có cháy."));
    statements.push(env.DB.prepare("INSERT INTO incident_evidence(id,incident_id,kind,title,url,observed_at,added_by,public,created_at) VALUES(?,?,'report',?,?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET public=1,title=excluded.title,url=excluded.url").bind(evidenceId,row.id,"Ghi nhận hiện trường đã duyệt",url.origin+"/ghi-nhan/"+id,report.observed_at,actor.email,now));
    statements.push(env.DB.prepare("UPDATE incidents SET version=version+1,updated_at=? WHERE id=?").bind(now,row.id));
  }else{
    statements.push(env.DB.prepare("UPDATE incident_evidence SET public=0 WHERE id=?").bind("report-"+id));
    if(report.incident_id){
      const row=await env.DB.prepare("SELECT * FROM incidents WHERE id=?").bind(report.incident_id).first<CaseRow>();
      if(row && (row.evidence_state==="confirmed" || row.evidence_state==="not_fire")){
        requireRole(actor,row.province_code,["reviewer"]);
        statements.push(actionStatement(env.DB,actor,row,"revoke","Căn cứ cộng đồng bị thu hồi: "+reason,{...row,evidence_state:"suspected",fire_kind:"unknown",incident_type:"unknown",version:row.version+1},["report-"+id],req,await digest(input),now,"Căn cứ đã bị thu hồi; kết luận cần xem xét lại."));
        statements.push(env.DB.prepare("UPDATE incidents SET evidence_state='suspected',fire_kind='unknown',incident_type='unknown',version=version+1,updated_at=? WHERE id=?").bind(now,row.id));
      }
    }
  }
  const outcome={id,state,incident_id:incidentId};
  statements.unshift(env.DB.prepare("INSERT INTO report_actions(id,report_id,expected_version,request_id,actor_id,action,reason,created_at,payload_hash,outcome_json) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),id,report.version,req,actor.email,action,reason,now,payloadHash,JSON.stringify(outcome)));
  statements.push(env.DB.prepare("UPDATE reports SET state=?,incident_id=?,public_description=?,version=version+1 WHERE id=?").bind(state,incidentId,publicDescription,id));
  try{await env.DB.batch(statements);}catch(error){if(String(error).includes("conflict")||String(error).includes("UNIQUE"))throw new CaseError(409,"report_conflict");throw error;}
  return response({id,state,incident_id:incidentId});
}
