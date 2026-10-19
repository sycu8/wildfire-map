import { latE4, lonE4 } from "../ids.ts";
import type { BeforeAfterImagery, Detection, FireEvent, FwiCellState, FwiDailyRow } from "../types.ts";
import { r2Keys } from "../export/keys.ts";
import { cronLeadDays, cronRefreshDays, extendCoverageEndSql } from "../export/vietnam-stats.ts";
import { publicWhere } from "./public-sql.ts";
import type { ClusterLoad, FireStore, ReplaceEventsArgs } from "./types.ts";

/**
 * D1-backed store. Statements use bound parameters. The MAP_KEY never reaches SQL.
 */
export class D1FireStore implements FireStore {
  constructor(private readonly db: D1Database) {}

  async upsertDetections(rows: readonly Detection[], ingestedAt: string): Promise<number> {
    if (rows.length === 0) return 0;
    const sql = `INSERT OR IGNORE INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4,
      frp, confidence, brightness, daynight, source, type, scan, track, version,
      brightness_2, province, ingested_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    let inserted = 0;
    for (const chunk of chunks(rows, 50)) {
      const statements = chunk.map((row) =>
        this.db.prepare(sql).bind(
          row.id,
          row.satellite,
          row.instrument,
          row.acq_datetime_utc,
          row.lat,
          row.lon,
          latE4(row.lat),
          lonE4(row.lon),
          row.frp,
          row.confidence,
          row.brightness,
          row.daynight,
          row.source,
          row.type,
          row.scan,
          row.track,
          row.version,
          row.brightness_2,
          row.province ?? null,
          ingestedAt,
        ),
      );
      const results = (await this.db.batch(statements)) as { meta?: { changes?: number } }[];
      for (const result of results) inserted += result?.meta?.changes ?? 0;
    }
    return inserted;
  }

  async loadClusterInputs(sinceIso: string): Promise<ClusterLoad> {
    const query = `SELECT d.id, d.satellite, d.instrument, d.acq_datetime_utc, d.lat, d.lon,
        d.frp, d.confidence, d.brightness, d.daynight, d.source, d.type, d.scan, d.track,
        d.version, d.brightness_2, d.landcover_class, ed.event_id AS event_id
      FROM detections d
      LEFT JOIN event_detections ed ON ed.detection_id = d.id
      WHERE d.acq_datetime_utc >= ?1
         OR d.id IN (
           SELECT ed2.detection_id FROM event_detections ed2
           WHERE ed2.event_id IN (
             SELECT ed3.event_id FROM event_detections ed3
             JOIN detections d3 ON d3.id = ed3.detection_id
             WHERE d3.acq_datetime_utc >= ?2
           )
         )`;
    const response = await this.db.prepare(query).bind(sinceIso, sinceIso).all<DetectionRow>();
    const detections: Detection[] = [];
    const seen = new Set<string>();
    const eventIdByDetection = new Map<string, string>();
    for (const row of response.results ?? []) {
      if (row.event_id && !eventIdByDetection.has(row.id)) eventIdByDetection.set(row.id, row.event_id);
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      detections.push(rowToDetection(row));
    }
    return { detections, eventIdByDetection };
  }

  async replaceEvents(args: ReplaceEventsArgs): Promise<void> {
    const kept = await this.landcoverByEvent([...args.touchedEventIds, ...args.events.map((event) => event.id)]);
    const claimed = [...new Set(args.events.flatMap((event) => event.detection_ids))];
    const keepIds = new Set(args.events.map((event) => event.id));
    const displaced = await this.displacedEventIds(claimed, keepIds);
    const statements: D1PreparedStatement[] = [];
    for (const id of args.touchedEventIds) {
      statements.push(this.db.prepare("DELETE FROM event_daily_stats WHERE event_id = ?").bind(id));
      statements.push(this.db.prepare("DELETE FROM event_detections WHERE event_id = ?").bind(id));
      statements.push(this.db.prepare("DELETE FROM fire_events WHERE id = ?").bind(id));
    }
    for (const id of args.retiredEventIds) {
      statements.push(this.db.prepare("DELETE FROM event_detail WHERE event_id = ?").bind(id));
    }
    for (const eventId of displaced) {
      for (const detectionId of claimed) {
        statements.push(
          this.db.prepare("DELETE FROM event_detections WHERE event_id = ? AND detection_id = ?").bind(eventId, detectionId),
        );
      }
    }
    const eventSql = `INSERT OR REPLACE INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours,
      forest_fraction, dominant_landcover, cropland_burn, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    for (const event of args.events) {
      const previous = kept.get(event.id);
      statements.push(
        this.db.prepare(eventSql).bind(
          event.id,
          event.start,
          event.end,
          event.centroid.lat,
          event.centroid.lon,
          event.bbox.west,
          event.bbox.south,
          event.bbox.east,
          event.bbox.north,
          event.detection_count,
          event.max_frp,
          event.sum_frp,
          event.est_area_ha,
          event.province ?? previous?.province ?? null,
          event.cluster_eps_km,
          event.cluster_eps_hours,
          event.forest_fraction ?? previous?.forest_fraction ?? null,
          event.dominant_landcover ?? previous?.dominant_landcover ?? null,
          event.cropland_burn ?? previous?.cropland_burn ?? null,
          args.updatedAt,
        ),
      );
      for (const detectionId of event.detection_ids) {
        statements.push(
          this.db.prepare("INSERT OR IGNORE INTO event_detections (event_id, detection_id) VALUES (?, ?)").bind(
            event.id,
            detectionId,
          ),
        );
      }
    }
    for (const eventId of displaced) {
      statements.push(
        this.db
          .prepare(
            "DELETE FROM event_daily_stats WHERE event_id = ? AND NOT EXISTS (SELECT 1 FROM event_detections WHERE event_id = ?)",
          )
          .bind(eventId, eventId),
      );
      statements.push(
        this.db
          .prepare(
            "DELETE FROM event_detail WHERE event_id = ? AND NOT EXISTS (SELECT 1 FROM event_detections WHERE event_id = ?)",
          )
          .bind(eventId, eventId),
      );
      statements.push(
        this.db
          .prepare("DELETE FROM fire_events WHERE id = ? AND NOT EXISTS (SELECT 1 FROM event_detections WHERE event_id = ?)")
          .bind(eventId, eventId),
      );
    }
    for (const stat of args.daily) {
      statements.push(
        this.db
          .prepare(
            `INSERT OR REPLACE INTO event_daily_stats
             (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(stat.event_id, stat.day, stat.detection_count, stat.max_frp, stat.sum_frp, stat.est_area_ha),
      );
    }
    const dayStatements: D1PreparedStatement[] = [];
    const fireDays = args.daily.map((stat) => stat.day);
    const markerEnd = await this.coverageEndDay();
    const nowMs = Date.parse(args.updatedAt);
    // Past days stay cronRefreshDays. The lead adds empty days through the
    // Vietnam day three hours ahead so end_day reaches the next cron slot.
    // One batch: the day rows and end_day commit or roll back together.
    const refreshedDays = [
      ...new Set(
        markerEnd ? [...fireDays, ...cronRefreshDays(markerEnd, nowMs), ...cronLeadDays(markerEnd, nowMs)] : fireDays,
      ),
    ].sort();
    for (const day of refreshedDays) {
      const next = nextUtcDay(day);
      dayStatements.push(this.db.prepare("DELETE FROM province_daily_stats WHERE day = ?").bind(day));
      dayStatements.push(
        this.db
          .prepare(
            `INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp)
             SELECT province, ?1, COUNT(*), MAX(frp), COALESCE(SUM(frp), 0)
             FROM detections
             WHERE ${publicWhere("")}
               AND acq_datetime_utc >= ?2
               AND acq_datetime_utc < ?3
             GROUP BY province`,
          )
          .bind(day, `${day}T00:00:00Z`, `${next}T00:00:00Z`),
      );
    }
    // Contiguous days, including quiet ones, move end_day. A gap does not.
    // No marker means the UPDATE matches nothing. One batch so the day rows
    // and end_day commit or roll back together. start_day is not assigned.
    const extend = extendCoverageEndSql(refreshedDays);
    if (extend) dayStatements.push(this.db.prepare(extend));
    await this.runBatch(statements);
    if (dayStatements.length > 0) await this.db.batch(dayStatements);
  }

  /** Stored exclusive end, or null when the rebuild has not written the marker. */
  private async coverageEndDay(): Promise<string | null> {
    try {
      const response = await this.db
        .prepare("SELECT end_day FROM province_daily_coverage WHERE id = 1")
        .all<{ end_day: string }>();
      const end = response.results?.[0]?.end_day;
      return typeof end === "string" && end.length > 0 ? end : null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/no such table/i.test(message)) return null;
      throw error;
    }
  }

  async listEventsOverlappingYear(year: number): Promise<FireEvent[]> {
    const response = await this.db
      .prepare(
        `SELECT id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
                detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours,
                forest_fraction, dominant_landcover, cropland_burn
         FROM fire_events
         WHERE start < ?1 AND end >= ?2
         ORDER BY start, id`,
      )
      .bind(`${year + 1}-01-01T00:00:00Z`, `${year}-01-01T00:00:00Z`)
      .all<EventRow>();
    return (response.results ?? []).map(rowToEvent);
  }

  async listEventsMissingImagery(limit: number): Promise<FireEvent[]> {
    const response = await this.db
      .prepare(
        `SELECT e.id, e.start, e.end, e.centroid_lat, e.centroid_lon, e.bbox_west, e.bbox_south,
                e.bbox_east, e.bbox_north, e.detection_count, e.max_frp, e.sum_frp, e.est_area_ha,
                e.province, e.cluster_eps_km, e.cluster_eps_hours,
                e.forest_fraction, e.dominant_landcover, e.cropland_burn
         FROM fire_events e
         LEFT JOIN event_detail d ON d.event_id = e.id
         WHERE d.stac_json IS NULL
         ORDER BY e.detection_count DESC, e.start DESC
         LIMIT ?`,
      )
      .bind(limit)
      .all<EventRow>();
    return (response.results ?? []).map(rowToEvent);
  }

  async saveImagery(imagery: BeforeAfterImagery, updatedAt: string): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO event_detail (
           event_id, imagery_before_key, imagery_after_key, stac_json, updated_at
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(event_id) DO UPDATE SET
           imagery_before_key = excluded.imagery_before_key,
           imagery_after_key = excluded.imagery_after_key,
           stac_json = excluded.stac_json,
           updated_at = excluded.updated_at`,
      )
      .bind(
        imagery.event_id,
        imagery.before ? r2Keys.stac(imagery.event_id) : null,
        imagery.after ? r2Keys.stac(imagery.event_id) : null,
        JSON.stringify(imagery),
        updatedAt,
      )
      .run();
  }

  async getFwiStates(): Promise<FwiCellState[]> {
    const response = await this.db
      .prepare(
        `SELECT cell_id, lat, lon, day, temp_c, rh_pct, wind_kmh, precip_mm,
                ffmc, dmc, dc, isi, bui, fwi, class
         FROM fwi_cell_state`,
      )
      .all<FwiStateRow>();
    return (response.results ?? []).map(rowToFwiState);
  }

  async saveFwi(daily: readonly FwiDailyRow[], states: readonly FwiCellState[], updatedAt: string): Promise<void> {
    const statements: D1PreparedStatement[] = [];
    const dailySql = `INSERT OR REPLACE INTO fwi_daily (
      cell_id, day, lat, lon, temp_c, rh_pct, wind_kmh, precip_mm,
      ffmc, dmc, dc, isi, bui, fwi, class, kind
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    for (const row of daily) {
      statements.push(
        this.db
          .prepare(dailySql)
          .bind(
            row.cell_id,
            row.day,
            row.lat,
            row.lon,
            row.temp_c,
            row.rh_pct,
            row.wind_kmh,
            row.precip_mm,
            row.ffmc,
            row.dmc,
            row.dc,
            row.isi,
            row.bui,
            row.fwi,
            row.class,
            row.kind,
          ),
      );
    }
    const stateSql = `INSERT OR REPLACE INTO fwi_cell_state (
      cell_id, lat, lon, day, temp_c, rh_pct, wind_kmh, precip_mm,
      ffmc, dmc, dc, isi, bui, fwi, class, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    for (const state of states) {
      statements.push(
        this.db
          .prepare(stateSql)
          .bind(
            state.cell_id,
            state.lat,
            state.lon,
            state.day,
            state.temp_c,
            state.rh_pct,
            state.wind_kmh,
            state.precip_mm,
            state.ffmc,
            state.dmc,
            state.dc,
            state.isi,
            state.bui,
            state.fwi,
            state.class,
            updatedAt,
          ),
      );
    }
    await this.runBatch(statements);
  }

  private async landcoverByEvent(
    ids: readonly string[],
  ): Promise<Map<string, Pick<FireEvent, "province" | "forest_fraction" | "dominant_landcover" | "cropland_burn">>> {
    const unique = [...new Set(ids)];
    const kept = new Map<string, Pick<FireEvent, "province" | "forest_fraction" | "dominant_landcover" | "cropland_burn">>();
    for (const chunk of chunks(unique, 50)) {
      if (chunk.length === 0) continue;
      const placeholders = chunk.map(() => "?").join(", ");
      const response = await this.db
        .prepare(
          `SELECT id, province, forest_fraction, dominant_landcover, cropland_burn FROM fire_events WHERE id IN (${placeholders})`,
        )
        .bind(...chunk)
        .all<{
          id: string;
          province: string | null;
          forest_fraction: number | null;
          dominant_landcover: number | null;
          cropland_burn: number | null;
        }>();
      for (const row of response.results ?? []) {
        kept.set(row.id, {
          province: row.province,
          forest_fraction: row.forest_fraction,
          dominant_landcover: row.dominant_landcover,
          cropland_burn: row.cropland_burn,
        });
      }
    }
    return kept;
  }

  /** Events outside this replacement that already hold one of its detections. */
  private async displacedEventIds(claimed: readonly string[], keep: ReadonlySet<string>): Promise<string[]> {
    const found = new Set<string>();
    for (const chunk of chunks(claimed, 50)) {
      const placeholders = chunk.map(() => "?").join(", ");
      const response = await this.db
        .prepare(`SELECT DISTINCT event_id FROM event_detections WHERE detection_id IN (${placeholders})`)
        .bind(...chunk)
        .all<{ event_id: string }>();
      for (const row of response.results ?? []) {
        if (!keep.has(row.event_id)) found.add(row.event_id);
      }
    }
    return [...found];
  }

  private async runBatch(statements: D1PreparedStatement[]): Promise<void> {
    for (const chunk of chunks(statements, 50)) {
      if (chunk.length > 0) await this.db.batch(chunk);
    }
  }
}

interface DetectionRow {
  id: string;
  satellite: string;
  instrument: string;
  acq_datetime_utc: string;
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  brightness: number | null;
  daynight: "D" | "N";
  source: string;
  type: number | null;
  scan: number | null;
  track: number | null;
  version: string | null;
  brightness_2: number | null;
  landcover_class: number | null;
  event_id?: string | null;
}

interface EventRow {
  id: string;
  start: string;
  end: string;
  centroid_lat: number;
  centroid_lon: number;
  bbox_west: number;
  bbox_south: number;
  bbox_east: number;
  bbox_north: number;
  detection_count: number;
  max_frp: number | null;
  sum_frp: number;
  est_area_ha: number;
  province: string | null;
  cluster_eps_km: number;
  cluster_eps_hours: number;
  forest_fraction: number | null;
  dominant_landcover: number | null;
  cropland_burn: number | null;
}

interface FwiStateRow {
  cell_id: string;
  lat: number;
  lon: number;
  day: string;
  temp_c: number | null;
  rh_pct: number | null;
  wind_kmh: number | null;
  precip_mm: number | null;
  ffmc: number;
  dmc: number;
  dc: number;
  isi: number;
  bui: number;
  fwi: number;
  class: FwiCellState["class"];
}

function rowToDetection(row: DetectionRow): Detection {
  return {
    id: row.id,
    satellite: row.satellite,
    instrument: row.instrument,
    acq_datetime_utc: row.acq_datetime_utc,
    lat: row.lat,
    lon: row.lon,
    frp: row.frp,
    confidence: row.confidence,
    brightness: row.brightness,
    daynight: row.daynight,
    source: row.source,
    type: row.type,
    scan: row.scan,
    track: row.track,
    version: row.version,
    brightness_2: row.brightness_2,
    landcover_class: row.landcover_class,
  };
}

function rowToEvent(row: EventRow): FireEvent {
  return {
    id: row.id,
    start: row.start,
    end: row.end,
    centroid: { lat: row.centroid_lat, lon: row.centroid_lon },
    bbox: {
      west: row.bbox_west,
      south: row.bbox_south,
      east: row.bbox_east,
      north: row.bbox_north,
    },
    detection_count: row.detection_count,
    max_frp: row.max_frp,
    sum_frp: row.sum_frp,
    est_area_ha: row.est_area_ha,
    province: row.province,
    forest_fraction: row.forest_fraction,
    dominant_landcover: row.dominant_landcover,
    cropland_burn: row.cropland_burn,
    detection_ids: [],
    cluster_eps_km: row.cluster_eps_km,
    cluster_eps_hours: row.cluster_eps_hours,
  };
}

function rowToFwiState(row: FwiStateRow): FwiCellState {
  return { ...row };
}

function nextUtcDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
