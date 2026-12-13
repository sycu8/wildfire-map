import { parseDetections, parseMeta, rangeFor, type FirePoint } from "./parse.ts";
import { applyForestFilter } from "./integrations.ts";

export type UserLocation = { lat: number; lon: number; accuracy: number };
export const ALERT_RADIUS_KM = 5;
const DAY = 86400000;
export function distanceKm(a: {lat:number;lon:number}, b: {lat:number;lon:number}): number {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 6371 * 2 * Math.asin(Math.min(1,Math.sqrt(h)));
}
export function nearbyFires(position: UserLocation, fires: FirePoint[], now=Date.now()) {
  return fires.flatMap(fire => {
    const time = Date.parse(fire.time);
    const distance = distanceKm(position, fire);
    return Number.isFinite(time) && time >= now-DAY && time <= now && distance <= ALERT_RADIUS_KM + position.accuracy/1000
      ? [{fire,distance}] : [];
  }).sort((a,b)=>a.distance-b.distance);
}
export async function readNearby(signal: AbortSignal, now=Date.now()) {
  // Always query national data; never send user's coordinates to the API.
  const query = new URLSearchParams({...rangeFor("24h",now),period:"24h",asof:String(Math.floor(now/300000)*300000),bbox:"102,6.5,117.5,23.5",limit:"10000"});
  const read = async (url:string) => {
    const res=await fetch(url,{signal,cache:"no-store"});
    if(!res.ok) throw new Error("Unavailable");
    return res.json() as Promise<unknown>;
  };
  const [raw, metadata]=await Promise.all([read("/api/detections?"+query),read("/api/meta")]);
  if (!raw || typeof raw !== "object" || (!Array.isArray((raw as {rows?:unknown}).rows) && !Array.isArray(raw))) throw new Error("Invalid detection data");
  const page=parseDetections(raw), latest=Date.parse(parseMeta(metadata).latestDetection??"");
  const fires=applyForestFilter([...page.fires,...page.verified]);
  return {latest,fires:[...new Map(fires.map(f=>[f.id||[f.time,f.lat,f.lon,f.satellite].join(),f])).values()], incomplete:page.truncated || page.landcoverPending || !Number.isFinite(latest) || latest < now-DAY || latest > now};
}
