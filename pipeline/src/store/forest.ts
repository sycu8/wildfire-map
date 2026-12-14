import {vnDay,type CrossPoint} from "../../../shared/pcccr.ts";
import type {ProvinceCount,FirePoint} from "./read.ts";
import type {BBoxQuery} from "../api/validate.ts";

type Scope={start:string;end:string;province?:string;bbox?:BBoxQuery|null};
type Row=CrossPoint & {firmsProvince?:string;nearBuilt?:boolean};

// A FIRMS import can land before the next PCCCR sync. Only bridge an
// unambiguous same-sensor, same-pass and same-pixel pair in that gap.
// Use the same coordinate tolerances as linkPoints; never infer a fire.
export const effectiveMatch=`COALESCE(p.detection_id,(
  SELECT CASE WHEN COUNT(*)=1 THEN MIN(f.id) END FROM detections f
  WHERE f.acq_datetime_utc=p.acquired_utc
    AND f.lon BETWEEN p.lon-0.00065 AND p.lon+0.00065
    AND (f.lat-p.lat)*(f.lat-p.lat)+(f.lon-p.lon)*(f.lon-p.lon)<=
      CASE WHEN p.wgs84=1 THEN 0.0000000004 ELSE 0.0000004225 END
    AND CASE upper(replace(f.satellite,'-',''))
      WHEN 'A' THEN 'AQUA' WHEN 'T' THEN 'TERRA' WHEN 'N' THEN 'NPP'
      WHEN 'NOAA20' THEN 'N20' WHEN 'NOAA21' THEN 'N21' WHEN 'SUOMINPP' THEN 'NPP'
      ELSE upper(replace(f.satellite,'-','')) END=p.satellite
    AND NOT EXISTS (SELECT 1 FROM pcccr_observations linked WHERE linked.detection_id=f.id)
    AND NOT EXISTS (SELECT 1 FROM pcccr_observations other WHERE other.day=p.day
      AND other.source_id!=p.source_id AND other.acquired_utc=p.acquired_utc AND other.satellite=p.satellite
      AND (f.lat-other.lat)*(f.lat-other.lat)+(f.lon-other.lon)*(f.lon-other.lon)<=
        CASE WHEN other.wgs84=1 THEN 0.0000000004 ELSE 0.0000004225 END)
))`;

// The archive contains only forest passes. A matching FIRMS row counts as
// overlap only if it also survives the public FIRMS filter for this window.
export async function forestPasses(db:D1Database,q:Scope):Promise<Row[]>{
  const {start,end,bbox,province}=q;
  const args:(string|number)[]=[start,end,vnDay(Date.parse(start)),vnDay(Date.parse(end)-1)];
  let where="p.day BETWEEN ?3 AND ?4 AND p.acquired_utc>=?1 AND p.acquired_utc<?2";
  if(province){args.push(province);where+=" AND p.province=?"+args.length}
  if(bbox){
    args.push(bbox.minLon,bbox.minLat,bbox.maxLon,bbox.maxLat);
    const i=args.length;
    where+=` AND p.lon BETWEEN ?${i-3} AND ?${i-1} AND p.lat BETWEEN ?${i-2} AND ?${i}`;
  }
  const {results}=await db.prepare(`SELECT p.source_id AS key,p.lat,p.lon,p.acquired_utc AS time,p.satellite,
    p.province,p.wgs84,coalesce(p.detection_id,d.id) AS match,
    CASE WHEN d.acq_datetime_utc>=?1 AND d.acq_datetime_utc<?2 AND COALESCE(d.filter_reason,'')=''
      AND d.landcover_class IN (10,95) AND COALESCE(d.near_built_up,0)=0 THEN d.province END AS firmsProvince,
    d.filter_reason IN ('urban','urban_unit','near_built_up') AS nearBuilt
    FROM pcccr_observations p LEFT JOIN detections d ON d.id=${effectiveMatch}
    WHERE ${where} ORDER BY p.acquired_utc DESC,p.source_id DESC`).bind(...args).all<Row>();
  const seen=new Set<string>();
  return results.flatMap(p=>{
    if(p.match&&seen.has(p.match))return [];
    if(p.match)seen.add(p.match);
    return [{...p,match:p.match||undefined,wgs84:!!p.wgs84,nearBuilt:!!p.nearBuilt,firmsProvince:p.firmsProvince||undefined}];
  });
}

export function combinedCounts(firms:ProvinceCount[],points:Row[]){
  const counts=new Map(firms.map(r=>[r.province_code,{...r}]));
  for(const p of points){
    if(p.firmsProvince===p.province)continue;
    const previous=p.firmsProvince&&counts.get(p.firmsProvince);
    if(previous&&previous.count>0)previous.count--;
    const row=counts.get(p.province)??{province_code:p.province,count:0,frp_sum:0,frp_max:null};
    row.count++;
    counts.set(p.province,row);
  }
  return [...counts.values()];
}

export function provinceHotspots(rows:FirePoint[],pc:Row[],limit:number){
  const byId=new Map(rows.filter(r=>r.id).map(r=>[r.id,r]));
  const linked=new Set(pc.map(p=>p.match).filter(Boolean));
  const extra=pc.map(p=>{
    const f=p.match?byId.get(p.match):undefined;
    return {...f,lat:p.lat,lon:p.lon,frp:f?.frp??null,confidence:f?.confidence??"",satellite:"PCCCR · VT "+p.satellite,
      acq_datetime_utc:p.time,province_code:p.province};
  });
  return [...rows.filter(r=>!r.id||!linked.has(r.id)),...extra]
    .sort((a,b)=>Date.parse(b.acq_datetime_utc)-Date.parse(a.acq_datetime_utc)).slice(0,limit);
}
