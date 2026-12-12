import { CaseError } from "../incidents/model.ts";
import type { Actor, Membership } from "./permissions.ts";
export interface AuthEnv { DB:D1Database; ACCESS_TEAM_DOMAIN?:string; ACCESS_AUD?:string }
type Key=JsonWebKey & {kid:string;alg?:string;use?:string};
let keyCache: {domain:string;expires:number;keys:Key[]}|null=null;
function decode(value:string) {
  const raw=value.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
}
export async function validateAccess(token:string,domain:string,audience:string,fetcher:typeof fetch=fetch,now=Date.now()):Promise<string> {
  if(!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(domain)||!audience)throw new CaseError(503,"access_not_configured");
  try {
    if(token.length>16384)throw new Error();
    const parts=token.split(".");if(parts.length!==3)throw new Error();
    const header=JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const claims=JSON.parse(new TextDecoder().decode(decode(parts[1])));
    if(header.alg!=="RS256"||typeof header.kid!=="string")throw new Error();
    if(claims.iss!=="https://"+domain||!Array.isArray(claims.aud)||!claims.aud.includes(audience)||
      typeof claims.exp!=="number"||claims.exp*1000<=now||typeof claims.nbf==="number"&&claims.nbf*1000>now||
      typeof claims.iat!=="number"||claims.iat*1000>now+60000||
      typeof claims.email!=="string"||!/^\S+@\S+\.\S+$/.test(claims.email))throw new Error();
    if(!keyCache||keyCache.domain!==domain||keyCache.expires<=now||!keyCache.keys.some(k=>k.kid===header.kid)){
      const result=await fetcher("https://"+domain+"/cdn-cgi/access/certs",{signal:AbortSignal.timeout(8000)});
      if(!result.ok)throw new Error();const body=await result.json() as {keys:Key[]};
      if(!Array.isArray(body.keys)||body.keys.length>20)throw new Error();
      keyCache={domain,expires:now+300000,keys:body.keys};
    }
    const jwk=keyCache.keys.find(k=>k.kid===header.kid && k.kty==="RSA" && (!k.alg||k.alg==="RS256") && (!k.use||k.use==="sig"));
    if(!jwk)throw new Error();
    const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decode(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1])))throw new Error();
    return claims.email.trim().toLowerCase();
  }catch(error){if(error instanceof CaseError)throw error;throw new CaseError(401,"invalid_session");}
}
export async function authenticate(request:Request,env:AuthEnv):Promise<Actor> {
  if(!env.ACCESS_TEAM_DOMAIN||!env.ACCESS_AUD)throw new CaseError(503,"access_not_configured");
  const token=request.headers.get("Cf-Access-Jwt-Assertion");if(!token)throw new CaseError(401,"login_required");
  const email=await validateAccess(token,env.ACCESS_TEAM_DOMAIN,env.ACCESS_AUD);
  const {results}=await env.DB.prepare("SELECT email,province_code,role,unit FROM ops_memberships WHERE email=? AND active=1").bind(email).all<Membership>();
  if(!results.length)throw new CaseError(403,"not_enrolled");
  return {email,memberships:results};
}
export function sameOriginWrite(request:Request) {
  if(request.headers.get("Origin")!==new URL(request.url).origin)throw new CaseError(403,"cross_origin");
  const site=request.headers.get("Sec-Fetch-Site");if(site&&site!=="same-origin"&&site!=="none")throw new CaseError(403,"cross_origin");
}
