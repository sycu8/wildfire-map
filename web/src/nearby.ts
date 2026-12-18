import {currentWindow} from "./api.ts";
import { parseDetections, parseMeta, rangeFor, type FirePoint } from "./parse.ts";
import { applyForestFilter } from "./integrations.ts";

export type UserLocation = { lat: number; lon: number; accuracy: number };
export const ALERT_RADIUS_KM = 5;
// Both adapters expose zoom in 512 px Web Mercator world units.
export function nearbyZoom(lat:number,width:number,height:number) {
  const diameter=Math.max(64,Math.min(width-74,height-150,width*.84,height*.8));
  const circumference=2*Math.PI*6371*Math.max(.01,Math.cos(lat*Math.PI/180));
  return Math.log2(diameter*circumference/(512*2*ALERT_RADIUS_KM));
}
const DAY = 86400000;
export function distanceKm(a: {lat:number;lon:number}, b: {lat:number;lon:number}): number {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 6371 * 2 * Math.asin(Math.min(1,Math.sqrt(h)));
}
// Rank the original observations by unrounded, straight-line distance on the device.
export function rankHotspots<T extends Pick<FirePoint,"lat"|"lon"> & {time?:string;pc?:{time:string}}>(
  items: readonly T[], position: UserLocation | null
) {
  return items.map(item=>({
    item,
    km: position ? distanceKm(position,item) : null,
    observed: Date.parse(item.pc?.time || item.time || "") || 0,
  })).sort((a,b)=>(a.km ?? 0)-(b.km ?? 0) || b.observed-a.observed);
}

export function hotspotDistance(km:number,lang:"vi"|"en") {
  const m=Math.round(km*1000);
  if(m<1000)return "≈ "+m+" m";
  return "≈ "+km.toLocaleString(lang==="vi"?"vi-VN":"en-GB",{maximumFractionDigits:2})+" km";
}

export function nearbyFires(position: UserLocation, fires: FirePoint[], now=Date.now()) {
  return fires.flatMap(fire => {
    const time = Date.parse(fire.time);
    const distance = distanceKm(position, fire);
    const rounded=fire.id?.startsWith("ft_h_");
    return Number.isFinite(time) && time >= now-DAY-(rounded?3600000:0) && time <= now && distance <= ALERT_RADIUS_KM + position.accuracy/1000+(rounded?1.1:0)
      ? [{fire,distance}] : [];
  }).sort((a,b)=>a.distance-b.distance);
}
export async function readNearby(signal: AbortSignal, now=Date.now()) {
  // Always query national data; never send user's coordinates to the API.
  const query = new URLSearchParams({...rangeFor("24h",now),period:"24h",sources:"combined",asof:String(Math.floor(now/300000)*300000),bbox:"102,6.5,117.5,23.5",limit:"10000"});
  const read = async (url:string) => {
    const res=await fetch(url,{signal,cache:"no-store"});
    if(!res.ok) throw new Error("Unavailable");
    return res.json() as Promise<unknown>;
  };
  const shared=await currentWindow(now);
  signal.throwIfAborted();
  if(shared)return localFeed(shared.page,shared.metadata,now);
  const [raw, metadata]=await Promise.all([read("/api/detections?"+query),read("/api/meta")]);
  if (!raw || typeof raw !== "object" || (!Array.isArray((raw as {rows?:unknown}).rows) && !Array.isArray((raw as {detections?:unknown}).detections) && !Array.isArray(raw))) throw new Error("Invalid detection data");
  return localFeed(parseDetections(raw),metadata,now);
}
function localFeed(page:ReturnType<typeof parseDetections>,metadata:unknown,now:number){
  const latest=Date.parse(parseMeta(metadata).latestDetection??"");
  const fires=applyForestFilter([...page.fires,...page.verified]);
  return {latest,passes:page.passes,fires:[...new Map(fires.map(f=>[f.id||[f.time,f.lat,f.lon,f.satellite].join(),f])).values()], incomplete:page.truncated || page.landcoverPending || !Number.isFinite(latest) || latest < now-DAY || latest > now};
}
