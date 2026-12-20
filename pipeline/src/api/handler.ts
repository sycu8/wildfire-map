import {combinedCounts} from "../store/forest.ts";
import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";
import { provinceCollection } from "../boundaries/bundled.ts";
import { PROVINCE_SCOPE_YEARS } from "../config.ts";
import { chooseImagery, gibsAttribution, parseStoredImagery } from "../filter/imagery.ts";
import {
  LANDCOVER_TEXT,
  publicLabel,
  displayCoordinate,
  formatUtcPlus7,
  localDay,
  provinceNames,
  sensorLabel,
} from "../filter/public.ts";
import { POWER_ATTRIBUTION, fetchPower } from "../filter/power.ts";
import { SON_LA_HISTORY, SON_LA_PROVINCE, susceptibilityFor } from "../filter/sonla.ts";
import { r2Keys } from "../export/keys.ts";
import type { FirePoint, FireRead, ProvinceCount, StoredFire } from "../store/read.ts";
import { provinceWeather, WEATHER_REFRESH_SECONDS } from "../weather/province-current.ts";
import { buildAhpBody } from "./ahp.ts";
import { buildFwiBody } from "./fwi.ts";
import { buildRiskBody } from "./risk.ts";
import { dataSources } from "./meta.ts";
import { loadProvincePage, type ProvincePageDeps } from "../province/page.ts";
import { unitByCode, unitBySlug } from "../province/units.ts";
import type { ObjectStore } from "../store/types.ts";
import { readSpreadCache, spreadApiBody } from "../weather/spread-cache.ts";
import { parseNoonGridFile } from "../weather/opendata.ts";
import { buildDeepDive, sceneBox, usablePoints } from "../deepdive/build.ts";
import type { OsmTiles } from "../deepdive/osm.ts";
import { sceneGrids, type OpenTiff } from "../deepdive/scene.ts";
import type { VerifiedFireSource } from "../deepdive/types.ts";
import { log } from "../log.ts";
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
  "verified",
] as const;

export interface ResponseCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface ApiDeps extends ProvincePageDeps {
  provinceCodes?: (since:string) => Promise<string[]>;
  api: FireRead;
  now?: Date;
  /** R2. Reads use getJson only. GET /api/spread does not call NOMADS. */
  objects?: Pick<ObjectStore, "getJson"> | null;
  weatherFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  cache?: ResponseCacheLike | null;
  /** Verified fires for the deep dive: D1 `news_matches` in production, fixtures in demo mode. */
  verified?: VerifiedFireSource | null;
  /** Bundled OSM context tiles (web/public/osm/v1). */
  osm?: OsmTiles | null;
  /** Range reader for the Copernicus DEM and WorldCover COGs of the 3D scene. */
  openTiff?: OpenTiff | null;
  /** Same distance the Worker passed into classification. Missing means 5. */
  builtUpKm?: number;
}

export async function routeApi(url: URL, deps: ApiDeps): Promise<Response> {
  if (url.pathname === "/api/detections" || url.pathname === "/api/fires") return detectionsResponse(url, deps);
  if (url.pathname === "/api/heat") return heatResponse(url, deps);
  if (url.pathname === "/api/provinces") return provincesResponse(deps);
  if (url.pathname === "/api/stats") return statsResponse(url, deps);
  if (url.pathname === "/api/meta") return metaResponse(deps);
  if (url.pathname === "/api/fwi") return fwiResponse(url, deps);
  if (url.pathname === "/api/risk") return riskResponse(url, deps);
  if (url.pathname === "/api/ahp") return ahpResponse(url);
  if (url.pathname === "/api/filter-summary") return summaryResponse(url, deps);
  if (url.pathname === "/api/notices") return noticesResponse(url, deps);
  if (url.pathname === "/api/spread") return spreadResponse(deps);
  const verified = /^\/api\/verified-fires\/([A-Za-z0-9_-]{1,96})(\/scene)?$/.exec(url.pathname);
  if (verified) return verified[2] ? verifiedSceneResponse(verified[1], deps) : verifiedFireResponse(verified[1], deps);
  const fireId = firePathId(url.pathname);
  if (fireId) return fireResponse(fireId, deps);
  const weather = /^\/api\/tinh\/([a-z0-9]+(?:-[a-z0-9]+)*)\/weather$/.exec(url.pathname);
  if (weather) {
    if (url.search || !unitBySlug(weather[1])) return json({error:"not_found"},404);
    const current = await provinceWeather(weather[1], deps.weatherFetch, deps.now);
    return current ? json(current) : json({error:"weather_unavailable"},503);
  }
  const provincePage = /^\/api\/tinh\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(url.pathname);
  if (provincePage) return provincePageResponse(provincePage[1], deps);
  return json({ error: "not_found" }, 404);
}

