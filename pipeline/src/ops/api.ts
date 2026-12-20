import {boundaryFeature} from "../boundaries/bundled.ts";
import {period,collect,report as weeklyPDF} from "../weekly/report.mjs";
import {fieldVisit} from "./visits.ts";
import {pressQueue,dismissPress} from "../incidents/press.ts";
import {reviewQueue,reviewSelection} from "../incidents/review.ts";
import { dataHealth } from "../api/data-health.ts";
import { D1FireRead } from "../store/read.ts";
import { body, CaseError, response, text } from "../incidents/model.ts";
import { IncidentStore } from "../incidents/store.ts";
import { createIncident } from "../incidents/create.ts";
import { mutate,type CaseRow } from "../incidents/actions.ts";
import { restructure } from "../incidents/restructure.ts";
import { reportOps } from "../reports/moderation.ts";
import {reviewAlerts} from "../notifications/review.ts";
import type {PushEnv} from "../notifications/push.ts";
import { authenticate,sameOriginWrite,type AuthEnv } from "./auth.ts";
import { requireRole,scopes,type Actor } from "./permissions.ts";
export async function opsApi(request:Request,env:AuthEnv & Partial<PushEnv>) {
  try {
    const actor=await authenticate(request,env);
    if(request.method!=="GET")sameOriginWrite(request);
    const visit=await fieldVisit(request,env,actor);if(visit)return visit;
    if(new URL(request.url).pathname==="/api/ops/notifications")return await reviewAlerts(request,env,actor);
    const report = await reportOps(request,env,actor);
    return report ?? await dispatchOps(request,env.DB,actor);
  }catch(error){return error instanceof CaseError?response({error:error.code},error.status):response({error:"ops_unavailable"},503);}
}
export async function dispatchOps(request:Request,db:D1Database,actor:Actor):Promise<Response> {
  const url=new URL(request.url),path=url.pathname,store=new IncidentStore(db);
  if(request.method==="GET"){
    if(path==="/api/ops/weekly.pdf"){
      const code=text(url.searchParams.get("province"),2);
      requireRole(actor,code,["officer","admin"]);
      const end=text(url.searchParams.get("end"),10);
      const range=period(end,Date.now()),feature=boundaryFeature(code);
      if(!range||!feature)throw new CaseError(400,"invalid_date_range");
      const data=await collect(db,code,range);
      const pdf=weeklyPDF(String(feature.properties.name_vi),feature.geometry,data);
      return new Response(pdf,{headers:{
        "Content-Type":"application/pdf",
        "Content-Disposition":'attachment; filename="FireTrace-'+code+'-'+end+'.pdf"',
        "Cache-Control":"private, no-store",
        "X-Content-Type-Options":"nosniff",
        "Cross-Origin-Resource-Policy":"same-origin",
        "X-Robots-Tag":"noindex"
      }});
    }
    if(path==="/api/ops/me")return response(actor);
    if(path==="/api/ops/usage"){
      if(!actor.memberships.some(m=>m.role==="admin"))throw new CaseError(403,"admin_required");
      const rows=await db.prepare("SELECT event,sum(n) n FROM usage_daily WHERE day>=date('now','+7 hours','-29 days') GROUP BY event").all();
      return response({items:rows.results});
    }
    if (path === "/api/ops/data-health") {
      if (!actor.memberships.some(m => m.role === "admin")) throw new CaseError(403, "admin_required");
      const read = new D1FireRead(db);
      const [runs, freshness, sourceRuns] = await Promise.all([read.lastRuns(), read.freshness(), read.sourceRuns()]);
      return response({
        health: dataHealth(runs, freshness, sourceRuns),
        runs: runs.filter(run => !run.source.includes("/")).slice(0, 10),
        freshness,
      });
    }
    if(path==="/api/ops/incidents")return response(await store.list(url.searchParams,scopes(actor)));
    if(path==="/api/ops/assignees"){
      const province=url.searchParams.get("province")??"";requireRole(actor,province,["reviewer"]);
      return response((await db.prepare("SELECT DISTINCT email FROM ops_memberships WHERE province_code=? AND active=1 AND role IN ('officer','reviewer') ORDER BY email").bind(province).all()).results);
    }
    if(path==="/api/ops/press")return pressQueue(db,actor,url.searchParams);
    if(path==="/api/ops/review"){
      const province=url.searchParams.get("province")??"";
      requireRole(actor,province,["officer","reviewer"]);
      const observation=url.searchParams.get("observation"),event=url.searchParams.get("event");
      return response(observation||event?await reviewSelection(db,province,observation,event):{items:await reviewQueue(db,province)});
    }
    if(path==="/api/ops/observations"){
      const province=url.searchParams.get("province")??"";requireRole(actor,province,["officer","reviewer"]);
      const rows=await db.prepare("SELECT id,acq_datetime_utc AS time,lat,lon,confidence FROM detections WHERE province=? ORDER BY acq_datetime_utc DESC LIMIT 50").bind(province).all();
      return response({items:rows.results});
    }
    if(path==="/api/ops/clusters"){
      const province=url.searchParams.get("province")??"";requireRole(actor,province,["officer","reviewer"]);
      const rows=await db.prepare("SELECT id,start,end,detection_count FROM fire_events WHERE province=? ORDER BY end DESC LIMIT 20").bind(province).all();
      return response({items:rows.results});
    }
    const cluster=/^\/api\/ops\/clusters\/([^/]+)$/.exec(path)?.[1];
    if(cluster){
      const province=url.searchParams.get("province")??"";requireRole(actor,province,["officer","reviewer"]);
      const rows=await db.prepare("SELECT d.id,d.acq_datetime_utc AS time,d.lat,d.lon,d.confidence FROM event_detections e JOIN detections d ON d.id=e.detection_id WHERE e.event_id=? AND d.province=? ORDER BY d.acq_datetime_utc DESC LIMIT 501").bind(decodeURIComponent(cluster),province).all();
      if(rows.results.length>500)throw new CaseError(400,"too_many_observations");
      return response({items:rows.results});
    }
    if(path==="/api/ops/memberships"){
      const province=url.searchParams.get("province")??"";requireRole(actor,province,["admin"]);
      return response((await db.prepare("SELECT email,province_code,role,unit,active FROM ops_memberships WHERE province_code=? ORDER BY email,role").bind(province).all()).results);
    }
    if(path==="/api/ops/export"){
      const params=new URLSearchParams(url.search);params.set("limit","100");let cursor:string|null=null;
      const rows=[["Mã vụ việc","Tiêu đề","Địa bàn","Trạng thái","Phân loại","Gợi ý","Quan sát","Vĩ độ","Kinh độ","Cập nhật"]];let total=0;
      do {
        if(cursor)params.set("cursor",cursor);
        const page=await store.list(params,scopes(actor));
        total+=page.items.length;if(total>10000)throw new CaseError(400,"narrow_export_filters");
        for(const item of page.items)rows.push([item.id,item.title,item.province_code,item.evidence_state,item.incident_type??"unknown",item.suggested_type??"unknown",String(item.observation_count),String(item.lat),String(item.lon),item.updated_at]);
        cursor=page.next_cursor;
      }while(cursor);
      const csv="\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
      return new Response(csv,{headers:{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="firetrace-cases.csv"',"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
    }
    const id=/^\/api\/ops\/incidents\/([A-Za-z0-9_-]{1,96})$/.exec(path)?.[1];
    if(id){
      const row=await db.prepare("SELECT * FROM incidents WHERE id=?").bind(id).first<CaseRow>();if(!row)throw new CaseError(404,"not_found");
      requireRole(actor,row.province_code,["officer","reviewer","admin"]);
      const [detail,actions]=await Promise.all([store.detail(id,true),db.prepare("SELECT id,action,actor_id,unit,reason,evidence_json,created_at FROM incident_actions WHERE incident_id=? ORDER BY created_at DESC,id DESC LIMIT 100").bind(id).all()]);
      return response({...detail,assignee_id:row.assignee_id,is_public:row.is_public,actions:actions.results});
    }
  }
  if(request.method==="POST"){
    const input=await body(request);
    if(path==="/api/ops/press/dismiss")return dismissPress(db,actor,input);
    if(path==="/api/ops/incidents")return response(await createIncident(db,actor,input),201);
    const id=/^\/api\/ops\/incidents\/([A-Za-z0-9_-]{1,96})\/actions$/.exec(path)?.[1];
    if(id)return response(await (input.action==="merge"||input.action==="split" ? restructure(db,actor,id,input) : mutate(db,actor,id,input)));
    if(path==="/api/ops/memberships"){
      const province=text(input.province_code,2);requireRole(actor,province,["admin"]);
      const email=text(input.email,254).toLowerCase(),role=text(input.role,16),unit=text(input.unit,160);
      if(!/^\S+@\S+\.\S+$/.test(email)||!["officer","reviewer","admin"].includes(role)||typeof input.active!=="boolean")throw new CaseError(400,"invalid_membership");
      // Self-removal of the active administrator is intentionally disallowed.
      if(email===actor.email&&role==="admin"&&!input.active)throw new CaseError(400,"cannot_remove_self_admin");
      await db.batch([
        db.prepare("INSERT INTO ops_memberships(email,province_code,role,unit,active) VALUES(?,?,?,?,?) ON CONFLICT(email,province_code,role) DO UPDATE SET unit=excluded.unit,active=excluded.active").bind(email,province,role,unit,input.active?1:0),
        db.prepare("INSERT INTO ops_membership_audit(id,actor_id,subject,province_code,role,active,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),actor.email,email,province,role,input.active?1:0,new Date().toISOString()),
      ]);
      return response({ok:true});
    }
  }
  return response({error:"not_found"},404);
}
export function csvCell(value:string) {
  const safe=/^[\s]*[=+\-@\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replace(/"/g,'""')+'"';
}
