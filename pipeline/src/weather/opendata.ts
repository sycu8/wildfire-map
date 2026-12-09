import { LOCAL_UTC_OFFSET_HOURS } from "../config.ts";
import type { NoonWeather } from "../types.ts";
import { cellContaining, gridCellById } from "./grid.ts";

/** Noon weather. Forecast is ECMWF IFS or AIFS. History is ERA5. */
export type WeatherSource = "ecmwf_ifs" | "ecmwf_aifs" | "era5";

export const ECMWF_IFS_ATTRIBUTION =
  "ECMWF IFS forecast, © European Centre for Medium-Range Weather Forecasts (ECMWF), accessed from ECMWF open data (https://data.ecmwf.int/). Licensed under CC BY 4.0.";

export const ECMWF_AIFS_ATTRIBUTION =
  "ECMWF AIFS forecast, © European Centre for Medium-Range Weather Forecasts (ECMWF), accessed from ECMWF open data (https://data.ecmwf.int/). Licensed under CC BY 4.0.";

export const ERA5_CITATION =
  "Hersbach, H., Bell, B., Berrisford, P., Biavati, G., Horányi, A., Muñoz Sabater, J., Nicolas, J., Peubey, C., Radu, R., Rozum, I., Schepers, D., Simmons, A., Soci, C., Dee, D., Thépaut, J-N. (2023): ERA5 hourly data on single levels from 1940 to present. Copernicus Climate Change Service (C3S) Climate Data Store (CDS). DOI: 10.24381/cds.adbb2d47 (https://doi.org/10.24381/cds.adbb2d47).";

export const ERA5_ATTRIBUTION =
  `${ERA5_CITATION} ECMWF Reanalysis data (ERA5), © European Centre for Medium-Range Weather Forecasts (ECMWF), retrieved via the Copernicus Climate Data Store. Licensed under CC BY 4.0. Contains modified Copernicus Climate Change Service information 2023. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.`;

export const ECMWF_OPEN_DATA_ROOT = "https://data.ecmwf.int/forecasts";

/** Copernicus Climate Data Store dataset id for ERA5 hourly single levels. */
export const ERA5_DATASET = "reanalysis-era5-single-levels";

export const ERA5_DATASET_URL =
  "https://cds.climate.copernicus.eu/datasets/reanalysis-era5-single-levels";

export function attributionForSource(source: WeatherSource): string {
  switch (source) {
    case "ecmwf_ifs":
      return ECMWF_IFS_ATTRIBUTION;
    case "ecmwf_aifs":
      return ECMWF_AIFS_ATTRIBUTION;
    case "era5":
      return ERA5_ATTRIBUTION;
  }
}

export function fwiKindForSource(source: WeatherSource): "forecast" | "era5" {
  return source === "era5" ? "era5" : "forecast";
}

/**
 * Index URL for one ECMWF open-data GRIB2 field set.
 * Confirmed 2026-10-18: `.../20261017/00z/ifs/0p25/oper/20261017000000-3h-oper-fc.index`
 * returns surface parameters `2t`, `2d`, `10u`, `10v`, and `tp`.
 * The GRIB object is the same path with `.grib2` instead of `.index`.
 * AIFS uses model path `aifs-single` and the same stream layout.
 */
export function ecmwfOpenDataIndexUrl(args: {
  model: "ifs" | "aifs-single";
  /** YYYYMMDD of the run. */
  date: string;
  hour: "00" | "06" | "12" | "18";
  stepHours: number;
}): string {
  const stamp = `${args.date}${args.hour}0000`;
  return `${ECMWF_OPEN_DATA_ROOT}/${args.date}/${args.hour}z/${args.model}/0p25/oper/${stamp}-${args.stepHours}h-oper-fc.index`;
}

export function ecmwfOpenDataGribUrl(args: {
  model: "ifs" | "aifs-single";
  date: string;
  hour: "00" | "06" | "12" | "18";
  stepHours: number;
}): string {
  return ecmwfOpenDataIndexUrl(args).replace(/\.index$/, ".grib2");
}

/** One decoded grid sample. GRIB stays outside the Worker; this is the decoded shape. */
export interface OpenDataSample {
  /**
   * UTC valid time. Millisecond ISO (`2026-10-20T00:00:00.000Z`), or the
   * microsecond/nanosecond stamp cfgrib prints (`2026-10-20T00:00:00.000000000`).
   */
  valid_time: string;
  temp_c?: number | null;
  temp_k?: number | null;
  rh_pct?: number | null;
  dewpoint_c?: number | null;
  dewpoint_k?: number | null;
  wind_kmh?: number | null;
  wind_u_ms?: number | null;
  wind_v_ms?: number | null;
  /** Precipitation during the step that ends at valid_time, millimetres. */
  precip_mm?: number | null;
  /** Accumulated precipitation since the forecast run, millimetres. Differenced when precip_mm is absent. */
  precip_accum_mm?: number | null;
  /** Explicit ECMWF output interval (3h or 6h); absent for legacy samples. */
  precip_interval_hours?: number | null;
}