async function spreadResponse(deps: ApiDeps): Promise<Response> {
  const now = deps.now ?? new Date();
  const body = spreadApiBody(deps.objects ? await readSpreadCache(deps.objects, now) : null);
  return json(body, 200, { "x-spread-mode": body.mode });
}

async function verifiedFireResponse(id: string, deps: ApiDeps): Promise<Response> {
  const fire = deps.verified ? await deps.verified.get(id) : null;
  if (!fire) return json({ error: "not_found" }, 404);
  const now = deps.now ?? new Date();
  const spread = deps.objects ? await readSpreadCache(deps.objects, now).catch(() => null) : null;
  const noon = deps.objects
    ? parseNoonGridFile(await deps.objects.getJson(r2Keys.weatherNoon(localDay(now.toISOString()))).catch(() => null))
    : null;
  const body = await buildDeepDive(fire, { now, spread, noon, osm: deps.osm ?? null });
  if (!body) return json({ error: "not_found" }, 404);
  return json(body);
}

async function verifiedSceneResponse(id: string, deps: ApiDeps): Promise<Response> {
  const fire = deps.verified ? await deps.verified.get(id) : null;
  const points = fire ? usablePoints(fire.points) : [];
  if (!fire || points.length === 0) return json({ error: "not_found" }, 404);
  const { bbox } = sceneBox(points);
  if (!deps.openTiff) return json({ error: "scene_unavailable" }, 503);
  const grids = await sceneGrids(id, bbox, deps.openTiff, (what, error) =>
    log("warn", "scene_grid_failed", { id, what, message: error instanceof Error ? error.message : "unknown" }),
  );
  // Only 200 and 404 are cached, so a failed read is retried on the next request.
  if (!grids.dem && !grids.landcover) return json({ error: "scene_unavailable" }, 503);
  return json(grids);
}

function firePathId(pathname: string): string | null {
  if (!pathname.startsWith("/api/fire/")) return null;
  const id = decodeURIComponent(pathname.slice("/api/fire/".length));
  if (!id || id.includes("/")) return null;
  return id;
}

async function provincePageResponse(slug: string, deps: ApiDeps): Promise<Response> {
  const page = await loadProvincePage(slug, deps);
  if (!page) return json({ error: "not_found" }, 404);
  return json(page);
}

async function noticesResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const slug = url.searchParams.get("province") ?? "";
  if (!unitBySlug(slug)) return json({ error: "invalid_province", param: "province" }, 400);
  const notices = deps.notices ? await deps.notices.forSlug(slug) : [];
  return json({ province_slug: slug, notices });
}

/** Day-only API calls keep their UTC contract. Rolling presets use one shared cutoff for points, totals and cells. */
function mapBounds(url: URL, from:string, to:string) {
 const fallback=windowBounds(from,to);
 const period=url.searchParams.get("period");
 const days=period==="24h"?1:period==="7d"?7:period==="30d"?30:0;
 const end=Number(url.searchParams.get("asof"));
 if(!days||!Number.isSafeInteger(end)||end<Date.parse(fallback.end)-2*86400000||end>Date.parse(fallback.end))return fallback;
 const iso=(t:number)=>new Date(t).toISOString().replace(".000Z","Z");
 return {start:iso(end-days*86400000),end:iso(end)};
}

