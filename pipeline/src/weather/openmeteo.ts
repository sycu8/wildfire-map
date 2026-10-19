import {
  OPEN_METEO_ARCHIVE_URL,
  OPEN_METEO_BATCH_SIZE,
  OPEN_METEO_FORECAST_URL,
  OPEN_METEO_TIMEZONE,
  USER_AGENT,
} from "../config.ts";
import type { GridCell, NoonWeather } from "../types.ts";
import { cellContaining } from "./grid.ts";

export interface OpenMeteoHourly {
  latitude: number;
  longitude: number;
  timezone?: string;
  hourly: {
    time: string[];
    temperature_2m: (number | null)[];
    relative_humidity_2m: (number | null)[];
    wind_speed_10m: (number | null)[];
    precipitation: (number | null)[];
  };
}

const HOURLY_VARS = "temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation";

export function chunkCells<T>(items: readonly T[], size = OPEN_METEO_BATCH_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export function forecastUrl(cells: readonly GridCell[], forecastDays: number, pastDays: number): string {
  return hourlyUrl(OPEN_METEO_FORECAST_URL, cells, {
    forecast_days: String(forecastDays),
    past_days: String(pastDays),
  });
}

export function archiveUrl(cells: readonly GridCell[], startDate: string, endDate: string): string {
  return hourlyUrl(OPEN_METEO_ARCHIVE_URL, cells, {
    start_date: startDate,
    end_date: endDate,
  });
}

function hourlyUrl(base: string, cells: readonly GridCell[], extra: Record<string, string>): string {
  if (cells.length === 0) throw new Error("Open-Meteo request has no cells");
  const params = new URLSearchParams({
    latitude: cells.map((cell) => cell.lat.toFixed(2)).join(","),
    longitude: cells.map((cell) => cell.lon.toFixed(2)).join(","),
    hourly: HOURLY_VARS,
    timezone: OPEN_METEO_TIMEZONE,
    wind_speed_unit: "kmh",
    ...extra,
  });
  return `${base}?${params.toString()}`;
}

export function parseOpenMeteoBody(body: unknown): OpenMeteoHourly[] {
  const list = Array.isArray(body) ? body : [body];
  return list.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Open-Meteo response is not an object");
    const record = item as Partial<OpenMeteoHourly>;
    if (!record.hourly || !Array.isArray(record.hourly.time)) {
      throw new Error("Open-Meteo response is missing hourly.time");
    }
    if (!Number.isFinite(record.latitude) || !Number.isFinite(record.longitude)) {
      throw new Error("Open-Meteo response is missing coordinates");
    }
    for (const key of ["temperature_2m", "relative_humidity_2m", "wind_speed_10m", "precipitation"] as const) {
      if (!Array.isArray(record.hourly[key]) || record.hourly[key].length !== record.hourly.time.length) {
        throw new Error(`Open-Meteo response has inconsistent ${key}`);
      }
    }
    if (record.timezone != null && record.timezone !== OPEN_METEO_TIMEZONE) throw new Error("Open-Meteo timezone mismatch");
    return record as OpenMeteoHourly;
  });
}

/**
 * Noon local temperature, RH, and wind, plus precipitation over the 24 hours
 * ending at that noon.
 *
 * Open-Meteo hourly precipitation is the preceding hour sum, so the value
 * timestamped 12:00 is rain from 11:00 to 12:00. The 24 values from 13:00 the
 * previous day through 12:00 today are the FWI rainfall. A noon without 23
 * preceding hours is skipped rather than treated as a dry day.
 */
export function noonSeriesFromHourly(location: OpenMeteoHourly, requestedCell?: GridCell): NoonWeather[] {
  // Provider coordinates describe its weather grid, which can differ from
  // the requested grid point. Batch callers retain the request identity.
  const cell = requestedCell ?? cellContaining(location.latitude, location.longitude);
  if (!cell) return [];
  const { time, temperature_2m, relative_humidity_2m, wind_speed_10m, precipitation } = location.hourly;
  const out: NoonWeather[] = [];
  for (let i = 0; i < time.length; i++) {
    if (!time[i].endsWith("T12:00")) continue;
    if (i < 23) continue;
    const temp = temperature_2m[i];
    const rh = relative_humidity_2m[i];
    const wind = wind_speed_10m[i];
    if (!Number.isFinite(temp) || !Number.isFinite(rh) || !Number.isFinite(wind)
      || temp == null || rh == null || wind == null || rh < 0 || rh > 100 || wind < 0) continue;
    const noon = Date.parse(`${time[i]}:00Z`);
    if (!Number.isFinite(noon)) continue;
    let precip = 0;
    let complete = true;
    for (let j = i - 23; j <= i; j++) {
      const value = precipitation[j];
      const expected = new Date(noon - (i - j) * 3_600_000).toISOString().slice(0, 16);
      if (value == null || !Number.isFinite(value) || value < 0 || time[j] !== expected) {
        complete = false;
        break;
      }
      precip += value;
    }
    if (!complete) continue;
    out.push({
      cell_id: cell.id,
      lat: cell.lat,
      lon: cell.lon,
      date: time[i].slice(0, 10),
      temp_c: temp,
      rh_pct: rh,
      wind_kmh: wind,
      precip_mm: precip,
    });
  }
  return out;
}

export async function fetchOpenMeteo(
  fetchImpl: typeof fetch,
  url: string,
): Promise<OpenMeteoHourly[]> {
  const response = await fetchImpl(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Open-Meteo request failed: HTTP ${response.status}`);
  return parseOpenMeteoBody(await response.json());
}