export interface OpenDataCell {
  lat: number;
  lon: number;
  samples: readonly OpenDataSample[];
}

export interface NoonGridFile {
  date: string;
  timezone: "Asia/Ho_Chi_Minh";
  source: WeatherSource;
  attribution: string;
  cells: NoonWeather[];
}

const MAGNUS_A = 17.625;
const MAGNUS_B = 243.04;

/** Magnus-formula relative humidity from temperature and dewpoint, percent. */
export function relativeHumidityFromDewpoint(tempC: number, dewpointC: number): number {
  const saturation = Math.exp((MAGNUS_A * tempC) / (MAGNUS_B + tempC));
  const vapor = Math.exp((MAGNUS_A * dewpointC) / (MAGNUS_B + dewpointC));
  if (!Number.isFinite(saturation) || saturation === 0) return Number.NaN;
  return Math.min(100, Math.max(0, (100 * vapor) / saturation));
}

interface PreparedSample {
  time: number;
  temp: number | null;
  rh: number | null;
  wind: number | null;
  precip: number | null;
  accumStart: number | null;
  intervalHours: number | null;
}

function finite(value: number | null | undefined): value is number {
  return value != null && Number.isFinite(value);
}

function temperatureC(sample: OpenDataSample): number | null {
  if (finite(sample.temp_c)) return sample.temp_c;
  if (finite(sample.temp_k)) return sample.temp_k - 273.15;
  return null;
}

