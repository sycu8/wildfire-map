import { USER_AGENT } from "../config.ts";

/**
 * NASA POWER daily point (public domain). Not the Open-Meteo API.
 * -999 is POWER's missing-value fill.
 */
export const POWER_ATTRIBUTION =
  "Weather from the NASA Langley Research Center POWER Project, funded through the NASA Earth Science Directorate. https://power.larc.nasa.gov/";

export interface PowerDay {
  source: "NASA POWER";
  date: string;
  temp_c: number | null;
  rh_pct: number | null;
  wind_ms: number | null;
  precip_mm: number | null;
  attribution: string;
}

export function powerUrl(lat: number, lon: number, day: string): string {
  const ymd = day.replaceAll("-", "");
  const latR = Math.round(lat * 100) / 100;
  const lonR = Math.round(lon * 100) / 100;
  const params = new URLSearchParams({
    parameters: "T2M,RH2M,WS10M,PRECTOTCORR",
    community: "RE",
    longitude: String(lonR),
    latitude: String(latR),
    start: ymd,
    end: ymd,
    format: "JSON",
    "time-standard": "UTC",
  });
  return `https://power.larc.nasa.gov/api/temporal/daily/point?${params.toString()}`;
}

export function parsePowerBody(body: unknown, day: string): PowerDay | null {
  if (!body || typeof body !== "object") return null;
  const parameter = (body as { properties?: { parameter?: Record<string, Record<string, number>> } }).properties?.parameter;
  if (!parameter) return null;
  const ymd = day.replaceAll("-", "");
  const weather: PowerDay = {
    source: "NASA POWER",
    date: day,
    temp_c: powerNumber(parameter.T2M?.[ymd]),
    rh_pct: powerNumber(parameter.RH2M?.[ymd]),
    wind_ms: powerNumber(parameter.WS10M?.[ymd]),
    precip_mm: powerNumber(parameter.PRECTOTCORR?.[ymd]),
    attribution: POWER_ATTRIBUTION,
  };
  if (weather.temp_c == null && weather.rh_pct == null && weather.wind_ms == null && weather.precip_mm == null) return null;
  return weather;
}

function powerNumber(value: number | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value <= -900) return null;
  return Math.round(value * 10) / 10;
}

export async function fetchPower(
  lat: number,
  lon: number,
  day: string,
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>,
  cache?: { match(request: Request): Promise<Response | undefined>; put(request: Request, response: Response): Promise<void> } | null,
): Promise<PowerDay | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const url = powerUrl(lat, lon, day);
  const key = new Request(url);
  if (cache) {
    const hit = await cache.match(key);
    if (hit) {
      try {
        return parsePowerBody(await hit.json(), day);
      } catch {
        return null;
      }
    }
  }
  let response: Response;
  try {
    response = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": USER_AGENT } });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  if (cache) {
    const stored = new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    await cache.put(key, stored);
  }
  return parsePowerBody(body, day);
}
