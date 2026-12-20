import { withTagManager } from "../seo/tag-manager.ts";
import {usage} from "./insights.ts";
import { publicIncidents } from "./public-api.ts";
import { response } from "./model.ts";
import { IncidentStore } from "./store.ts";
import { opsApi } from "../ops/api.ts";
import { authenticate,type AuthEnv } from "../ops/auth.ts";
import {sendReviewAlerts} from "../notifications/review.ts";
import type {PushEnv} from "../notifications/push.ts";
import { reportApi } from "../reports/api.ts";
import { subscriptionApi } from "../notifications/api.ts";
export interface P1Env extends AuthEnv, PushEnv {
  DB: D1Database; WEB: {fetch(request:Request):Promise<Response>};
  DATA_LIMIT?:import("./open.ts").ExplorerEnv["DATA_LIMIT"];
  P1_ENABLED?: string;
}
const publicIncidentPage = /^\/vu-viec(?:\/[A-Za-z0-9_-]{1,96})?\/?$/;

export async function communityRoutes(request: Request, env?: P1Env, ctx?:Pick<ExecutionContext,"waitUntil">): Promise<Response|null> {
  const url=new URL(request.url);
  if(url.pathname==="/api/usage"&&env?.P1_ENABLED==="true")return usage(request,env.DB);
  if(url.pathname==="/theo-doi"||url.pathname==="/api/subscriptions"){
    if(env?.P1_ENABLED!=="true")return response({error:"subscriptions_unavailable"},503);
    return url.pathname==="/theo-doi"?appShell(request,env):subscriptionApi(request,env);
  }
  if(/^\/ghi-nhan(?:\/[a-f0-9-]{36})?$/.test(url.pathname)||url.pathname==="/api/reports"||url.pathname.startsWith("/api/reports/")||url.pathname.startsWith("/api/report-media/")){
    if(env?.P1_ENABLED!=="true")return response({error:"reports_unavailable"},503);
    if(url.pathname.startsWith("/ghi-nhan"))return appShell(request,env);
    const result=await reportApi(request,env);
    if(ctx&&result.status===201){
      const {id}=await result.clone().json<{id:string}>();
      ctx.waitUntil(sendReviewAlerts(env,id).catch(()=>console.warn("review_alert_deferred")));
    }
    return result;
  }
  if(url.pathname==="/kiem-lam"||url.pathname==="/kiem-lam/duyet"||url.pathname.startsWith("/api/ops/")){
    if(env?.P1_ENABLED!=="true")return response({error:"ops_unavailable"},503);
    if(url.pathname.startsWith("/api/ops/"))return opsApi(request,env);
    try {
      const actor=await authenticate(request,env);
      if(url.pathname==="/kiem-lam/duyet"&&!actor.memberships.some(m=>m.role==="reviewer"))return response({error:"forbidden"},403);
      return appShell(request,env);
    }catch{return response({error:"login_required"},401);}
  }
  const api=url.pathname==="/api/incidents"||url.pathname.startsWith("/api/incidents/");
  const page=publicIncidentPage.test(url.pathname);
  if(!api&&!page)return null;
  if(env?.P1_ENABLED!=="true")return response({error:"incidents_unavailable"},503);
  if(request.headers.get("Origin") && request.headers.get("Origin")!==url.origin)return response({error:"cross_origin"},403);
  if(api)return publicIncidents(request,env.DB,!!(env as P1Env & {FT_READ?:Fetcher}).FT_READ);
  if(request.method!=="GET" && request.method!=="HEAD")return response({error:"method_not_allowed"},405);
  const id=url.pathname.split("/")[2];
  if(id) {try {if(!await new IncidentStore(env.DB).detail(id))return response({error:"not_found"},404);}catch{return response({error:"incidents_unavailable"},503);}}
  return appShell(request,env);
}
export async function appShell(request: Request, env: Pick<P1Env,"WEB">) {
  let asset=await env.WEB.fetch(new Request(new URL("/index.html",request.url),{method:"GET"}));
  if(!asset.ok)
    asset=await env.WEB.fetch(new Request(new URL("/",request.url)));
  const headers=new Headers(asset.headers);headers.set("Cache-Control","no-store");headers.set("X-Robots-Tag","noindex");
  if(publicIncidentPage.test(new URL(request.url).pathname) && asset.status===200 && headers.get("content-type")?.startsWith("text/html")){
    for(const name of ["Content-Length","Content-Encoding","ETag","Last-Modified"]) headers.delete(name);
    const body=request.method==="HEAD"?null:withTagManager(await asset.text(),request.url);
    return new Response(body,{status:asset.status,headers});
  }
  return new Response(request.method==="HEAD"?null:asset.body,{status:asset.status,headers});
}
