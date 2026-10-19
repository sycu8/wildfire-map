import { log } from "../log.ts";
import type { ObjectStore } from "../store/types.ts";
import { gfsAsciiUrl, gfsCycle, gfsRequestHeaders, parseGfsAscii, sampleIndex } from "../weather/gfs.ts";
import {
  emptySpreadFile,
  readSpreadCache,
  selectActiveCells,
  SPREAD_FAIL_TTL_MS,
  SPREAD_TTL_MS,
  writeSpreadCache,
  type SpreadCellRecord,
} from "../weather/spread-cache.ts";

export type SpreadRefreshResult = {
  skipped?: boolean;
  reason?: string;
  cells: number;
  run: string;
};

/**
 * Fetch GFS only for grid cells that currently have active fires, then write
 * one R2 object. The public API reads that object and does not call NOMADS.
 */
export async function runSpreadRefresh(args: {
  objects: ObjectStore;
  fetch: typeof fetch;
  now?: Date;
  points: readonly { lat: number; lon: number }[];
}): Promise<SpreadRefreshResult> {
  const now = args.now ?? new Date();
  const cycle = gfsCycle(now);
  const run = `${cycle.date}T${cycle.hour}Z`;
  const fresh = await readSpreadCache(args.objects, now);
  if (fresh) {
    log("info", "spread_cache_fresh", { run: fresh.run, cells: fresh.cells.length });
    return { skipped: true, reason: "fresh", cells: fresh.cells.length, run: fresh.run };
  }
  const cells = selectActiveCells(args.points);
  if (cells.length === 0) {
    await writeSpreadCache(args.objects, emptySpreadFile(now, run, SPREAD_TTL_MS));
    log("info", "spread_no_active_cells", { run });
    return { cells: 0, run, reason: "no_active_cells" };
  }
  const written: SpreadCellRecord[] = [];
  for (const cell of cells) {
    const url = gfsAsciiUrl({ date: cycle.date, hour: cycle.hour, lat: cell.lat, lon: cell.lon });
    try {
      const response = await args.fetch(url, { headers: gfsRequestHeaders() });
      if (!response.ok) {
        log("warn", "spread_gfs_status", { status: response.status, cell: cell.id });
        continue;
      }
      const sample = parseGfsAscii(await response.text());
      if (!sample) {
        log("warn", "spread_gfs_parse", { cell: cell.id });
        continue;
      }
      written.push({
        id: cell.id,
        lat: cell.lat,
        lon: cell.lon,
        temp_c: Math.round(sample.tempC * 10) / 10,
        rh_pct: Math.round(sample.rhPct),
        wind_kmh: Math.round(sample.windKmh * 10) / 10,
        wind_from_deg: Math.round(sample.windFromDeg),
        model_index: sampleIndex(sample),
      });
    } catch (error) {
      log("warn", "spread_gfs_failed", { cell: cell.id, message: error instanceof Error ? error.message : "fetch failed" });
    }
  }
  const ttl = written.length > 0 ? SPREAD_TTL_MS : SPREAD_FAIL_TTL_MS;
  const file = emptySpreadFile(now, run, ttl);
  file.cells = written;
  await writeSpreadCache(args.objects, file);
  log("info", "spread_cache_wrote", { run, cells: written.length, requested: cells.length });
  return { cells: written.length, run, reason: written.length > 0 ? "cached" : "upstream_empty" };
}