// Preserve the existing FIRMS-only contract for historical/selected queries and old clients.
function combined(url:URL,bounds:{start:string;end:string}){
  return url.searchParams.get("sources")==="combined" && !url.searchParams.has("filter") &&
    ["24h","7d","30d"].includes(url.searchParams.get("period")??"") &&
    Date.parse(bounds.end)-Date.parse(bounds.start)<=31*86400000;
}
async function detectionsResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseFireQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = mapBounds(url,parsed.query.from, parsed.query.to);
  const province = url.searchParams.get("province");
  if (province !== null && !/^\d{2,3}$/.test(province)) return json({ error: "invalid_province" }, 400);
  const query = {
    ...(province ? { province } : {}),
    start: bounds.start,
    end: bounds.end,
    bbox: parsed.query.bbox,
    limit: parsed.query.limit,
  };
  const loaded = await readOrRetry(async () => {
    const page = deps.api.queryFires({...query, limit: query.limit + 1});
    return Promise.all([
      page.then(rows => rows.slice(0, query.limit)),
      page.then(rows => rows.length > query.limit ? deps.api.countFires(query) : rows.length),
      page.then(rows => rows.length <= query.limit ? rows.filter(row => row.verified)
        : deps.api.verifiedFires?.(query) ?? []),
      landcoverFlag(deps.api, bounds.start, bounds.end),
      combined(url,bounds)?deps.api.forestPasses?.(query):undefined,
    ]);
  });
  if (loaded === "unavailable") return unavailable("detections_unavailable");
  const [points, total, highlights, landcoverPending,pcccr] = loaded;
  return json({
    ...(pcccr?{pcccr,combined_total:total+pcccr.filter(p=>!p.firmsProvince).length}:{}),
    cols: FIRE_COLUMNS,
    rows: points.map((point) => fireRow(point)),
    verified: highlights.map((point) => fireRow(point)),
    total,
    truncated: total > points.length,
    limit: parsed.query.limit,
    landcoverPending,
  });
}

async function heatResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseHeatQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = mapBounds(url,parsed.window.from, parsed.window.to);
  if (url.searchParams.get("format") === "points") {
    if (!deps.api.mapPoints) return unavailable("detections_unavailable");
    const points = await deps.api.mapPoints({ ...bounds, bbox: parsed.bbox });
    return points === null ? json({error: "split_window"}, 413) : json({points});
  }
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
    landcoverPending: await landcoverFlag(deps.api, bounds.start, bounds.end),
  });
}

async function provincesResponse(deps: ApiDeps): Promise<Response> {
  const since = scopeStart(deps.now ?? new Date());
  const codes = await (deps.provinceCodes ?? deps.api.provincesSince.bind(deps.api))(`${since}T00:00:00Z`);
  return json(provinceCollection(new Set(codes), since));
}

/** Seconds a client should wait before calling again while D1 is mid-import. */
const IMPORT_RETRY_AFTER = "30";

function unavailable(error: "stats_unavailable" | "meta_unavailable" | "detections_unavailable"): Response {
  return json({ error }, 503, { "Retry-After": IMPORT_RETRY_AFTER });
}

async function readOrRetry<T>(read: () => Promise<T>): Promise<T | "unavailable"> {
  try {
    return await read();
  } catch (error) {
    // Replaying the whole fan-out inside a D1 overload window makes it worse.
    if (/D1 DB is overloaded/i.test(String(error))) return "unavailable";
    try {
      return await read();
    } catch {
      return "unavailable";
    }
  }
}

async function statsResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseStatsQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = mapBounds(url,parsed.window.from, parsed.window.to);
  const since = `${scopeStart(deps.now ?? new Date())}T00:00:00Z`;
  const read = () =>
    Promise.all([
      deps.api.counts(bounds.start, bounds.end),
      deps.api.lastUpdated(),
      deps.provinceCodes ? deps.provinceCodes(since) : deps.api.provincesSince(since),
      combined(url,bounds)?deps.api.forestPasses?.(bounds):undefined,
      deps.api.totalsFrom ? deps.api.totalsFrom(bounds.start, bounds.end) : Promise.resolve("detections" as const),
    ]);
  const loaded = await readOrRetry(read);
  if (loaded === "unavailable") return unavailable("stats_unavailable");
  const [firms, lastUpdated, scoped, pcccr, totalsFrom] = loaded;
  const counts=pcccr?combinedCounts(firms,pcccr):firms;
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
  const known = new Set<string>([...PROVINCE_CATALOG.map((entry) => entry.code), ...ARCHIPELAGOS.map((entry) => entry.id)]);
  let unassigned = 0;
  let unassignedFrp = 0;
  let unassignedMax: number | null = null;
  for (const [code, row] of byCode) {
    if (code !== "" && known.has(code)) continue;
    unassigned += row.count;
    unassignedFrp += row.frp_sum;
    unassignedMax = maxFrp(unassignedMax, row.frp_max);
  }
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
      const zone = unitByCode(island.id);
      return {
        id: island.id,
        province_code: island.id,
        code: island.id,
        name: zone?.full_name_vi ?? island.name_vi,
        name_vi: zone?.full_name_vi ?? island.name_vi,
        name_en: zone?.full_name_en ?? island.name_en,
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
  const totalFrp = provinces.reduce((sum, province) => sum + province.frp_sum, 0) + unassignedFrp;
  return json({
    from: parsed.window.from,
    to: parsed.window.to,
    total: assigned + unassigned,
    ...(pcccr?{sources:{firms:firms.reduce((s,p)=>s+p.count,0),pcccr:pcccr.length,overlap:pcccr.filter(p=>p.firmsProvince).length}}:{}),
    total_frp: totalFrp,
    unassigned,
    unassigned_frp: unassignedFrp,
    unassigned_frp_max: unassignedMax,
    last_updated: lastUpdated,
    totals_from: totalsFrom,
    provinces,
    landcoverPending: await landcoverFlag(deps.api, bounds.start, bounds.end),
  });
}

