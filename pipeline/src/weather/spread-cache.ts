import { r2Keys } from "../export/keys.ts";
import type { ObjectStore } from "../store/types.ts";
import { NOAA_GFS_ATTRIBUTION } from "./gfs.ts";

/** Six hours. The cron is also every six hours, so a fresh object is not fetched again. */
export const SPREAD_TTL_MS = 6 * 60 * 60 * 1000;

/** A failed upstream read expires sooner so the next cron retries. */
export const SPREAD_FAIL_TTL_MS = 60 * 60 * 1000;

export const SPREAD_CELL_LIMIT = 12;

export type SpreadCellRecord = {
  id: string;
  lat: number;
  lon: number;
  temp_c: number;
  rh_pct: number;
  wind_kmh: number;
  wind_from_deg: number;
  model_index: number;
};

export type SpreadCacheFile = {
  source: "noaa_gfs";
  attribution: string;
  fetched_at: string;
  expires_at: string;
  run: string;
  cells: SpreadCellRecord[];
};

export type SpreadApiBody = {
  mode: "cache" | "simulation";
  fresh: boolean;
  source: "noaa_gfs" | null;
  attribution: string | null;
  fetched_at: string | null;
  expires_at: string | null;
  run: string | null;
  cells: SpreadCellRecord[];
};

export function spreadCacheKey(): string {
  return r2Keys.spreadLatest();
}

export function isSpreadCache(value: unknown): value is SpreadCacheFile {
  if (!value || typeof value !== "object") return false;
  const file = value as SpreadCacheFile;
  return file.source === "noaa_gfs" && typeof file.expires_at === "string" && Array.isArray(file.cells);
}

export async function readSpreadCache(objects: Pick<ObjectStore, "getJson">, now: Date): Promise<SpreadCacheFile | null> {
  const stored = await objects.getJson(spreadCacheKey());
  if (!isSpreadCache(stored)) return null;
  if (Date.parse(stored.expires_at) <= now.getTime()) return null;
  return stored;
}

export async function writeSpreadCache(objects: ObjectStore, file: SpreadCacheFile): Promise<void> {
  await objects.putJson(spreadCacheKey(), file);
}

export function emptySpreadFile(now: Date, run: string, ttlMs: number): SpreadCacheFile {
  return {
    source: "noaa_gfs",
    attribution: NOAA_GFS_ATTRIBUTION,
    fetched_at: now.toISOString(),
    expires_at: new Date(now.getTime() + ttlMs).toISOString(),
    run,
    cells: [],
  };
}

/** The map reads this. An empty or expired cache tells the page to use the labelled simulation. */
export function spreadApiBody(file: SpreadCacheFile | null): SpreadApiBody {
  if (!file || file.cells.length === 0) {
    return {
      mode: "simulation",
      fresh: false,
      source: null,
      attribution: null,
      fetched_at: file?.fetched_at ?? null,
      expires_at: file?.expires_at ?? null,
      run: file?.run ?? null,
      cells: [],
    };
  }
  return {
    mode: "cache",
    fresh: true,
    source: "noaa_gfs",
    attribution: file.attribution || NOAA_GFS_ATTRIBUTION,
    fetched_at: file.fetched_at,
    expires_at: file.expires_at,
    run: file.run,
    cells: file.cells,
  };
}

export type ActiveCell = { id: string; lat: number; lon: number; count: number };

/** Snap recent detections to 0.25° cells and keep the busiest ones. */
export function selectActiveCells(points: readonly { lat: number; lon: number }[], limit = SPREAD_CELL_LIMIT): ActiveCell[] {
  const counts = new Map<string, ActiveCell>();
  for (const point of points) {
    if (point.lat < 6.5 || point.lat > 23.5 || point.lon < 102 || point.lon > 117.5) continue;
    const lat = Math.round(point.lat * 4) / 4;
    const lon = Math.round(point.lon * 4) / 4;
    const id = `c${lat.toFixed(2)}_${lon.toFixed(2)}`;
    const row = counts.get(id) ?? { id, lat, lon, count: 0 };
    row.count += 1;
    counts.set(id, row);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, limit);
}
