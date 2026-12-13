import { assignProvinceCodes } from "../admin/provinces.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import {
  BUILTUP_MIN_DISTANCE_KM,
  CRON_FIRMS,
  FIRMS_BUDGET_MS,
  FIRMS_DAY_RANGE,
  FIRMS_MAX_NEW_ROWS,
  STAC_EVENTS_PER_RUN,
  nrtSources,
} from "../config.ts";
import { clusterDetections } from "../cluster/cluster.ts";
import { dailyStats } from "../cluster/stats.ts";
import { eventDetailGeoJson, eventsToGeoJson } from "../export/geojson.ts";
import { r2Keys } from "../export/keys.ts";
import { fetchFirmsAreaCsv } from "../firms/fetch.ts";
import { parseFirmsCsv } from "../firms/parse.ts";
import { log } from "../log.ts";
import { withDeadline } from "../net/deadline.ts";
import { lookupBeforeAfter } from "../sentinel/stac.ts";
import type { ObjectStore, FireStore } from "../store/types.ts";
import type { Detection, FireEvent } from "../types.ts";

/**
 * First instant of the country backfill. The one-off fill script starts here.
 * The firms cron does not recompute this span.
 */
export const FILTER_RECOMPUTE_SINCE = "2021-01-01T00:00:00.000Z";

export interface FirmsJobResult {
  cron: string;
  skipped: boolean;
  reason?: string;
  sourcesAttempted: number;
  sourcesFailed: string[];
  parsed: number;
  inserted: number;
  droppedNonVegetation: number;
  duplicates: number;
  rejected: number;
  events: number;
  imageryLookups: number;
  /** Rows left for a later cron: already past FIRMS_MAX_NEW_ROWS, or the budget ran out. */
  deferred: number;
  /** Cooperative wall-time budget reached; synchronous work cannot be preempted. */
  budgetHit: boolean;
  stage?: string;
}

interface FirmsJobArgs {
  store: FireStore;
  objects: ObjectStore;
  fetch: typeof fetch;
  mapKey: string | undefined;
  now?: Date;
  /** Default true: VIIRS S-NPP, NOAA-20, NOAA-21, and MODIS. */
  includeNoaa?: boolean;
  /** Wall clock for the budget. Tests pass a fake. Production uses Date.now. */
  clock?: () => number;
  budgetMs?: number;
  maxNewRows?: number;
  /** Forest points closer than this are `near_built_up`. The Worker reads it once from env. */
  builtUpKm?: number;
  queueExports?: (events: FireEvent[], members: Map<string,Detection[]>, stamp: string) => Promise<void>;
  filterPending?: (stamp: string, done: boolean) => Promise<void>;
  onProgress?: (stage: string) => Promise<void>;
  onSource?: (source: string, status: string, detail: { observations: number; latest_observation_utc: string | null }) => Promise<void>;
}

export async function runFirmsIncremental(args: FirmsJobArgs): Promise<FirmsJobResult> {
  return withDeadline(async (signal) => {
    const fetchImpl = args.fetch;
    const boundedFetch: typeof fetch = (input, init) => {
      const parent = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      return fetchImpl(input, { ...init, signal: parent ? AbortSignal.any([signal, parent]) : signal });
    };
    return runWithinBudget({ ...args, fetch: boundedFetch });
  }, args.budgetMs ?? FIRMS_BUDGET_MS);
}

