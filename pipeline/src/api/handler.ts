import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";
import { provinceCollection } from "../boundaries/bundled.ts";
import { PROVINCE_SCOPE_YEARS } from "../config.ts";
import { openMeteoEnabled } from "../flags.ts";
import type { FireRead, ProvinceCount } from "../store/read.ts";
import { dataSources } from "./meta.ts";
import { loadProvincePage, type ProvincePageDeps } from "../province/page.ts";
import { unitByCode, unitBySlug } from "../province/units.ts";
import type { ObjectStore } from "../store/types.ts";
import { readSpreadCache, spreadApiBody } from "../weather/spread-cache.ts";
import { parseFireQuery, parseHeatQuery, parseStatsQuery, utcDay, windowBounds, yearsBefore } from "./validate.ts";

export const FIRE_COLUMNS = [
  "lat",
  "lon",
  "frp",
  "confidence",
  "satellite",
  "acq_datetime_utc",
  "province_code",
] as const;

export interface ApiDeps extends ProvincePageDeps {
  api: FireRead;
  now?: Date;
  openMeteo?: string;
  /** R2 cache for GET /api/spread. The route never calls the weather upstream. */
  objects?: ObjectStore | null;
}

export async function routeApi(url: URL, deps: ApiDeps): Promise<Response> {
  if (url.pathname === "/api/detections" || url.pathname === "/api/fires") return detectionsResponse(url, deps);
  if (url.pathname === "/api/heat") return heatResponse(url, deps);
  if (url.pathname === "/api/provinces") return provincesResponse(deps);
  if (url.pathname === "/api/stats") return statsResponse(url, deps);
  if (url.pathname === "/api/meta") return metaResponse(deps);
  if (url.pathname === "/api/notices") return noticesResponse(url, deps);
  if (url.pathname === "/api/spread") return spreadResponse(deps);
  const provincePage = /^\/api\/tinh\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(url.pathname);
  if (provincePage) return provincePageResponse(provincePage[1], deps);
  return json({ error: "not_found" }, 404);
}

async function spreadResponse(deps: ApiDeps): Promise<Response> {
  const now = deps.now ?? new Date();
  if (!deps.objects) return json(spreadApiBody(null));
  const file = await readSpreadCache(deps.objects, now);
  return json(spreadApiBody(file));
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
  const [points, total] = await Promise.all([deps.api.queryFires(query), deps.api.countFires(query)]);
  return json({
    cols: FIRE_COLUMNS,
    rows: points.map((point) => [
      point.lat,
      point.lon,
      point.frp,
      point.confidence,
      point.satellite,
      point.acq_datetime_utc,
      point.province_code,
    ]),
    total,
    truncated: total > points.length,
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

/** Seconds a client should wait before calling again while D1 is mid-import. */
const IMPORT_RETRY_AFTER = "30";

function unavailable(error: "stats_unavailable" | "meta_unavailable"): Response {
  return json({ error }, 503, { "Retry-After": IMPORT_RETRY_AFTER });
}

async function readOrRetry<T>(read: () => Promise<T>): Promise<T | "unavailable"> {
  try {
    return await read();
  } catch {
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
  const bounds = windowBounds(parsed.window.from, parsed.window.to);
  const since = `${scopeStart(deps.now ?? new Date())}T00:00:00Z`;
  const read = () =>
    Promise.all([
      deps.api.counts(bounds.start, bounds.end),
      deps.api.lastUpdated(),
      deps.api.provincesSince(since),
      deps.api.totalsFrom ? deps.api.totalsFrom(bounds.start, bounds.end) : Promise.resolve("detections" as const),
    ]);
  const loaded = await readOrRetry(read);
  if (loaded === "unavailable") return unavailable("stats_unavailable");
  const [counts, lastUpdated, scoped, totalsFrom] = loaded;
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
    total_frp: totalFrp,
    unassigned,
    unassigned_frp: unassignedFrp,
    unassigned_frp_max: unassignedMax,
    last_updated: lastUpdated,
    totals_from: totalsFrom,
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
  const loaded = await readOrRetry(() => Promise.all([deps.api.lastRuns(), deps.api.freshness()]));
  if (loaded === "unavailable") return unavailable("meta_unavailable");
  const [runs, freshness] = loaded;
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

export function json(body: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(body), { status, headers });
}

export function cacheSeconds(pathname: string): number {
  if (pathname === "/api/notices") return 0;
  if (pathname.startsWith("/api/tinh/")) return 60;
  if (pathname === "/api/provinces") return 3600;
  if (pathname === "/api/meta") return 120;
  if (pathname.startsWith("/data/")) return 86_400;
  return 300;
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}