async function landcoverFlag(api: FireRead, start: string, end: string): Promise<boolean> {
  return api.landcoverPending ? api.landcoverPending(start, end) : false;
}

function maxFrp(left: number | null, right: number | null): number | null {
  if (left == null) return right;
  if (right == null) return left;
  return Math.max(left, right);
}

async function fwiResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const result = await buildFwiBody(url, { now: deps.now, objects: deps.objects });
  return json(result.body, result.status);
}

async function riskResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const result = await buildRiskBody(url, { now: deps.now, objects: deps.objects });
  return json(result.body, result.status);
}

function ahpResponse(url: URL): Response {
  if (url.searchParams.get("debug") !== "1") return json({ error: "not_found" }, 404);
  const result = buildAhpBody();
  return json(result.body, result.status);
}

async function metaResponse(deps: ApiDeps): Promise<Response> {
  const sources = dataSources();
  const loaded = await readOrRetry(() => deps.api.freshness());
  if (loaded === "unavailable") return unavailable("meta_unavailable");
  const { latest_detection_utc, backfill, crons } = loaded;
  return json({
    service: "vn-wildfire",
    freshness: {
      latest_detection_utc,
      backfill: backfill && { from: backfill.from, to: backfill.to },
      crons: crons.map(({ job, finished_at, status }) => ({ job, finished_at, status })),
    },
    sources,
    attribution: sources.map((source) => source.attribution),
    province_scope: `A province is in_scope when it has at least one detection in the last ${PROVINCE_SCOPE_YEARS} years.`,
    builtup_min_distance_km: deps.builtUpKm || 5,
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
    point.verified ? 1 : 0,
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
  const label = publicLabel(fire.label);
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
    commune_vi: fire.commune_vi,
    commune_en: fire.commune_en,
    district_vi: fire.district_vi,
    district_en: fire.district_en,
    landcover_class: fire.landcover_class,
    forest_type_vi: cover?.vi ?? null,
    forest_type_en: cover?.en ?? null,
    label: label.label,
    label_vi: label.vi,
    label_en: label.en,
    forest_susceptibility: susceptibilityFor(fire.province_code, fire.landcover_class),
    historical_record: fire.province_code === SON_LA_PROVINCE ? SON_LA_HISTORY : null,
    weather,
    imagery,
    burned_area_ha: null,
    news: fire.news,
    verified_fire_id: deps.verified && fire.id ? await deps.verified.idForDetection(fire.id) : null,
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
  if (pathname === "/api/notices") return 0;
  if (/^\/api\/tinh\/[^/]+\/weather$/.test(pathname)) return WEATHER_REFRESH_SECONDS;
  if (pathname.startsWith("/api/tinh/")) return 60;
  if (pathname === "/api/provinces") return 3600;
  if (pathname === "/api/meta") return 120;
  if (pathname === "/api/fwi" || pathname === "/api/risk") return 600;
  if (pathname === "/api/ahp") return 0;
  if (pathname === "/api/filter-summary") return 300;
  if (pathname.startsWith("/api/fire/")) return 300;
  if (/^\/api\/verified-fires\/[^/]+\/scene$/.test(pathname)) return 604_800;
  if (pathname.startsWith("/data/")) return 86_400;
  return 300;
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}