async function runWithinBudget(args: FirmsJobArgs): Promise<FirmsJobResult> {
  const now = args.now ?? new Date();
  const sources = nrtSources(args.includeNoaa !== false);
  const base: FirmsJobResult = {
    cron: CRON_FIRMS,
    skipped: false,
    sourcesAttempted: sources.length,
    sourcesFailed: [],
    parsed: 0,
    inserted: 0,
    droppedNonVegetation: 0,
    duplicates: 0,
    rejected: 0,
    events: 0,
    imageryLookups: 0,
    deferred: 0,
    budgetHit: false,
  };
  const clock = args.clock ?? Date.now;
  const startedMs = clock();
  const budgetMs = args.budgetMs ?? FIRMS_BUDGET_MS;
  const maxNew = args.maxNewRows ?? FIRMS_MAX_NEW_ROWS;
  const builtUpKm = args.builtUpKm ?? BUILTUP_MIN_DISTANCE_KM;
  const over = (): boolean => clock() - startedMs >= budgetMs;
  const stop = (): boolean => {
    if (over()) base.budgetHit = true;
    return base.budgetHit;
  };
  const stage = async (name: string): Promise<boolean> => {
    if (stop()) return false;
    base.stage = name;
    await args.onProgress?.(name);
    return !stop();
  };
  if (!args.mapKey) {
    log("error", "firms_skipped", { reason: "missing_FIRMS_MAP_KEY" });
    return { ...base, skipped: true, reason: "missing_FIRMS_MAP_KEY", sourcesAttempted: 0 };
  }

  const fresh: Detection[] = [];
  for (const source of sources) {
    if (!(await stage(`fetch:${source}`))) break;
    try {
      const csv = await fetchFirmsAreaCsv(args.fetch, args.mapKey, source, FIRMS_DAY_RANGE);
      const parsed = parseFirmsCsv(csv, source, { vegetationOnly: true });
      fresh.push(...parsed.detections);
      base.parsed += parsed.detections.length;
      base.droppedNonVegetation += parsed.droppedNonVegetation;
      base.duplicates += parsed.duplicates;
      base.rejected += parsed.rejected.length;
      await args.onSource?.(source, parsed.rejected.length ? "partial" : "ok", {
        observations: parsed.detections.length,
        latest_observation_utc: parsed.detections.reduce<string | null>((latest, row) => !latest || row.acq_datetime_utc > latest ? row.acq_datetime_utc : latest, null),
      });
      if (parsed.rejected.length > 0) {
        base.sourcesFailed.push(source);
        log("warn", "firms_rejected_rows", { source, count: parsed.rejected.length });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      base.sourcesFailed.push(source);
      await args.onSource?.(source, "failed", { observations: 0, latest_observation_utc: null });
      log("error", "firms_source_failed", { source, message });
    }
  }
  if (over()) base.budgetHit = true;
  if (sources.length > 0 && base.sourcesFailed.length === sources.length && fresh.length === 0 && !base.budgetHit) {
    throw new Error("all FIRMS sources failed");
  }
  if (base.budgetHit && fresh.length === 0) {
    log("warn", "firms_budget", { deferred: 0, parsed: 0 });
    return base;
  }

  const ingestedAt = now.toISOString();
  if (!(await stage("landcover"))) return base;
  await labelNewDetections(args, fresh, maxNew, over, base, async (chunk) => {
    // Commit each completed chunk. A later timeout/crash cannot lose earlier chunks.
    base.stage = "persist_detections";
    await args.onProgress?.(base.stage);
    await args.filterPending?.(ingestedAt,false);
    base.inserted += await args.store.upsertDetections(chunk, ingestedAt, builtUpKm);
    if (!over()) await stage("landcover");
  });
  if (over()) {
    base.budgetHit = true;
    log("warn", "firms_budget", { deferred: base.deferred, inserted: base.inserted, parsed: base.parsed });
    return base;
  }
  // Only this run's new rows, plus current-window cells whose month stats changed.
  // A miss here must not skip clustering or the R2 export.
  if (base.inserted > 0 && args.store.recomputeIngestedFilter) {
    if (!(await stage("filter"))) return base;
    try {
      await args.store.recomputeIngestedFilter(ingestedAt, ingestedAt, builtUpKm);
      await args.filterPending?.(ingestedAt,true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log("error", "firms_filter_recompute_failed", { message });
      base.sourcesFailed.push("filter");
    }
  }

  const earliest = fresh.reduce<string | null>((min, row) => {
    if (min == null || row.acq_datetime_utc < min) return row.acq_datetime_utc;
    return min;
  }, null);
  const since = earliest ? new Date(Date.parse(earliest) - 36 * 3_600_000).toISOString() : new Date(now.getTime() - 36 * 3_600_000).toISOString();
  if (!(await stage("load_clusters"))) return base;
  const loaded = await args.store.loadClusterInputs(since);
  if (!(await stage("cluster"))) return base;
  const clustered = clusterDetections(loaded.detections, {
    previousEventId: (id) => loaded.eventIdByDetection.get(id),
  });
  assignProvinceCodes(loaded.detections, clustered.events, bundledProvinceIndex);
  const membersByEvent = new Map<string, Detection[]>();
  const byId = new Map(loaded.detections.map((detection) => [detection.id, detection]));
  const daily = clustered.events.flatMap((event) => {
    const members = event.detection_ids.map((id) => byId.get(id)).filter((row): row is Detection => row != null);
    membersByEvent.set(event.id, members);
    return dailyStats(
      event,
      members.filter((member) => member.province != null),
    );
  });
  if (!(await stage("persist_events"))) return base;
  await args.store.replaceEvents({
    events: clustered.events,
    daily,
    touchedEventIds: clustered.touchedEventIds,
    retiredEventIds: clustered.retiredEventIds,
    updatedAt: ingestedAt,
  });
  base.events = clustered.events.length;

  if (!(await stage("exports"))) return base;
  if(args.queueExports) await args.queueExports(clustered.events,membersByEvent,ingestedAt);
  await writeFireExports(args.objects, args.store, clustered.events, membersByEvent, fresh, ingestedAt, stop, !!args.queueExports);
  if (!(await stage("imagery"))) return base;
  base.imageryLookups = await writeImagery(args.store, args.objects, args.fetch, ingestedAt, stop);
  stop();

  log("info", "firms_incremental_done", {
    inserted: base.inserted,
    events: base.events,
    failed_sources: base.sourcesFailed,
    imagery: base.imageryLookups,
  });
  return base;
}

const LABEL_CHUNK = 40;

/** Oldest new ids first, capped, so a short cron still stores rows before they leave DAY_RANGE. */
export function pendingDetections(
  rows: readonly Detection[],
  existing: ReadonlySet<string>,
  maxNew: number,
): { pending: Detection[]; deferred: number } {
  const ordered = rows.slice().sort((a, b) => {
    const byTime = a.acq_datetime_utc.localeCompare(b.acq_datetime_utc);
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
  });
  const pending: Detection[] = [];
  const seen = new Set<string>();
  let deferred = 0;
  for (const row of ordered) {
    if (existing.has(row.id) || seen.has(row.id)) continue;
    seen.add(row.id);
    if (pending.length < maxNew) pending.push(row);
    else deferred += 1;
  }
  return { pending, deferred };
}

/**
 * Province, WorldCover, and commune labels run only for ids not already stored.
 * Commune labelling happens inside upsert. Chunks stop when the budget is spent
 * so the isolate returns instead of being killed for CPU.
 */
async function labelNewDetections(
  args: { store: FireStore; fetch: typeof fetch },
  fresh: readonly Detection[],
  maxNew: number,
  over: () => boolean,
  base: FirmsJobResult,
  persist: (chunk: Detection[]) => Promise<void>,
): Promise<Detection[]> {
  if (fresh.length === 0) return [];
  const earliest = fresh.reduce((min, row) => (row.acq_datetime_utc < min ? row.acq_datetime_utc : min), fresh[0].acq_datetime_utc);
  const since = new Date(Date.parse(earliest) - 3_600_000).toISOString();
  let existing = new Set<string>();
  if (args.store.detectionIdsSince) {
    try {
      existing = await args.store.detectionIdsSince(since);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log("error", "firms_existing_ids_failed", { message });
    }
  }
  const selected = pendingDetections(fresh, existing, maxNew);
  let deferred = selected.deferred;
  if (selected.pending.length === 0 || over()) {
    if (selected.pending.length > 0) base.budgetHit = true;
    base.deferred = deferred + selected.pending.length;
    return [];
  }
  assignProvinceCodes(selected.pending, [], bundledProvinceIndex);
  let labelIngestLandcover: typeof import("../worldcover/ingest.ts").labelIngestLandcover | null = null;
  try {
    ({ labelIngestLandcover } = await import("../worldcover/ingest.ts"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    log("error", "firms_landcover_failed", { message });
  }
  const accepted: Detection[] = [];
  for (let index = 0; index < selected.pending.length; index += LABEL_CHUNK) {
    if (over()) {
      base.budgetHit = true;
      break;
    }
    const chunk = selected.pending.slice(index, index + LABEL_CHUNK);
    if (labelIngestLandcover) {
      try {
        const landcover = await labelIngestLandcover(chunk, args.fetch);
        log("info", "firms_landcover", { labeled: landcover.labeled, missed: landcover.missed });
      } catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        log("error", "firms_landcover_failed", { message });
      }
    }
    await persist(chunk);
    accepted.push(...chunk);
  }
  deferred += selected.pending.length - accepted.length;
  base.deferred = deferred;
  return accepted;
}

async function writeFireExports(
  objects: ObjectStore,
  store: FireStore,
  touched: readonly FireEvent[],
  membersByEvent: ReadonlyMap<string, Detection[]>,
  fresh: readonly Detection[],
  generatedAt: string,
  stop: () => boolean,
  queued = false,
): Promise<void> {
  const years = new Set<number>();
  for (const event of touched) years.add(Number(event.start.slice(0, 4)));
  if (!queued) for (const year of years) {
    if (stop()) return;
    const events = await store.listEventsOverlappingYear(year);
    if (stop()) return;
    await objects.putJson(r2Keys.yearEvents(year), eventsToGeoJson(events));
  }
  if (!queued) for (const event of touched) {
    if (stop()) return;
    const members = membersByEvent.get(event.id) ?? [];
    await objects.putJson(r2Keys.event(event.id), eventDetailGeoJson(event, members));
  }
  const day = generatedAt.slice(0, 10);
  if (stop()) return;
  await objects.putJson(r2Keys.dailyDelta(day), {
    format: "vn-wildfire-delta-v1",
    day,
    generated_at: generatedAt,
    points: fresh.map((detection) => [
      detection.lon,
      detection.lat,
      detection.frp,
      detection.acq_datetime_utc,
      detection.satellite,
      detection.id,
    ]),
    fields: ["lon", "lat", "frp", "acq_datetime_utc", "satellite", "id"],
  });
  if (stop()) return;
  await objects.putJson(r2Keys.manifest(), {
    mode: "incremental",
    ...(queued ? { geojson_publication: "asynchronous" } : {}),
    generated_at: generatedAt,
    years: [...years],
    events_touched: touched.length,
    detections_in_run: fresh.length,
  });
}

async function writeImagery(
  store: FireStore,
  objects: ObjectStore,
  fetchImpl: typeof fetch,
  updatedAt: string,
  stop: () => boolean,
): Promise<number> {
  const events = await store.listEventsMissingImagery(STAC_EVENTS_PER_RUN);
  let written = 0;
  for (const event of events) {
    if (stop()) break;
    try {
      const imagery = await lookupBeforeAfter(fetchImpl, event);
      if (stop()) break;
      await store.saveImagery(imagery, updatedAt);
      await objects.putJson(r2Keys.stac(event.id), imagery);
      written++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log("warn", "stac_lookup_failed", { event_id: event.id, message });
    }
  }
  return written;
}
