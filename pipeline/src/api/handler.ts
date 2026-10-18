import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";
import { provinceCollection } from "../boundaries/bundled.ts";
import { PROVINCE_SCOPE_YEARS } from "../config.ts";
import { chooseImagery, gibsAttribution, parseStoredImagery } from "../filter/imagery.ts";
import {
  LABEL_TEXT,
  LANDCOVER_TEXT,
  displayCoordinate,
  formatUtcPlus7,
  localDay,
  provinceNames,
  sensorLabel,
} from "../filter/public.ts";
import { POWER_ATTRIBUTION, fetchPower } from "../filter/power.ts";
import { SON_LA_HISTORY, SON_LA_PROVINCE, susceptibilityFor } from "../filter/sonla.ts";
import { r2Keys } from "../export/keys.ts";
import { openMeteoEnabled } from "../flags.ts";
import type { FirePoint, FireRead, ProvinceCount, StoredFire } from "../store/read.ts";
import { dataSources } from "./meta.ts";
import { parseDateWindow, parseFireQuery, parseHeatQuery, parseStatsQuery, utcDay, windowBounds, yearsBefore } from "./validate.ts";

export const FIRE_COLUMNS = [
  "lat",
  "lon",
  "frp",
  "confidence",
  "satellite",
  "acq_datetime_utc",
  "province_code",
  "id",
  "label",
] as const;

export interface JsonStore {
  getJson(key: string): Promise<unknown>;
}

export interface ResponseCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface ApiDeps {
  api: FireRead;
  now?: Date;
  openMeteo?: string;
  objects?: JsonStore | null;
  weatherFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  cache?: ResponseCacheLike | null;
}

export async function routeApi(url: URL, deps: ApiDeps): Promise<Response> {
  if (url.pathname === "/api/detections" || url.pathname === "/api/fires") return detectionsResponse(url, deps);
  if (url.pathname === "/api/heat") return heatResponse(url, deps);
  if (url.pathname === "/api/provinces") return provincesResponse(deps);
  if (url.pathname === "/api/stats") return statsResponse(url, deps);
  if (url.pathname === "/api/meta") return metaResponse(deps);
  if (url.pathname === "/api/filter-summary") return summaryResponse(url, deps);
  const fireId = firePathId(url.pathname);
  if (fireId) return fireResponse(fireId, deps);
  return json({ error: "not_found" }, 404);
}

function firePathId(pathname: string): string | null {
  if (!pathname.startsWith("/api/fire/")) return null;
  const id = decodeURIComponent(pathname.slice("/api/fire/".length));
  if (!id || id.includes("/")) return null;
  return id;
}

async function detectionsResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseFireQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = windowBounds(parsed.query.from, parsed.query.to);
  const query = {
    start: bounds.start,
    end: bounds.end,
    bbox: parsed.query.bbox,
    limit: parsed.query.limit,
  };
  const all = await deps.api.queryFires({ ...query, limit: Number.MAX_SAFE_INTEGER });
  const points = all.slice(0, parsed.query.limit);
  return json({
    cols: FIRE_COLUMNS,
    rows: points.map((point) => fireRow(point)),
    total: all.length,
    truncated: all.length > points.length,
    limit: parsed.query.limit,
  });
}

async function heatResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseHeatQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = windowBounds(parsed.window.from, parsed.window.to);
  const bins = await deps.api.heat({
    start: bounds.start,
    end: bounds.end,
    bbox: parsed.bbox,
    cell: parsed.cell,
  });
  return json({
    from: parsed.window.from,
    to: parsed.window.to,
    cell: parsed.cell,
    bbox: parsed.bbox
      ? [parsed.bbox.minLon, parsed.bbox.minLat, parsed.bbox.maxLon, parsed.bbox.maxLat]
      : null,
    bins,
  });
}

async function provincesResponse(deps: ApiDeps): Promise<Response> {
  const since = scopeStart(deps.now ?? new Date());
  const codes = await deps.api.provincesSince(`${since}T00:00:00Z`);
  return json(provinceCollection(new Set(codes), since));
}

async function statsResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseStatsQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = windowBounds(parsed.window.from, parsed.window.to);
  const [counts, lastUpdated, scoped] = await Promise.all([
    deps.api.counts(bounds.start, bounds.end),
    deps.api.lastUpdated(),
    deps.api.provincesSince(`${scopeStart(deps.now ?? new Date())}T00:00:00Z`),
  ]);
  const byCode = new Map<string, ProvinceCount>();
  for (const row of counts) {
    const key = row.province_code == null || row.province_code === "" ? "" : row.province_code;
    const prev = byCode.get(key);
    if (!prev) byCode.set(key, { ...row, province_code: key === "" ? null : key });
    else {
      prev.count += row.count;
      prev.frp_sum += row.frp_sum;
      prev.frp_max = maxFrp(prev.frp_max, row.frp_max);
    }
  }
  const scope = new Set(scoped);
  const provinces = PROVINCE_CATALOG.flatMap((entry) => {
    const row = byCode.get(entry.code);
    const unit = {
      id: entry.code,
      province_code: entry.code,
      code: entry.code,
      name: entry.name_vi,
      name_vi: entry.name_vi,
      name_en: entry.name_en,
      parent_id: null as string | null,
      count: row?.count ?? 0,
      frp_sum: row?.frp_sum ?? 0,
      frp_max: row?.frp_max ?? null,
      in_scope: scope.has(entry.code),
    };
    const islands = ARCHIPELAGOS.filter((island) => island.parent_id === entry.code).map((island) => {
      const islandRow = byCode.get(island.id);
      return {
        id: island.id,
        province_code: island.id,
        code: island.id,
        name: island.name_vi,
        name_vi: island.name_vi,
        name_en: island.name_en,
        parent_id: island.parent_id,
        count: islandRow?.count ?? 0,
        frp_sum: islandRow?.frp_sum ?? 0,
        frp_max: islandRow?.frp_max ?? null,
        in_scope: scope.has(island.id),
      };
    });
    return [unit, ...islands];
  });
  const assigned = provinces.reduce((sum, province) => sum + province.count, 0);
  const totalFrp = provinces.reduce((sum, province) => sum + province.frp_sum, 0);
  return json({
    from: parsed.window.from,
    to: parsed.window.to,
    total: assigned,
    total_frp: totalFrp,
    unassigned: 0,
    unassigned_frp: 0,
    unassigned_frp_max: null,
    last_updated: lastUpdated,
    provinces,
  });
}

