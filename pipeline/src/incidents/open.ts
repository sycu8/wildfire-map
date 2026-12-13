import {CATALOG} from "./catalog.ts";
import {CASE_ID,response} from "./model.ts";

export interface ExplorerEnv {
  DB:D1Database;
  P1_ENABLED?:string;
  ASSETS?:Pick<R2Bucket,"get">;
  DATA_LIMIT?:{limit(input:{key:string}):Promise<{success:boolean}>};
}
const path="/api/open/v1/incidents";
const filters=["province","layer","year","limit","cursor","format"];
type PublicRow={id:string;day:string;province:string;layer:"source"|"verified";lat:number;lon:number;references_count:number};
export async function explorer(request:Request,env?:ExplorerEnv):Promise<Response|null>{
  const {pathname,searchParams:q}=new URL(request.url);
  const compare=/^\/api\/incidents\/([a-zA-Z0-9_-]{1,96})\/comparison$/.exec(pathname);
  if(!compare&&pathname!==path)return null;
  const reply=(v:unknown,status=200)=>{
    const r=response(v,status);
    if(!compare)r.headers.set("Access-Control-Allow-Origin","*");
    if(status===429)r.headers.set("Retry-After","60");
    return r;
  };
  if(!env?.DB||env.P1_ENABLED!=="true")return reply({error:"unavailable"},503);
  if(request.method!=="GET")return reply({error:"get_only"},405);
  try{
    if(!env.DATA_LIMIT)return reply({error:"unavailable"},503);
    const key=(compare?"images/":"open/")+(request.headers.get("cf-connecting-ip")||"local");
    if(!(await env.DATA_LIMIT.limit({key})).success)return reply({error:"rate_limit"},429);
    if(compare){
      if(q.size)return reply({error:"invalid_query"},400);
      const id=compare[1];
      const row=await env.DB.prepare(CATALOG+" SELECT id,lat,lon,day FROM catalog WHERE id=? AND layer IN ('source','verified')").bind(id).first<PublicRow>();
      if(!row)return reply({error:"not_found"},404);
      if(!env.ASSETS)return reply({error:"unavailable"},503);
      const obj=await env.ASSETS.get("case-comparison/v1/"+id+".json");
      if(!obj)return reply({products:[]});
      const data=await obj.json<{id:string;lat:number;lon:number;day:string;products:unknown[]}>();
      if(data.id!==id||data.lat!==row.lat||data.lon!==row.lon||data.day!==row.day)return reply({products:[]});
      return reply(data);
    }
    const year=q.get("year"),province=q.get("province"),layer=q.get("layer"),format=q.get("format")??"json";
    const limit=q.get("limit")??"25",cursor=q.get("cursor")??"";
    if([...q.keys()].some(k=>!filters.includes(k)||q.getAll(k).length!==1)
      || year!==null&&(!/^20\d\d$/.test(year)||Number(year)<2021||Number(year)>new Date(Date.now()+25200000).getUTCFullYear())
      || province!==null&&!/^\d{2}$/.test(province) || layer!==null&&!["source","verified"].includes(layer)
      || !["json","geojson"].includes(format)||!/^([1-9]|[1-4]\d|50)$/.test(limit)||cursor&&!CASE_ID.test(cursor))
      return reply({error:"invalid_query",filters,limit:[1,50]},400);
    const {results}=await env.DB.prepare(CATALOG+`
      SELECT id,day,province,layer,round(lat,3) lat,round(lon,3) lon,
        (SELECT count(*) FROM incident_evidence e WHERE e.incident_id=c.id AND public=1 AND url LIKE 'https://%') references_count
      FROM catalog c WHERE layer IN ('source','verified') AND id>?1
        AND (?2='' OR layer=?2) AND (?3='' OR province=?3) AND (?4='' OR substr(day,1,4)=?4)
      ORDER BY id LIMIT ?5`).bind(cursor,layer??"",province??"",year??"",Number(limit)+1).all<PublicRow>();
    const items=results.slice(0,Number(limit)).map(c=>({...c,location_type:"reference",url:"https://chayrung.vn/vu-viec/"+c.id}));
    const meta={attribution:"FireTrace · chayrung.vn",next_cursor:results.length>items.length?items.at(-1)?.id:null};
    if(format==="json")return reply({...meta,items});
    const res=reply({...meta,type:"FeatureCollection",features:items.map(({lon,lat,...properties})=>({
      type:"Feature",id:properties.id,geometry:{type:"Point",coordinates:[lon,lat]},properties}))});
    res.headers.set("Content-Type","application/geo+json; charset=utf-8");
    return res;
  }catch{return reply({error:"unavailable"},503)}
}
