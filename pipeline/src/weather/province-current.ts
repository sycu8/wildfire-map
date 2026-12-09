import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import { unitBySlug } from "../province/units.ts";
export const WEATHER_REFRESH_SECONDS = 1800;
export type ProvinceWeather = { time: string; temperature: number; humidity: number; wind: number; direction: number };
/** Only fixed public province geometry is used, never visitor GPS. */
export async function provinceWeather(slug: string, fetcher: ((url:string, init?:RequestInit)=>Promise<Response>) | undefined, now = new Date()): Promise<ProvinceWeather|null> {
  const unit = unitBySlug(slug);
  if (!unit || !fetcher) return null;
  const shape = bundledProvinceIndex.provinces.find(item=>item.code===unit.code);
  if (!shape) return null;
  const ring = [...shape.polygons].map(p=>p[0]).filter(r=>r && r.length>0).sort((a,b)=>b.length-a.length)[0];
  if(!ring) return null;
  const lon=ring.reduce((a,p)=>a+p[0],0)/ring.length, lat=ring.reduce((a,p)=>a+p[1],0)/ring.length;
  if(!Number.isFinite(lon)||!Number.isFinite(lat)) return null;
  const url=new URL("https://api.open-meteo.com/v1/forecast");
  url.search=new URLSearchParams({latitude:lat.toFixed(3),longitude:lon.toFixed(3),current:"temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m",wind_speed_unit:"kmh",timezone:"GMT",timeformat:"unixtime"}).toString();
  try {
    const res=await fetcher(url.toString(),{signal:AbortSignal.timeout(8000)});
    if(!res.ok) return null;
    const c=(await res.json() as {current?:Record<string,unknown>}).current;
    if(!c) return null;
    return parseCurrent(c, now);
  } catch { return null; }
}
export function parseCurrent(c:Record<string,unknown>,now:Date):ProvinceWeather|null {
  const time=c.time, temperature=c.temperature_2m, humidity=c.relative_humidity_2m,wind=c.wind_speed_10m,direction=c.wind_direction_10m;
  if(typeof time!=="number"||typeof temperature!=="number"||typeof humidity!=="number"||typeof wind!=="number"||typeof direction!=="number") return null;
  if(![time,temperature,humidity,wind,direction].every(Number.isFinite)||humidity<0||humidity>100||wind<0||direction<0||direction>360||Math.abs(now.getTime()-time*1000)>3*3600000) return null;
  return {time:new Date(time*1000).toISOString(),temperature,humidity,wind,direction};
}
