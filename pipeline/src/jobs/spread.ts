import { log } from "../log.ts";
import type { ObjectStore } from "../store/types.ts";
import { gfsCycle, gfsFilterUrl, gfsRequestHeaders, parseGfsSubset, sampleIndex, type GfsGrid } from "../weather/gfs.ts";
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
 * Fetch one GFS subset for Vietnam, then keep the cells that have active fires.
 * The public API reads the R2 object and does not call NOMADS.
 */
export async function runSpreadRefresh(args: {
  objects: ObjectStore;
  fetch: typeof fetch;
  now?: Date;
  fallback?: (cycle:{date:string;hour:string})=>Promise<Uint8Array|null>;
  points: readonly { lat: number; lon: number }[];
}): Promise<SpreadRefreshResult> {
  const now = args.now ?? new Date();
  const cycle = gfsCycle(now);
  let run = `${cycle.date}T${cycle.hour}Z`;
  const fresh = await readSpreadCache(args.objects, now);
  if (fresh?.cells.length) {
    log("info", "spread_cache_fresh", { run: fresh.run, cells: fresh.cells.length });
    return { skipped: true, reason: "fresh", cells: fresh.cells.length, run: fresh.run };
  }
  const cells = selectActiveCells(args.points);
  if (cells.length === 0) {
    await writeSpreadCache(args.objects, emptySpreadFile(now, run, SPREAD_TTL_MS));
    log("info", "spread_no_active_cells", { run });
    return { cells: 0, run, reason: "no_active_cells" };
  }
  const url = gfsFilterUrl({ date: cycle.date, hour: cycle.hour });
  let grid: GfsGrid | null = null;
  try {
    const response = await args.fetch(url, { headers: gfsRequestHeaders(), signal:AbortSignal.timeout(15000) });
    if (!response.ok) log("warn", "spread_gfs_status", { status: response.status });
    else grid = parseGfsSubset(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    log("warn", "spread_gfs_failed", { message: error instanceof Error ? error.message : "fetch failed" });
  }
  // A local NOAA mirror can supply the same validated GRIB cycle if NOMADS
  // refuses datacentre traffic. Never substitute an old issue for this one.
  if (!grid && args.fallback) {
    const mirrored = await args.fallback(cycle);
    if(mirrored)grid=parseGfsSubset(mirrored);
    if (!grid) {
      const prior = gfsCycle(new Date(now.getTime()-6*3600000));
      const prevUrl = gfsFilterUrl({...prior,stepHours:12});
      try {
        const reply = await args.fetch(prevUrl,{headers:gfsRequestHeaders(),signal:AbortSignal.timeout(15000)});
        if(reply.ok)grid=parseGfsSubset(new Uint8Array(await reply.arrayBuffer()));
        if(grid) run=prior.date+"T"+prior.hour+"Z";
      } catch { /* Leave missing weather explicit. */ }
    }
  }
  if (!grid) {
    await writeSpreadCache(args.objects, emptySpreadFile(now, run, SPREAD_FAIL_TTL_MS));
    log("warn", "spread_gfs_empty", { run, requested: cells.length });
    return { cells: 0, run, reason: "upstream_empty" };
  }
  const written: SpreadCellRecord[] = [];
  for (const cell of cells) {
    const sample = grid.sample(cell.lat, cell.lon);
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
  }
  const ttl = written.length > 0 ? SPREAD_TTL_MS : SPREAD_FAIL_TTL_MS;
  const file = emptySpreadFile(now, run, ttl);
  file.cells = written;
  await writeSpreadCache(args.objects, file);
  log("info", "spread_cache_wrote", { run, cells: written.length, requested: cells.length });
  return { cells: written.length, run, reason: written.length > 0 ? "cached" : "upstream_empty" };
}
