import { assignProvinceCodes } from "../admin/provinces.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import { CRON_FIRMS, FIRMS_DAY_RANGE, STAC_EVENTS_PER_RUN, nrtSources } from "../config.ts";
import { clusterDetections } from "../cluster/cluster.ts";
import { dailyStats } from "../cluster/stats.ts";
import { eventDetailGeoJson, eventsToGeoJson } from "../export/geojson.ts";
import { r2Keys } from "../export/keys.ts";
import { fetchFirmsAreaCsv } from "../firms/fetch.ts";
import { parseFirmsCsv } from "../firms/parse.ts";
import { log } from "../log.ts";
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
}

export async function runFirmsIncremental(args: {
  store: FireStore;
  objects: ObjectStore;
  fetch: typeof fetch;
  mapKey: string | undefined;
  now?: Date;
  /** Default true: VIIRS S-NPP, NOAA-20, NOAA-21, and MODIS. */
  includeNoaa?: boolean;
}): Promise<FirmsJobResult> {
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
  };
  if (!args.mapKey) {
    log("error", "firms_skipped", { reason: "missing_FIRMS_MAP_KEY" });
    return { ...base, skipped: true, reason: "missing_FIRMS_MAP_KEY", sourcesAttempted: 0 };
  }

  const fresh: Detection[] = [];
  for (const source of sources) {
    try {
      const csv = await fetchFirmsAreaCsv(args.fetch, args.mapKey, source, FIRMS_DAY_RANGE);
      const parsed = parseFirmsCsv(csv, source, { vegetationOnly: true });
      fresh.push(...parsed.detections);
      base.parsed += parsed.detections.length;
      base.droppedNonVegetation += parsed.droppedNonVegetation;
      base.duplicates += parsed.duplicates;
      base.rejected += parsed.rejected.length;
      if (parsed.rejected.length > 0) {
        base.sourcesFailed.push(source);
        log("warn", "firms_rejected_rows", { source, count: parsed.rejected.length });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      base.sourcesFailed.push(source);
      log("error", "firms_source_failed", { source, message });
    }
  }
  if (sources.length > 0 && base.sourcesFailed.length === sources.length && fresh.length === 0) {
    throw new Error("all FIRMS sources failed");
  }

  const ingestedAt = now.toISOString();
  // INSERT OR IGNORE keeps the first province, so the cron must set it before the row is stored.
  assignProvinceCodes(fresh, [], bundledProvinceIndex);
  if (fresh.length > 0) {
    try {
      const { labelIngestLandcover } = await import("../worldcover/ingest.ts");
      const landcover = await labelIngestLandcover(fresh, args.fetch);
      log("info", "firms_landcover", { labeled: landcover.labeled, missed: landcover.missed });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log("error", "firms_landcover_failed", { message });
    }
  }
  base.inserted = await args.store.upsertDetections(fresh, ingestedAt);
  // Only this run's new rows, plus current-window cells whose month stats changed.
  // A miss here must not skip clustering or the R2 export.
  if (base.inserted > 0 && args.store.recomputeIngestedFilter) {
    try {
      await args.store.recomputeIngestedFilter(ingestedAt, ingestedAt);
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log("error", "firms_filter_recompute_failed", { message });
    }
  }

  const earliest = fresh.reduce<string | null>((min, row) => {
    if (min == null || row.acq_datetime_utc < min) return row.acq_datetime_utc;
    return min;
  }, null);
  const since = earliest ? new Date(Date.parse(earliest) - 36 * 3_600_000).toISOString() : new Date(now.getTime() - 36 * 3_600_000).toISOString();
  const loaded = await args.store.loadClusterInputs(since);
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
  await args.store.replaceEvents({
    events: clustered.events,
    daily,
    touchedEventIds: clustered.touchedEventIds,
    retiredEventIds: clustered.retiredEventIds,
    updatedAt: ingestedAt,
  });
  base.events = clustered.events.length;

  await writeFireExports(args.objects, args.store, clustered.events, membersByEvent, fresh, ingestedAt);
  base.imageryLookups = await writeImagery(args.store, args.objects, args.fetch, ingestedAt);

  log("info", "firms_incremental_done", {
    inserted: base.inserted,
    events: base.events,
    failed_sources: base.sourcesFailed,
    imagery: base.imageryLookups,
  });
  return base;
}

async function writeFireExports(
  objects: ObjectStore,
  store: FireStore,
  touched: readonly FireEvent[],
  membersByEvent: ReadonlyMap<string, Detection[]>,
  fresh: readonly Detection[],
  generatedAt: string,
): Promise<void> {
  const years = new Set<number>();
  for (const event of touched) years.add(Number(event.start.slice(0, 4)));
  for (const year of years) {
    const events = await store.listEventsOverlappingYear(year);
    await objects.putJson(r2Keys.yearEvents(year), eventsToGeoJson(events));
  }
  for (const event of touched) {
    const members = membersByEvent.get(event.id) ?? [];
    await objects.putJson(r2Keys.event(event.id), eventDetailGeoJson(event, members));
  }
  const day = generatedAt.slice(0, 10);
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
  await objects.putJson(r2Keys.manifest(), {
    mode: "incremental",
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
): Promise<number> {
  const events = await store.listEventsMissingImagery(STAC_EVENTS_PER_RUN);
  let written = 0;
  for (const event of events) {
    try {
      const imagery = await lookupBeforeAfter(fetchImpl, event);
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
