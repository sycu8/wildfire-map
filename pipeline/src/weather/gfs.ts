import { USER_AGENT } from "../config.ts";
import { modelIndex, type WeatherSample } from "./spread.ts";

/**
 * NOAA GFS 0.25° via the NOMADS OPeNDAP ASCII endpoint.
 * GRIB stays out of the Worker. One point is a few lines of text.
 * ECMWF open data is GRIB2 and is decoded offline for the noon FWI grids.
 * This job prefers a forecast the Worker can read: GFS wind, humidity, and temperature.
 */
export const GFS_DODS_ROOT = "https://nomads.ncep.noaa.gov/dods/gfs_0p25";

export const NOAA_GFS_ATTRIBUTION =
  "NOAA GFS 0.25° forecast, U.S. National Weather Service / National Centers for Environmental Prediction. Public domain (U.S. Government work). Accessed from NOMADS (https://nomads.ncep.noaa.gov/).";

const VARIABLES = ["tmp2m", "rh2m", "ugrd10m", "vgrd10m"] as const;

export type GfsCycle = { date: string; hour: "00" | "06" | "12" | "18" };

/** Latest GFS cycle that has had about five hours to reach NOMADS. */
export function gfsCycle(now: Date): GfsCycle {
  const ready = new Date(now.getTime() - 5 * 3_600_000);
  const hour = (Math.floor(ready.getUTCHours() / 6) * 6) as 0 | 6 | 12 | 18;
  const stamp = ["00", "06", "12", "18"][hour / 6] as GfsCycle["hour"];
  return { date: ready.toISOString().slice(0, 10).replaceAll("-", ""), hour: stamp };
}

/** GFS 0.25° grid index. Longitude is 0–360. */
export function gfsIndex(lat: number, lon: number): { lat: number; lon: number } {
  const latIndex = Math.round((lat + 90) / 0.25);
  const lon360 = ((lon % 360) + 360) % 360;
  const lonIndex = Math.round(lon360 / 0.25) % 1440;
  return { lat: Math.max(0, Math.min(720, latIndex)), lon: lonIndex };
}

/** One forecast hour (default +6 h) at one grid point, four fields in one request. */
export function gfsAsciiUrl(args: { date: string; hour: string; lat: number; lon: number; timeIndex?: number }): string {
  const time = args.timeIndex ?? 6;
  const index = gfsIndex(args.lat, args.lon);
  const query = VARIABLES.map((name) => `${name}[${time}:${time}][${index.lat}:${index.lat}][${index.lon}:${index.lon}]`).join(",");
  return `${GFS_DODS_ROOT}/gfs${args.date}/gfs_0p25_${args.hour}z.ascii?${query}`;
}

export function windFromUv(uMs: number, vMs: number): { windKmh: number; windFromDeg: number } {
  const toward = (Math.atan2(uMs, vMs) * 180) / Math.PI;
  const toDeg = (toward + 360) % 360;
  return { windKmh: Math.hypot(uMs, vMs) * 3.6, windFromDeg: (toDeg + 180) % 360 };
}

const DATA_LINE = /^\[\d+\]\[\d+\]\[\d+\],?\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/;
const NAME_LINE = /^(tmp2m|rh2m|ugrd10m|vgrd10m)\b/;

/** First finite value of each variable in a NOMADS ASCII body. */
export function parseGfsAscii(text: string): WeatherSample | null {
  let name = "";
  const values: Partial<Record<(typeof VARIABLES)[number], number>> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const named = NAME_LINE.exec(line);
    if (named) {
      name = named[1];
      continue;
    }
    if (!name || values[name as (typeof VARIABLES)[number]] != null) continue;
    const data = DATA_LINE.exec(line);
    if (!data) continue;
    const value = Number(data[1]);
    if (Number.isFinite(value)) values[name as (typeof VARIABLES)[number]] = value;
  }
  if (values.tmp2m == null || values.rh2m == null || values.ugrd10m == null || values.vgrd10m == null) return null;
  const tempC = values.tmp2m > 150 ? values.tmp2m - 273.15 : values.tmp2m;
  const rhPct = values.rh2m <= 1.5 ? values.rh2m * 100 : values.rh2m;
  const wind = windFromUv(values.ugrd10m, values.vgrd10m);
  if (!Number.isFinite(tempC) || !Number.isFinite(rhPct) || !Number.isFinite(wind.windKmh)) return null;
  return { tempC, rhPct: Math.min(100, Math.max(0, rhPct)), ...wind };
}

export function sampleIndex(sample: WeatherSample): number {
  return modelIndex(sample);
}

export function gfsRequestHeaders(): HeadersInit {
  return { accept: "text/plain", "user-agent": USER_AGENT };
}