function maxFrp(left: number | null, right: number | null): number | null {
  if (left == null) return right;
  if (right == null) return left;
  return Math.max(left, right);
}

async function metaResponse(deps: ApiDeps): Promise<Response> {
  const enabled = openMeteoEnabled(deps.openMeteo);
  const sources = dataSources(enabled);
  const [runs, freshness] = await Promise.all([deps.api.lastRuns(), deps.api.freshness()]);
  return json({
    service: "vn-wildfire",
    open_meteo_enabled: enabled,
    runs: runs
      .filter((run) => !run.source.includes("/"))
      .slice(0, 10)
      .map((run) => ({
        source: run.source,
        job: run.job,
        started_at: run.started_at,
        finished_at: run.finished_at,
        status: run.status,
      })),
    freshness,
    sources,
    attribution: sources.map((source) => source.attribution),
    province_scope: `A province is in_scope when it has at least one detection in the last ${PROVINCE_SCOPE_YEARS} years.`,
  });
}

function scopeStart(now: Date): string {
  return yearsBefore(utcDay(now), PROVINCE_SCOPE_YEARS);
}

function fireRow(point: FirePoint): unknown[] {
  return [
    point.lat,
    point.lon,
    point.frp,
    point.confidence,
    point.satellite,
    point.acq_datetime_utc,
    point.province_code,
    point.id ?? "",
    point.label ?? "heat",
  ];
}

async function summaryResponse(url: URL, deps: ApiDeps): Promise<Response> {
  if (!deps.api.filterSummary) return json({ error: "not_found" }, 404);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const hasFrom = from != null && from !== "";
  const hasTo = to != null && to !== "";
  if (hasFrom !== hasTo) return json({ error: "invalid_date", param: hasFrom ? "to" : "from" }, 400);
  if (!hasFrom) return json(await deps.api.filterSummary());
  const parsed = parseDateWindow(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = windowBounds(parsed.window.from, parsed.window.to);
  return json(await deps.api.filterSummary(bounds.start, bounds.end));
}

async function fireResponse(id: string, deps: ApiDeps): Promise<Response> {
  if (!deps.api.getFire) return json({ error: "not_found" }, 404);
  const fire = await deps.api.getFire(id);
  if (!fire) return json({ error: "not_found" }, 404);
  return json(await firePayload(fire, deps));
}

export async function firePayload(fire: StoredFire, deps: ApiDeps): Promise<Record<string, unknown>> {
  const names = provinceNames(fire.province_code);
  const cover =
    fire.landcover_class == null
      ? { vi: "chưa rõ", en: "unknown" }
      : LANDCOVER_TEXT[fire.landcover_class] ?? null;
  const label = LABEL_TEXT[fire.label];
  const day = localDay(fire.acq_datetime_utc);
  const weather = deps.weatherFetch ? await fetchPower(fire.lat, fire.lon, day, deps.weatherFetch, deps.cache) : null;
  let stored = parseStoredImagery(fire.stac_json);
  if (!stored && fire.event_id && deps.objects) {
    stored = parseStoredImagery(await deps.objects.getJson(r2Keys.stac(fire.event_id)));
  }
  const imagery = chooseImagery(stored, fire.lat, fire.lon, fire.acq_datetime_utc, deps.now ?? new Date());
  return {
    id: fire.id,
    time_utc: fire.acq_datetime_utc,
    time_utc7: formatUtcPlus7(fire.acq_datetime_utc),
    timezone: "Asia/Ho_Chi_Minh",
    satellite: fire.satellite,
    instrument: fire.instrument,
    sensor: sensorLabel(fire.satellite, fire.instrument),
    confidence: fire.confidence,
    frp: fire.frp,
    lat: fire.lat,
    lon: fire.lon,
    display_lat: displayCoordinate(fire.lat),
    display_lon: displayCoordinate(fire.lon),
    coordinate_decimals: 4,
    province_code: fire.province_code,
    province_name_vi: names.vi,
    province_name_en: names.en,
    district: fire.district,
    landcover_class: fire.landcover_class,
    forest_type_vi: cover?.vi ?? null,
    forest_type_en: cover?.en ?? null,
    label: fire.label,
    label_vi: label.vi,
    label_en: label.en,
    forest_susceptibility: susceptibilityFor(fire.province_code, fire.landcover_class),
    historical_record: fire.province_code === SON_LA_PROVINCE ? SON_LA_HISTORY : null,
    weather,
    imagery,
    burned_area_ha: null,
    news: fire.news,
    attribution: {
      gibs: gibsAttribution(),
      power: POWER_ATTRIBUTION,
    },
  };
}

export function json(body: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

export function cacheSeconds(pathname: string): number {
  if (pathname === "/api/provinces") return 3600;
  if (pathname === "/api/meta") return 120;
  if (pathname === "/api/filter-summary") return 300;
  if (pathname.startsWith("/api/fire/")) return 300;
  if (pathname.startsWith("/data/")) return 86_400;
  return 300;
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}
