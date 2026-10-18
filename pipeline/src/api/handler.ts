import { PROVINCE_CATALOG } from "../admin/provinces.ts";
import { provinceCollection } from "../boundaries/bundled.ts";
import { PROVINCE_SCOPE_YEARS } from "../config.ts";
import { openMeteoEnabled } from "../flags.ts";
import type { FireRead } from "../store/read.ts";
import { dataSources } from "./meta.ts";
import { parseFireQuery, parseStatsQuery, utcDay, windowBounds, yearsBefore } from "./validate.ts";

export const FIRE_COLUMNS = [
  "lat",
  "lon",
  "frp",
  "confidence",
  "satellite",
  "acq_datetime_utc",
  "province_code",
] as const;

export interface ApiDeps {
  api: FireRead;
  now?: Date;
  openMeteo?: string;
}

export async function routeApi(url: URL, deps: ApiDeps): Promise<Response> {
  if (url.pathname === "/api/fires") return firesResponse(url, deps);
  if (url.pathname === "/api/provinces") return provincesResponse(deps);
  if (url.pathname === "/api/stats") return statsResponse(url, deps);
  if (url.pathname === "/api/meta") return metaResponse(deps);
  return json({ error: "not_found" }, 404);
}

async function firesResponse(url: URL, deps: ApiDeps): Promise<Response> {
  const parsed = parseFireQuery(url.searchParams);
  if (!parsed.ok) return json(parsed.error, 400);
  const bounds = windowBounds(parsed.query.from, parsed.query.to);
  const points = await deps.api.queryFires({
    start: bounds.start,
    end: bounds.end,
    bbox: parsed.query.bbox,
    limit: parsed.query.limit,
  });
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
  const byCode = new Map<string, number>();
  let unassigned = 0;
  for (const row of counts) {
    if (row.province_code == null || row.province_code === "") unassigned += row.count;
    else byCode.set(row.province_code, (byCode.get(row.province_code) ?? 0) + row.count);
  }
  const scope = new Set(scoped);
  const provinces = PROVINCE_CATALOG.map((entry) => ({
    province_code: entry.code,
    code: entry.code,
    name: entry.name_vi,
    name_vi: entry.name_vi,
    count: byCode.get(entry.code) ?? 0,
    in_scope: scope.has(entry.code),
  })).sort((a, b) => a.province_code.localeCompare(b.province_code));
  const known = new Set(provinces.map((province) => province.province_code));
  for (const [code, count] of byCode) {
    if (!known.has(code)) unassigned += count;
  }
  const assigned = provinces.reduce((sum, province) => sum + province.count, 0);
  return json({
    from: parsed.window.from,
    to: parsed.window.to,
    total: assigned + unassigned,
    unassigned,
    last_updated: lastUpdated,
    provinces,
  });
}

async function metaResponse(deps: ApiDeps): Promise<Response> {
  const enabled = openMeteoEnabled(deps.openMeteo);
  const sources = dataSources(enabled);
  const [runs, freshness] = await Promise.all([deps.api.lastRuns(), deps.api.freshness()]);
  return json({
    service: "vn-wildfire",
    open_meteo_enabled: enabled,
    runs: runs.map((run) => ({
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
  if (pathname === "/api/provinces") return 3600;
  if (pathname === "/api/meta") return 120;
  return 300;
}

export function isApiPath(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}