function dewpointC(sample: OpenDataSample): number | null {
  if (finite(sample.dewpoint_c)) return sample.dewpoint_c;
  if (finite(sample.dewpoint_k)) return sample.dewpoint_k - 273.15;
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function humidity(sample: OpenDataSample): number | null {
  if (finite(sample.rh_pct)) return clamp(sample.rh_pct, 0, 100);
  const temp = temperatureC(sample);
  const dew = dewpointC(sample);
  if (temp == null || dew == null) return null;
  const value = relativeHumidityFromDewpoint(temp, dew);
  return Number.isFinite(value) ? value : null;
}

function windKmh(sample: OpenDataSample): number | null {
  if (finite(sample.wind_kmh)) return sample.wind_kmh;
  if (finite(sample.wind_u_ms) && finite(sample.wind_v_ms)) {
    return Math.hypot(sample.wind_u_ms, sample.wind_v_ms) * 3.6;
  }
  return null;
}

const SAMPLE_FIELDS = [
  "temp_c",
  "temp_k",
  "rh_pct",
  "dewpoint_c",
  "dewpoint_k",
  "wind_kmh",
  "wind_u_ms",
  "wind_v_ms",
  "precip_mm",
  "precip_accum_mm",
  "precip_interval_hours",
] as const;

/**
 * cfgrib prints `datetime64[ns]` as `2026-10-20T00:00:00.000000000` with no
 * zone. Keep the first three fractional digits (milliseconds) and treat a
 * missing zone as UTC. A runtime that rejects more than three digits still
 * parses the normalised form.
 */
export function parseOpenDataTime(value: string): number {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
  if (!match) return Date.parse(value);
  const fraction = (match[3] ?? "").slice(0, 3).padEnd(3, "0");
  return Date.parse(`${match[1]}T${match[2]}.${fraction}${match[4] ?? "Z"}`);
}

/** cfgrib opens one dataset per variable, so one timestep arrives as several samples. */
function mergeByTime(samples: readonly OpenDataSample[]): OpenDataSample[] {
  const merged = new Map<number, OpenDataSample>();
  for (const sample of samples) {
    const time = parseOpenDataTime(sample.valid_time);
    if (!Number.isFinite(time)) continue;
    const stamp = new Date(time).toISOString();
    const prior = merged.get(time);
    if (!prior) {
      merged.set(time, { ...sample, valid_time: stamp });
      continue;
    }
    const next: OpenDataSample = { ...prior, valid_time: stamp };
    for (const field of SAMPLE_FIELDS) {
      if (!finite(next[field]) && finite(sample[field])) next[field] = sample[field];
    }
    merged.set(time, next);
  }
  return [...merged.entries()].sort((a, b) => a[0] - b[0]).map(([, sample]) => sample);
}

/**
 * ECMWF packs total precipitation in metres. One unit is 1/65536 m, which is
 * 0.015625 mm. The 2026-10-20 00z IFS run dips by exactly one unit at 269
 * Vietnam-grid intervals. A negative increment inside 0.1 mm is that noise
 * and counts as dry. A larger drop is an accumulation reset and still
 * invalidates the noon, matching a real restart of the running total.
 */
const PRECIP_PACKING_NOISE_MM = 0.1;

function prepareSamples(samples: readonly OpenDataSample[]): PreparedSample[] {
  const sorted = mergeByTime(samples).map((sample) => ({ sample, time: parseOpenDataTime(sample.valid_time) }));
  let previousAccum: number | null = null;
  let previousAccumTime: number | null = null;
  const prepared: PreparedSample[] = [];
  for (const row of sorted) {
    let precip: number | null = finite(row.sample.precip_mm) ? row.sample.precip_mm : null;
    if (precip != null && precip < 0 && precip >= -PRECIP_PACKING_NOISE_MM) precip = 0;
    let accumStart: number | null = null;
    if (finite(row.sample.precip_accum_mm)) {
      if (precip == null && previousAccum != null) {
        const diff = row.sample.precip_accum_mm - previousAccum;
        if (diff >= 0) {
          precip = diff;
          accumStart = previousAccumTime;
          previousAccum = row.sample.precip_accum_mm;
        } else if (diff >= -PRECIP_PACKING_NOISE_MM) {
          precip = 0;
          accumStart = previousAccumTime;
        } else {
          previousAccum = row.sample.precip_accum_mm;
        }
      } else {
        previousAccum = row.sample.precip_accum_mm;
      }
      previousAccumTime = row.time;
    } else previousAccum = null;
    prepared.push({
      time: row.time,
      temp: temperatureC(row.sample),
      rh: humidity(row.sample),
      wind: windKmh(row.sample),
      precip: precip != null && precip >= 0 ? precip : null,
      accumStart,
      intervalHours: row.sample.precip_interval_hours === 3 || row.sample.precip_interval_hours === 6 ? row.sample.precip_interval_hours : null,
    });
  }
  return prepared;
}

function medianSpacing(samples: readonly PreparedSample[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < samples.length; i++) gaps.push(samples[i].time - samples[i - 1].time);
  if (gaps.length === 0) return Number.POSITIVE_INFINITY;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

function addDays(isoDate: string, days: number): string {
  const time = Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}

function localDate(utcMs: number): string {
  return new Date(utcMs + LOCAL_UTC_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 10);
}

/** 12:00 Asia/Ho_Chi_Minh is 05:00 UTC. */
function localNoonUtc(date: string): number {
  return Date.parse(`${date}T05:00:00Z`);
}

function bracket(samples: readonly PreparedSample[], target: number): { before: PreparedSample; after: PreparedSample } | null {
  let before: PreparedSample | null = null;
  let after: PreparedSample | null = null;
  for (const sample of samples) {
    if (sample.time <= target) before = sample;
    if (sample.time >= target) {
      after = sample;
      break;
    }
  }
  if (!before || !after) return null;
  if (after.time - before.time > 6 * 3_600_000) return null;
  return { before, after };
}

function interpolate(before: PreparedSample, after: PreparedSample, target: number, pick: (sample: PreparedSample) => number | null): number | null {
  const start = pick(before);
  const end = pick(after);
  if (start == null || end == null) return null;
  const span = after.time - before.time;
  if (span <= 0) return start;
  const weight = (target - before.time) / span;
  return start + (end - start) * weight;
}

function instantAtNoon(samples: readonly PreparedSample[], noon: number): { temp: number; rh: number; wind: number } | null {
  const exact = samples.find((sample) => Math.abs(sample.time - noon) <= 10 * 60_000);
  if (exact && exact.temp != null && exact.rh != null && exact.wind != null) {
    return { temp: exact.temp, rh: exact.rh, wind: exact.wind };
  }
  const pair = bracket(samples, noon);
  if (!pair) return null;
  const temp = interpolate(pair.before, pair.after, noon, (sample) => sample.temp);
  const rh = interpolate(pair.before, pair.after, noon, (sample) => sample.rh);
  const wind = interpolate(pair.before, pair.after, noon, (sample) => sample.wind);
  if (temp == null || rh == null || wind == null) return null;
  return { temp, rh, wind };
}

/**
 * Hourly (ERA5): 24 hour-ending totals in (noon−24h, noon].
 * That is 13:00 ICT yesterday through 12:00 ICT today.
 * 3-hourly: integrate overlap with the same noon-to-noon window, assuming
 * uniform rain within each three-hour interval. This is an approximation
 * of the boundary hours, not a shift of the entire window to 06:00 UTC.
 */
function precipEndingAtNoon(samples: readonly PreparedSample[], noon: number, hourly: boolean): number | null {
  const stepFor = (sample: PreparedSample) => (sample.intervalHours ?? (hourly ? 1 : 3)) * 3_600_000;
  const start = noon - 24 * 3_600_000;
  const picked = samples.filter((sample) => sample.time > start && sample.time - stepFor(sample) < noon);
  let total = 0;
  let coveredUntil = start;
  for (const sample of picked) {
    const step = stepFor(sample);
    const from = Math.max(start, sample.time - step);
    const to = Math.min(noon, sample.time);
    // Counts alone cannot detect duplicate timestamps masking missing hours.
    if (from !== coveredUntil || sample.precip == null
      || (sample.accumStart != null && sample.accumStart !== sample.time - step)) return null;
    total += sample.precip * (to - from) / step;
    coveredUntil = to;
  }
  return coveredUntil === noon ? total : null;
}

/**
 * Local-noon temperature, RH, and wind, plus the 24-hour rainfall the
 * Canadian FWI uses. Points that are not on the Vietnam grid are dropped.
 * An incomplete rainfall window is skipped.
 */
export function noonSeriesFromOpenData(cell: OpenDataCell): NoonWeather[] {
  const grid = cellContaining(cell.lat, cell.lon);
  if (!grid) return [];
  const samples = prepareSamples(cell.samples);
  if (samples.length === 0) return [];
  const hourly = medianSpacing(samples) <= 1.5 * 3_600_000;
  const first = localDate(samples[0].time);
  const last = localDate(samples[samples.length - 1].time);
  const out: NoonWeather[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const noon = localNoonUtc(date);
    const instant = instantAtNoon(samples, noon);
    if (!instant) continue;
    const precip = precipEndingAtNoon(samples, noon, hourly);
    if (precip == null) continue;
    out.push({
      cell_id: grid.id,
      lat: grid.lat,
      lon: grid.lon,
      date,
      temp_c: instant.temp,
      // Dewpoint can sit a fraction of a degree above temperature. Magnus
      // already caps that, and an explicit rh_pct above 100 is capped here
      // too. Wind speed is nonnegative; a negative input is calm.
      rh_pct: clamp(instant.rh, 0, 100),
      wind_kmh: Math.max(0, instant.wind),
      precip_mm: precip,
    });
  }
  return out;
}

export function noonGridFile(date: string, source: WeatherSource, cells: readonly NoonWeather[]): NoonGridFile {
  return {
    date,
    timezone: "Asia/Ho_Chi_Minh",
    source,
    attribution: attributionForSource(source),
    cells: cells.map((cell) => ({ ...cell })),
  };
}

export function parseNoonGridFile(body: unknown): NoonGridFile | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Partial<NoonGridFile>;
  if (typeof record.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(record.date) || !Array.isArray(record.cells)) return null;
  const dateMs = Date.parse(`${record.date}T00:00:00Z`);
  if (!Number.isFinite(dateMs) || new Date(dateMs).toISOString().slice(0, 10) !== record.date) return null;
  if (record.timezone !== "Asia/Ho_Chi_Minh") return null;
  const source = record.source;
  if (source !== "ecmwf_ifs" && source !== "ecmwf_aifs" && source !== "era5") return null;
  const seen = new Set<string>();
  for (const cell of record.cells) {
    if (!cell || typeof cell !== "object" || typeof cell.cell_id !== "string") return null;
    const grid = gridCellById(cell.cell_id);
    if (!grid || cell.lat !== grid.lat || cell.lon !== grid.lon || cell.date !== record.date || seen.has(cell.cell_id)) return null;
    if (![cell.temp_c, cell.rh_pct, cell.wind_kmh, cell.precip_mm].every(Number.isFinite)
      || cell.rh_pct < 0 || cell.rh_pct > 100 || cell.wind_kmh < 0 || cell.precip_mm < 0) return null;
    seen.add(cell.cell_id);
  }
  return {
    date: record.date,
    timezone: "Asia/Ho_Chi_Minh",
    source,
    attribution: typeof record.attribution === "string" ? record.attribution : attributionForSource(source),
    cells: record.cells,
  };
}
