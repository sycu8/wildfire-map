import { log } from "../log.ts";
import { communeAt, type CommuneLabel } from "../admin/commune-polygons.ts";
import { BUILTUP_MIN_DISTANCE_KM, NEWS_MATCH_THRESHOLD } from "../config.ts";
import {
  FILTER_RULES,
  classifyDetections,
  detectionToClassified,
  forestSql,
  isFilterReason,
  persistentIdsFromMarked,
  persistentSpotMonths,
  withinCorroboration,
} from "../filter/public.ts";
import { builtUpDayWindow, builtUpMarks, type BuiltUpDayResult } from "../jobs/builtup-backfill.ts";
import { latE4, lonE4 } from "../ids.ts";
import type { BeforeAfterImagery, Detection, EventDailyStat, FireEvent, FwiCellState, FwiDailyRow } from "../types.ts";
import { r2Keys } from "../export/keys.ts";
import { cronLeadDays, cronRefreshDays, extendCoverageEndSql } from "../export/vietnam-stats.ts";
import { publicWhere, storedPublicReason } from "./public-sql.ts";
import type { ClusterLoad, FireStore, ReplaceEventsArgs } from "./types.ts";

/**
 * D1-backed store. Statements use bound parameters. The MAP_KEY never reaches SQL.
 */
export class D1FireStore implements FireStore {
  constructor(private readonly db: D1Database) {}

  async detectionIdsSince(sinceIso: string): Promise<Set<string>> {
    const found = new Set<string>();
    // idx_detections_time is ordered by (acquisition time, rowid).
    // Use rowid only inside this run. The first page includes the lower bound.
    let cursor: {time:string; seq:number} | undefined;
    for (;;) {
      const statement = this.db.prepare(`SELECT id, acq_datetime_utc AS time, rowid AS seq FROM detections
        WHERE ${cursor ? "(acq_datetime_utc,rowid) > (?,?)" : "acq_datetime_utc >= ?"}
        ORDER BY acq_datetime_utc, rowid LIMIT 500`);
      const {results: rows}: D1Result<{id:string;time:string;seq:number}> =
        await (cursor ? statement.bind(cursor.time,cursor.seq) : statement.bind(sinceIso)).all();
      for (const row of rows) found.add(row.id);
      if (rows.length < 500) break;
      cursor = rows[rows.length-1];
    }
    return found;
  }

  async upsertDetections(
    rows: readonly Detection[],
    ingestedAt: string,
    builtUpKm = BUILTUP_MIN_DISTANCE_KM,
  ): Promise<number> {
    if (rows.length === 0) return 0;
    const names = await this.detectionColumns();
    const withFilter = names.has("filter_reason") && names.has("label");
    const withLandcover = names.has("landcover_class");
    const withUrban = names.has("near_built_up");
    const withCommune =
      names.has("commune_vi") &&
      names.has("commune_en") &&
      names.has("commune_kind") &&
      names.has("district_vi") &&
      names.has("district_en") &&
      names.has("district_kind");
    const placeById = new Map<string, CommuneLabel | null>();
    if (withCommune) {
      for (const row of rows) placeById.set(row.id, communeAt(row.lat, row.lon));
    }
    const assigned = withFilter
      ? classifyDetections(
          rows.map((row) => {
            const input = detectionToClassified(row);
            if (!withCommune) return input;
            const place = placeById.get(row.id) ?? null;
            input.commune_kind = place?.kind ?? null;
            input.district_kind = place?.district?.kind ?? null;
            return input;
          }),
          false,
          undefined,
          undefined,
          builtUpKm,
        )
      : null;
    const reason = new Map(assigned?.dropped.map((item) => [item.id, item.reason]) ?? []);
    const label = new Map(assigned?.publicPoints.map((point) => [point.id, point.label]) ?? []);
    const columns = [
      "id",
      "satellite",
      "instrument",
      "acq_datetime_utc",
      "lat",
      "lon",
      "lat_e4",
      "lon_e4",
      "frp",
      "confidence",
      "brightness",
      "daynight",
      "source",
      "type",
      "scan",
      "track",
      "version",
      "brightness_2",
      "province",
    ];
    if (withLandcover) columns.push("landcover_class");
    columns.push("ingested_at");
    if (withFilter) columns.push("filter_reason", "label");
    if (withUrban) columns.push("near_built_up");
    if (withCommune) columns.push("commune_vi", "commune_en", "commune_kind", "district_vi", "district_en", "district_kind");
    const sql = `INSERT OR IGNORE INTO detections (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
    let inserted = 0;
    for (const chunk of chunks(rows, 50)) {
      const statements = chunk.map((row) => {
        const binds: unknown[] = [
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
        ];
        if (withLandcover) binds.push(storedLandcover(row.landcover_class));
        binds.push(ingestedAt);
        if (withFilter) binds.push(reason.get(row.id) ?? null, label.get(row.id) ?? null);
        if (withUrban) binds.push(row.near_built_up == null ? null : row.near_built_up ? 1 : 0);
        if (withCommune) {
          const place = placeById.get(row.id) ?? null;
          binds.push(
            place?.vi ?? null,
            place?.en ?? null,
            place?.kind ?? null,
            place?.district?.vi ?? null,
            place?.district?.en ?? null,
            place?.district?.kind ?? null,
          );
        }
        return this.db.prepare(sql).bind(...binds);
      });
      const results = (await this.db.batch(statements)) as { meta?: { changes?: number } }[];
      for (const result of results) inserted += result?.meta?.changes ?? 0;
    }
    return inserted;
  }

  /**
   * Full-history fill used by scripts/fill-filter.ts. Not the firms cron.
   * One calendar month is classified at a time. The year-round test uses a
   * cell-day aggregate over the whole span, so a February page still sees
   * the other months. A missing filter_reason column is a no-op. A row whose
   * reason and label are already correct is not written again.
   */
  async recomputePublicFilter(sinceIso: string): Promise<number> {
    const names = await this.detectionColumns();
    if (!names.has("filter_reason") || !names.has("label")) return 0;
    const landcover = names.has("landcover_class") ? "landcover_class" : "NULL";
    const type = names.has("type") ? "type" : "NULL";
    const province = names.has("province") ? "province" : "NULL";
    const span = await this.db
      .prepare(
        `SELECT MIN(acq_datetime_utc) AS start, MAX(acq_datetime_utc) AS end
         FROM detections WHERE acq_datetime_utc >= ?1`,
      )
      .bind(sinceIso)
      .all<{ start: string | null; end: string | null }>();
    const start = span.results?.[0]?.start ?? null;
    const end = span.results?.[0]?.end ?? null;
    if (!start || !end) return 0;

    const cellDays: { lat: number; lon: number; day: string }[] = [];
    for (let year = utcMonthStart(start); year <= end; year = utcNextYear(year)) {
      const yearEnd = utcNextYear(year);
      const grouped = await this.db
        .prepare(
          `SELECT CAST(ROUND(lat * 100) AS INTEGER) AS latk,
                  CAST(ROUND(lon * 100) AS INTEGER) AS lonk,
                  substr(acq_datetime_utc, 1, 10) AS day
           FROM detections
           WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2
           GROUP BY 1, 2, 3`,
        )
        .bind(year < sinceIso ? sinceIso : year, yearEnd)
        .all<{ latk: number; lonk: number; day: string }>();
      for (const row of grouped.results ?? []) {
        cellDays.push({ lat: Number(row.latk) / 100, lon: Number(row.lonk) / 100, day: String(row.day) });
      }
    }
    const marked = persistentSpotMonths(cellDays);
    const commune = names.has("commune_kind") ? "commune_kind" : "NULL";
    const district = names.has("district_kind") ? "district_kind" : "NULL";
    const rowSql = `SELECT id, lat, lon, frp, confidence, satellite, instrument, acq_datetime_utc,
              ${province} AS province_code, ${landcover} AS landcover_class, ${type} AS type,
              filter_reason, label, ${commune} AS commune_kind, ${district} AS district_kind
       FROM detections
       WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2`;
    let updated = 0;
    for (let page = utcMonthStart(start); page <= end; page = utcNextMonth(page)) {
      const pageEnd = utcNextMonth(page);
      const bridge = new Date(Date.parse(page) - FILTER_RULES.corroborationHours * 3_600_000).toISOString();
      const lower = bridge < sinceIso ? sinceIso : bridge;
      const response = await this.db.prepare(rowSql).bind(lower, pageEnd).all<FilterRow>();
      const loaded = response.results ?? [];
      const writeIds = new Set(
        loaded
          .filter(
            (row) =>
              inHalfOpen(row.acq_datetime_utc, page, pageEnd) && Date.parse(row.acq_datetime_utc) >= Date.parse(sinceIso),
          )
          .map((row) => String(row.id)),
      );
      updated += await this.assignAndWrite(loaded, marked, writeIds, names.has("landcover_class"));
    }
    return updated;
  }

  /**
   * One calendar month of the full-history fill. Cell-days cover the 12-month
   * windows that include this month, so the batch can resume without rereading
   * every year. Rows that already have the right reason and label are skipped.
   */
  async recomputePublicFilterMonth(monthStart: string): Promise<number> {
    const writes = await this.diffPublicFilterMonth(monthStart);
    await this.applyFilterWrites(writes);
    return writes.length;
  }

  /**
   * Same classification as `recomputePublicFilterMonth`, without writing.
   * The remote fill script turns the result into SQL batches.
   */
  async diffPublicFilterMonth(monthStart: string): Promise<FilterWrite[]> {
    const names = await this.detectionColumns();
    if (!names.has("filter_reason") || !names.has("label")) return [];
    const page = utcMonthStart(monthStart);
    const pageEnd = utcNextMonth(page);
    const historyStart = utcAddMonths(page, -(FILTER_RULES.persistentWindowMonths - 1));
    const historyEnd = utcAddMonths(pageEnd, FILTER_RULES.persistentWindowMonths - 1);
    const marked = await this.persistentMarks(historyStart, historyEnd);
    const bridge = new Date(Date.parse(page) - FILTER_RULES.corroborationHours * 3_600_000).toISOString();
    const ahead = new Date(Date.parse(pageEnd) + FILTER_RULES.corroborationHours * 3_600_000).toISOString();
    const loaded = await this.filterRowsBetween(names, bridge, ahead);
    const writeIds = new Set(
      loaded.filter((row) => inHalfOpen(row.acq_datetime_utc, page, pageEnd)).map((row) => String(row.id)),
    );
    const verified = await this.verifiedDetectionIds([...writeIds], names.has("commune_kind"));
    return this.planFilterWrites(loaded, marked, writeIds, names.has("landcover_class"), names.has("commune_kind"), verified);
  }

  /**
   * One UTC day. Marks forest rows inside the built-up distance when their
   * reason is still empty. A second call for the same day changes nothing.
   * Rows on other days are not read.
   */
  async markBuiltUpDay(day: string, builtUpKm = BUILTUP_MIN_DISTANCE_KM): Promise<BuiltUpDayResult> {
    const window = builtUpDayWindow(day);
    const empty = { day, scanned: 0, marked: 0, already: 0 };
    if (!window) return empty;
    const names = await this.detectionColumns();
    if (!names.has("filter_reason") || !names.has("label") || !names.has("landcover_class")) return empty;
    const response = await this.db
      .prepare(
        `SELECT id, lat, lon, landcover_class, filter_reason
         FROM detections
         WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2
           AND landcover_class IN (10, 95)
           AND (filter_reason IS NULL OR filter_reason = '' OR filter_reason = 'near_built_up')`,
      )
      .bind(window.start, window.end)
      .all<{ id: string; lat: number; lon: number; landcover_class: number | null; filter_reason: string | null }>();
    const rows = response.results ?? [];
    const { mark, already } = builtUpMarks(rows, builtUpKm);
    if (mark.length > 0) {
      const urban = names.has("near_built_up") ? ", near_built_up = 1" : "";
      const updateSql =
        `UPDATE detections SET filter_reason = 'near_built_up', label = NULL${urban} ` +
        `WHERE id = ?1 AND (filter_reason IS NULL OR filter_reason = '')`;
      for (const chunk of chunks(mark, 50)) {
        await this.db.batch(chunk.map((id) => this.db.prepare(updateSql).bind(id)));
      }
    }
    return { day, scanned: rows.length, marked: mark.length, already };
  }

  /**
   * Firms cron. Classifies rows stored with `ingestedAt`, plus rows in the
   * current 12-month window whose cell-month gained a detection day, plus the
   * 24 h neighbours of the new rows so a new pass does not leave two public dots.
   * No ingested rows means no writes. Does not walk the backfill.
   */
  async recomputeIngestedFilter(
    ingestedAt: string,
    nowIso: string,
    builtUpKm = BUILTUP_MIN_DISTANCE_KM,
  ): Promise<number> {
    const names = await this.detectionColumns();
    if (!names.has("filter_reason") || !names.has("label")) return 0;
    const ingested = await this.filterRowsWhere(names, "ingested_at = ?1", [ingestedAt]);
    if (ingested.length === 0) return 0;

    const currentMonth = utcMonthStart(nowIso);
    const windowStart = utcAddMonths(currentMonth, -(FILTER_RULES.persistentWindowMonths - 1));
    const windowEnd = utcAddMonths(currentMonth, 1);
    const cells = uniqueCells(ingested);
    const dayStats = await this.cellDayStats(ingestedAt, windowStart, windowEnd, cells);
    const changed = new Set<string>();
    for (const row of ingested) {
      const parsed = /^(\d{4}-\d{2}-\d{2})/.exec(row.acq_datetime_utc);
      if (!parsed) continue;
      if (!inHalfOpen(row.acq_datetime_utc, windowStart, windowEnd)) continue;
      const key = cellKey(row.lat, row.lon);
      const stat = dayStats.get(`${key}|${parsed[1]}`);
      if (!stat || stat.total === stat.fresh) changed.add(key);
    }

    const marked = await this.persistentMarks(windowStart, windowEnd, cells);
    const loaded = new Map<string, FilterRow>();
    for (const row of ingested) loaded.set(String(row.id), row);
    if (changed.size > 0) {
      const changedCells = cells.filter((cell) => changed.has(`${cell.latk}:${cell.lonk}`));
      for (const row of await this.filterRowsInCells(names, windowStart, windowEnd, changedCells)) {
        loaded.set(String(row.id), row);
      }
    }
    const earliest = ingested.reduce((min, row) => (row.acq_datetime_utc < min ? row.acq_datetime_utc : min), ingested[0].acq_datetime_utc);
    const latest = ingested.reduce((max, row) => (row.acq_datetime_utc > max ? row.acq_datetime_utc : max), ingested[0].acq_datetime_utc);
    const hour = FILTER_RULES.corroborationHours * 3_600_000;
    const bridgeStart = new Date(Date.parse(earliest) - hour).toISOString();
    const bridgeEnd = new Date(Date.parse(latest) + hour).toISOString();
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const row of ingested) {
      if (row.lat < minLat) minLat = row.lat;
      if (row.lat > maxLat) maxLat = row.lat;
      if (row.lon < minLon) minLon = row.lon;
      if (row.lon > maxLon) maxLon = row.lon;
    }
    const pad = 0.02;
    // An orbit can span almost the entire latitude range. Seek the short
    // corroboration window before applying its bounding box (index from 0001).
    const bridge = await this.db.prepare(`${this.filterSelect(names)} INDEXED BY idx_detections_time
      WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc <= ?2
        AND lat >= ?3 AND lat <= ?4 AND lon >= ?5 AND lon <= ?6`)
      .bind(bridgeStart, bridgeEnd, minLat - pad, maxLat + pad, minLon - pad, maxLon + pad)
      .all<FilterRow>();
    for (const row of bridge.results ?? []) {
      loaded.set(String(row.id), row);
    }

    const writeIds = new Set<string>(ingested.map((row) => String(row.id)));
    for (const row of loaded.values()) {
      const key = cellKey(row.lat, row.lon);
      if (changed.has(key) && inHalfOpen(row.acq_datetime_utc, windowStart, windowEnd)) {
        writeIds.add(String(row.id));
      }
    }
    for (const row of loaded.values()) {
      if (nearIngested(row, ingested)) writeIds.add(String(row.id));
    }
    return this.assignAndWrite([...loaded.values()], marked, writeIds, names.has("landcover_class"), builtUpKm);
  }

  async loadClusterInputs(sinceIso: string): Promise<ClusterLoad> {
    const names = await this.detectionColumns();
    const extras: string[] = [];
    if (names.has("province")) extras.push("d.province AS province");
    if (names.has("filter_reason")) extras.push("d.filter_reason AS filter_reason");
    const extraSql = extras.length > 0 ? `, ${extras.join(", ")}` : "";
    const query = `SELECT d.id, d.satellite, d.instrument, d.acq_datetime_utc, d.lat, d.lon,
        d.frp, d.confidence, d.brightness, d.daynight, d.source, d.type, d.scan, d.track,
        d.version, d.brightness_2, d.landcover_class${extraSql}, ed.event_id AS event_id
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

  async loadDetectionsBetween(startIso: string, endIso: string): Promise<ClusterLoad> {
    const names = await this.detectionColumns();
    const query = `${this.detectionSelect(names)}
      WHERE d.acq_datetime_utc >= ?1 AND d.acq_datetime_utc < ?2`;
    const response = await this.db.prepare(query).bind(startIso, endIso).all<DetectionRow>();
    return clusterLoadFrom(response.results ?? []);
  }

  async loadEventMembersBefore(eventIds: readonly string[], beforeIso: string): Promise<Map<string, Detection[]>> {
    const grouped = new Map<string, Detection[]>();
    if (eventIds.length === 0) return grouped;
    const names = await this.detectionColumns();
    const select = this.detectionSelect(names);
    for (const chunk of chunks(eventIds, 40)) {
      const placeholders = chunk.map(() => "?").join(", ");
      const response = await this.db
        .prepare(`${select} WHERE d.acq_datetime_utc < ?1 AND ed.event_id IN (${placeholders})`)
        .bind(beforeIso, ...chunk)
        .all<DetectionRow>();
      for (const row of response.results ?? []) {
        if (!row.event_id) continue;
        const list = grouped.get(row.event_id);
        const detection = rowToDetection(row);
        if (list) list.push(detection);
        else grouped.set(row.event_id, [detection]);
      }
    }
    return grouped;
  }

  private detectionSelect(names: Set<string>): string {
    const extras: string[] = [];
    if (names.has("province")) extras.push("d.province AS province");
    if (names.has("filter_reason")) extras.push("d.filter_reason AS filter_reason");
    const extraSql = extras.length > 0 ? `, ${extras.join(", ")}` : "";
    return `SELECT d.id, d.satellite, d.instrument, d.acq_datetime_utc, d.lat, d.lon,
        d.frp, d.confidence, d.brightness, d.daynight, d.source, d.type, d.scan, d.track,
        d.version, d.brightness_2, d.landcover_class${extraSql}, ed.event_id AS event_id
      FROM detections d
      LEFT JOIN event_detections ed ON ed.detection_id = d.id`;
  }

  async replaceEvents(args: ReplaceEventsArgs): Promise<void> {
    const dailyNames = await this.dailyColumns();
    const withPublic = dailyNames.has("public_detection_count") && dailyNames.has("public_sum_frp") && dailyNames.has("public_max_frp");
    const kept = await this.previousEvents(args.events.map(event => event.id));
    const unchanged = unchangedEvents(args, kept, withPublic);
    log("info","cluster_delta",{total: args.events.length, unchanged: unchanged.size, changed: args.events.length - unchanged.size});
    const claimed = [...new Set(args.events.flatMap((event) => event.detection_ids))];
    const keepIds = new Set(args.events.map((event) => event.id));
    const displaced = await this.displacedEventIds(claimed, keepIds);
    const statements: D1PreparedStatement[] = [];
    for (const id of args.touchedEventIds) {
      if (unchanged.has(id)) continue;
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
      if (unchanged.has(event.id)) continue;
      const previous = kept.get(event.id)?.row;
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
      if (unchanged.has(stat.event_id)) continue;
      if (withPublic) {
        statements.push(
          this.db
            .prepare(
              `INSERT OR REPLACE INTO event_daily_stats
               (event_id, day, detection_count, max_frp, sum_frp, est_area_ha, public_detection_count, public_sum_frp, public_max_frp)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              stat.event_id,
              stat.day,
              stat.detection_count,
              stat.max_frp,
              stat.sum_frp,
              stat.est_area_ha,
              stat.public_detection_count ?? 0,
              stat.public_sum_frp ?? 0,
              stat.public_max_frp ?? 0,
            ),
        );
      } else {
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
    const names = await this.detectionColumns();
    const forest = names.has("filter_reason") ? ` AND ${storedPublicReason("")}` : "";
    const cover = names.has("landcover_class") ? ` AND ${forestSql("landcover_class")}` : "";
    for (const day of refreshedDays) {
      const next = nextUtcDay(day);
      dayStatements.push(this.db.prepare("DELETE FROM province_daily_stats WHERE day = ?").bind(day));
      dayStatements.push(
        this.db
          .prepare(
            `INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp)
             SELECT province, ?1, COUNT(*), MAX(frp), COALESCE(SUM(frp), 0)
             FROM detections
             WHERE ${publicWhere("")}${forest}${cover}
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

  async listEventsOverlappingYear(year: number, after?: { start:string; id:string }, limit = -1): Promise<FireEvent[]> {
    // Merge two disjoint ordered ranges only until we reach this year. The
    // sparse carry index covers earlier starts, even for multi-year events.
    // Split on the year prefix so fractional seconds at midnight keep the
    // original overlap semantics. The tuple cursor also handles tied starts.
    const prefix = String(year);
    const cursor = after?.start ?? "";
    const select = `SELECT id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
                detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours,
                forest_fraction, dominant_landcover, cropland_burn
         FROM fire_events`;
    const carry = cursor < prefix
      ? `${select}
         WHERE substr(start, 1, 4) <> substr(end, 1, 4)
           AND start < ?6 AND end >= ?2 AND (start,id) > (?3,?4)
         UNION ALL `
      : "";
    const lower = carry ? "start >= ?6" : "(start,id) > (?3,?4)";
    const statement = this.db.prepare(`${carry}${select}
         WHERE start < ?1 AND end >= ?2 AND ${lower}
         ORDER BY start, id LIMIT ?5`);
    const response = await statement
      .bind(`${year + 1}-01-01T00:00:00Z`, `${year}-01-01T00:00:00Z`, cursor, after?.id ?? "", limit, ...(carry ? [prefix] : []))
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
         ORDER BY e.detection_count DESC, e.start DESC, e.id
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

  async getFwiStates(beforeDay?: string): Promise<FwiCellState[]> {
    if (beforeDay) {
      // Ignore old forecast-horizon checkpoints. Prefer ERA5 when the same
      // cell/day has both reanalysis and forecast values; retain state-only
      // history imports as a fallback. This needs no destructive migration.
      const response = await this.db.prepare(`
        WITH latest AS (
          SELECT cell_id, MAX(day) AS day FROM fwi_daily WHERE day < ?1 GROUP BY cell_id
        ), candidates AS (
          SELECT cell_id, lat, lon, day, temp_c, rh_pct, wind_kmh, precip_mm,
                 ffmc, dmc, dc, isi, bui, fwi, class,
                 CASE kind WHEN 'era5' THEN 0 ELSE 1 END AS priority
          FROM fwi_daily JOIN latest USING (cell_id, day)
          UNION ALL
          SELECT cell_id, lat, lon, day, temp_c, rh_pct, wind_kmh, precip_mm,
                 ffmc, dmc, dc, isi, bui, fwi, class, 2 AS priority
          FROM fwi_cell_state WHERE day < ?1
        ), ranked AS (
          SELECT *, ROW_NUMBER() OVER (PARTITION BY cell_id ORDER BY day DESC, priority) AS rank
          FROM candidates
        ) SELECT * FROM ranked WHERE rank = 1
      `).bind(beforeDay).all<FwiStateRow>();
      return (response.results ?? []).map(rowToFwiState);
    }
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

  // Fetch all fields that influence persistence. Read actual memberships
  // and day rows too, so retries repair incomplete batches after interruption.
  private async previousEvents(ids: readonly string[]): Promise<Map<string, PreviousEvent>> {
    const kept = new Map<string, PreviousEvent>();
    for (const group of chunks(ids, 80)) {
      const marks = group.map(() => "?").join(",");
      const events = await this.db.prepare(`SELECT e.*,
        (SELECT json_group_array(detection_id) FROM event_detections WHERE event_id=e.id) AS members
        FROM fire_events e WHERE e.id IN (${marks})`).bind(...group).all<EventRow & {members:string}>();
      if (!events.results.length) continue;
      for (const row of events.results) {
        kept.set(row.id,{row,members:new Set<string>(JSON.parse(row.members)),days:new Map()});
      }
      const daily = await this.db.prepare(`SELECT * FROM event_daily_stats WHERE event_id IN (${marks})`)
        .bind(...group).all<EventDailyStat>();
      for (const day of daily.results) kept.get(day.event_id)?.days.set(day.day,day);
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

  private planFilterWrites(
    loaded: FilterRow[],
    marked: ReadonlySet<string>,
    writeIds: ReadonlySet<string>,
    landcoverKnown: boolean,
    adminKnown = false,
    verified: ReadonlySet<string> = new Set(),
    builtUpKm = BUILTUP_MIN_DISTANCE_KM,
  ): FilterWrite[] {
    if (loaded.length === 0 || writeIds.size === 0) return [];
    const inputs = loaded.map((row) => filterRowToInput(row, landcoverKnown, adminKnown, verified.has(String(row.id))));
    const persistent = persistentIdsFromMarked(inputs, marked);
    const { dropped, publicPoints } = classifyDetections(inputs, false, undefined, persistent, builtUpKm);
    const reason = new Map(dropped.map((item) => [item.id, item.reason]));
    const label = new Map(publicPoints.map((point) => [point.id, point.label]));
    const current = new Map(loaded.map((row) => [String(row.id), row]));
    const writes: FilterWrite[] = [];
    for (const row of inputs) {
      if (!writeIds.has(row.id)) continue;
      const prev = current.get(row.id);
      let nextReason = reason.get(row.id) ?? null;
      let nextLabel = label.get(row.id) ?? null;
      const forestNews =
        verified.has(row.id) && (Number(prev?.landcover_class) === 10 || Number(prev?.landcover_class) === 95);
      const preserved = prev?.filter_reason ?? null;
      const keepMask =
        preserved === "urban" || preserved === "industrial" || preserved === "static" || preserved === "near_built_up";
      if ((keepMask || preserved === "urban_unit") && !(preserved === "urban_unit" && forestNews) && isFilterReason(preserved)) {
        nextReason = preserved;
        nextLabel = null;
      }
      if ((prev?.filter_reason ?? null) === nextReason && (prev?.label ?? null) === nextLabel) continue;
      writes.push({ id: row.id, filter_reason: nextReason, label: nextLabel });
    }
    return writes;
  }

  private async applyFilterWrites(writes: readonly FilterWrite[]): Promise<void> {
    const updateSql = "UPDATE detections SET filter_reason = ?1, label = ?2 WHERE id = ?3";
    for (const chunk of chunks(writes, 50)) {
      await this.db.batch(
        chunk.map((row) => this.db.prepare(updateSql).bind(row.filter_reason, row.label, row.id)),
      );
    }
  }

  private async assignAndWrite(
    loaded: FilterRow[],
    marked: ReadonlySet<string>,
    writeIds: ReadonlySet<string>,
    landcoverKnown: boolean,
    builtUpKm = BUILTUP_MIN_DISTANCE_KM,
  ): Promise<number> {
    const names = await this.detectionColumns();
    const adminKnown = names.has("commune_kind");
    const verified = await this.verifiedDetectionIds([...writeIds], adminKnown);
    const writes = this.planFilterWrites(loaded, marked, writeIds, landcoverKnown, adminKnown, verified, builtUpKm);
    await this.applyFilterWrites(writes);
    return writes.length;
  }

  /** Detections whose event already has an http(s) news match at or above the threshold. */
  private async verifiedDetectionIds(ids: readonly string[], enabled: boolean): Promise<Set<string>> {
    const verified = new Set<string>();
    if (!enabled || ids.length === 0) return verified;
    const table = await this.db
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'news_matches'")
      .all<{ ok: number }>();
    if ((table.results ?? []).length === 0) return verified;
    for (const chunk of chunks(ids, 40)) {
      const placeholders = chunk.map((_, index) => `?${index + 1}`).join(", ");
      const response = await this.db
        .prepare(
          `SELECT DISTINCT ed.detection_id AS detection_id
           FROM event_detections ed
           INNER JOIN news_matches n ON n.event_id = ed.event_id
           WHERE ed.detection_id IN (${placeholders})
             AND ed.detection_id IS NOT NULL
             AND n.match_score >= ${NEWS_MATCH_THRESHOLD}
             AND (
               lower(substr(n.url, 1, 8)) = 'https://'
               OR lower(substr(n.url, 1, 7)) = 'http://'
             )`,
        )
        .bind(...chunk)
        .all<{ detection_id: string }>();
      for (const row of response.results ?? []) verified.add(String(row.detection_id));
    }
    return verified;
  }

  private filterSelect(names: Set<string>): string {
    const landcover = names.has("landcover_class") ? "landcover_class" : "NULL";
    const type = names.has("type") ? "type" : "NULL";
    const province = names.has("province") ? "province" : "NULL";
    const urban = names.has("near_built_up") ? "near_built_up" : "NULL";
    const commune = names.has("commune_kind") ? "commune_kind" : "NULL";
    const district = names.has("district_kind") ? "district_kind" : "NULL";
    return `SELECT id, lat, lon, frp, confidence, satellite, instrument, acq_datetime_utc,
              ${province} AS province_code, ${landcover} AS landcover_class, ${type} AS type,
              filter_reason, label, ${urban} AS near_built_up,
              ${commune} AS commune_kind, ${district} AS district_kind
       FROM detections`;
  }

  private async filterRowsWhere(names: Set<string>, where: string, binds: (string | number)[]): Promise<FilterRow[]> {
    const response = await this.db.prepare(`${this.filterSelect(names)} WHERE ${where}`).bind(...binds).all<FilterRow>();
    return response.results ?? [];
  }

  private async filterRowsBetween(names: Set<string>, start: string, end: string): Promise<FilterRow[]> {
    return this.filterRowsWhere(names, "acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2", [start, end]);
  }

  private async filterRowsInCells(
    names: Set<string>,
    start: string,
    end: string,
    cells: readonly { latk: number; lonk: number }[],
  ): Promise<FilterRow[]> {
    const rows: FilterRow[] = [];
    for (const group of chunks(cells, 30)) {
      const ors = group.map((_, index) => {
        const lat = index * 2 + 3;
        const lon = lat + 1;
        return `(CAST(ROUND(lat * 100) AS INTEGER) = ?${lat} AND CAST(ROUND(lon * 100) AS INTEGER) = ?${lon})`;
      });
      const binds: (string | number)[] = [start, end];
      for (const cell of group) binds.push(cell.latk, cell.lonk);
      rows.push(
        ...(await this.filterRowsWhere(
          names,
          `acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND (${ors.join(" OR ")})`,
          binds,
        )),
      );
    }
    return rows;
  }

  private async cellDayStats(
    ingestedAt: string,
    start: string,
    end: string,
    cells: readonly { latk: number; lonk: number }[],
  ): Promise<Map<string, { total: number; fresh: number }>> {
    const stats = new Map<string, { total: number; fresh: number }>();
    for (const group of chunks(cells, 30)) {
      const ors = group.map((_, index) => {
        const lat = index * 2 + 4;
        const lon = lat + 1;
        return `(CAST(ROUND(lat * 100) AS INTEGER) = ?${lat} AND CAST(ROUND(lon * 100) AS INTEGER) = ?${lon})`;
      });
      const binds: (string | number)[] = [ingestedAt, start, end];
      for (const cell of group) binds.push(cell.latk, cell.lonk);
      const response = await this.db
        .prepare(
          `SELECT CAST(ROUND(lat * 100) AS INTEGER) AS latk,
                  CAST(ROUND(lon * 100) AS INTEGER) AS lonk,
                  substr(acq_datetime_utc, 1, 10) AS day,
                  COUNT(*) AS total,
                  SUM(CASE WHEN ingested_at = ?1 THEN 1 ELSE 0 END) AS fresh
           FROM detections
           WHERE acq_datetime_utc >= ?2 AND acq_datetime_utc < ?3
             AND (${ors.join(" OR ")})
           GROUP BY 1, 2, 3`,
        )
        .bind(...binds)
        .all<{ latk: number; lonk: number; day: string; total: number; fresh: number }>();
      for (const row of response.results ?? []) {
        stats.set(`${Number(row.latk)}:${Number(row.lonk)}|${row.day}`, { total: Number(row.total), fresh: Number(row.fresh) });
      }
    }
    return stats;
  }

  private async persistentMarks(
    start: string,
    end: string,
    cells?: readonly { latk: number; lonk: number }[],
  ): Promise<Set<string>> {
    const cellDays: { lat: number; lon: number; day: string }[] = [];
    const pull = async (extra: string, binds: (string | number)[]) => {
      const grouped = await this.db
        .prepare(
          `SELECT CAST(ROUND(lat * 100) AS INTEGER) AS latk,
                  CAST(ROUND(lon * 100) AS INTEGER) AS lonk,
                  substr(acq_datetime_utc, 1, 10) AS day
           FROM detections
           WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 ${extra}
           GROUP BY 1, 2, 3`,
        )
        .bind(...binds)
        .all<{ latk: number; lonk: number; day: string }>();
      for (const row of grouped.results ?? []) {
        cellDays.push({ lat: Number(row.latk) / 100, lon: Number(row.lonk) / 100, day: String(row.day) });
      }
    };
    if (!cells) {
      await pull("", [start, end]);
    } else {
      for (const group of chunks(cells, 30)) {
        const ors = group.map((_, index) => {
          const lat = index * 2 + 3;
          const lon = lat + 1;
          return `(CAST(ROUND(lat * 100) AS INTEGER) = ?${lat} AND CAST(ROUND(lon * 100) AS INTEGER) = ?${lon})`;
        });
        const binds: (string | number)[] = [start, end];
        for (const cell of group) binds.push(cell.latk, cell.lonk);
        await pull(`AND (${ors.join(" OR ")})`, binds);
      }
    }
    return persistentSpotMonths(cellDays);
  }

  private async runBatch(statements: D1PreparedStatement[]): Promise<void> {
    for (const chunk of chunks(statements, 50)) {
      if (chunk.length > 0) await this.db.batch(chunk);
    }
  }

  private async detectionColumns(): Promise<Set<string>> {
    const response = await this.db.prepare("PRAGMA table_info(detections)").all<{ name: string }>();
    return new Set((response.results ?? []).map((column) => column.name));
  }

  private async dailyColumns(): Promise<Set<string>> {
    const response = await this.db.prepare("PRAGMA table_info(event_daily_stats)").all<{ name: string }>();
    return new Set((response.results ?? []).map((column) => column.name));
  }
}

interface PreviousEvent {
  row: EventRow;
  members: Set<string>;
  days: Map<string,EventDailyStat>;
}

// updated_at is a change timestamp. Do not advance it on an identical replay.
// Province rollups, displaced links, retired details and R2 recovery still run.
function unchangedEvents(args: ReplaceEventsArgs, previous: Map<string,PreviousEvent>, withPublic:boolean) {
  const unchanged = new Set<string>();
  const daily = new Map<string,EventDailyStat[]>();
  for (const d of args.daily) {
    const list = daily.get(d.event_id) ?? [];
    list.push(d);
    daily.set(d.event_id,list);
  }
  for (const event of args.events) {
    const old = previous.get(event.id);
    if (!old || old.members.size !== event.detection_ids.length ||
        !event.detection_ids.every(id => old.members.has(id))) continue;
    const row = old.row;
    if (row.start !== event.start || row.end !== event.end ||
        row.centroid_lat !== event.centroid.lat || row.centroid_lon !== event.centroid.lon ||
        row.bbox_west !== event.bbox.west || row.bbox_east !== event.bbox.east ||
        row.bbox_south !== event.bbox.south || row.bbox_north !== event.bbox.north ||
        row.detection_count !== event.detection_count || row.max_frp !== event.max_frp ||
        row.sum_frp !== event.sum_frp || row.est_area_ha !== event.est_area_ha ||
        row.cluster_eps_km !== event.cluster_eps_km || row.cluster_eps_hours !== event.cluster_eps_hours ||
        (event.province ?? row.province) !== row.province ||
        (event.forest_fraction ?? row.forest_fraction) !== row.forest_fraction ||
        (event.dominant_landcover ?? row.dominant_landcover) !== row.dominant_landcover ||
        (event.cropland_burn ?? row.cropland_burn) !== row.cropland_burn) continue;
    const days = daily.get(event.id) ?? [];
    if (days.length !== old.days.size || !days.every(d => {
      const before = old.days.get(d.day);
      return before && before.detection_count === d.detection_count && before.max_frp === d.max_frp &&
        before.sum_frp === d.sum_frp && before.est_area_ha === d.est_area_ha &&
        (!withPublic || (before.public_detection_count === (d.public_detection_count ?? 0) &&
          before.public_sum_frp === (d.public_sum_frp ?? 0) && before.public_max_frp === (d.public_max_frp ?? 0)));
    })) continue;
    unchanged.add(event.id);
  }
  return unchanged;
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
  province?: string | null;
  filter_reason?: string | null;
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
  const detection: Detection = {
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
  if ("province" in row) detection.province = row.province ?? null;
  if ("filter_reason" in row) detection.filter_reason = row.filter_reason ?? null;
  return detection;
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

interface FilterRow {
  id: string;
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  instrument: string | null;
  acq_datetime_utc: string;
  province_code: string | null;
  landcover_class: number | null;
  type: number | null;
  filter_reason?: string | null;
  label?: string | null;
  near_built_up?: number | null;
  commune_kind?: string | null;
  district_kind?: string | null;
}

function filterRowToInput(row: FilterRow, landcoverKnown = true, adminKnown = false, newsVerified = false) {
  const input = detectionToClassified({
    id: String(row.id),
    satellite: String(row.satellite ?? ""),
    instrument: String(row.instrument ?? ""),
    acq_datetime_utc: String(row.acq_datetime_utc),
    lat: Number(row.lat),
    lon: Number(row.lon),
    frp: row.frp == null ? null : Number(row.frp),
    confidence: String(row.confidence ?? ""),
    brightness: null,
    daynight: "D",
    source: "",
    type: row.type == null ? null : Number(row.type),
    scan: null,
    track: null,
    version: null,
    brightness_2: null,
    province: row.province_code == null ? null : String(row.province_code),
    landcover_class: landcoverKnown ? (row.landcover_class == null ? null : Number(row.landcover_class)) : undefined,
    near_built_up: Number(row.near_built_up) === 1,
  });
  if (adminKnown) {
    input.commune_kind = row.commune_kind ?? null;
    input.district_kind = row.district_kind ?? null;
    input.news_verified = newsVerified;
  }
  return input;
}

function clusterLoadFrom(rows: readonly DetectionRow[]): ClusterLoad {
  const detections: Detection[] = [];
  const seen = new Set<string>();
  const eventIdByDetection = new Map<string, string>();
  for (const row of rows) {
    if (row.event_id && !eventIdByDetection.has(row.id)) eventIdByDetection.set(row.id, row.event_id);
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    detections.push(rowToDetection(row));
  }
  return { detections, eventIdByDetection };
}

function cellKey(lat: number, lon: number): string {
  return `${Math.round(lat * 100)}:${Math.round(lon * 100)}`;
}

function uniqueCells(rows: readonly FilterRow[]): { latk: number; lonk: number }[] {
  const seen = new Set<string>();
  const cells: { latk: number; lonk: number }[] = [];
  for (const row of rows) {
    const latk = Math.round(Number(row.lat) * 100);
    const lonk = Math.round(Number(row.lon) * 100);
    const key = `${latk}:${lonk}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cells.push({ latk, lonk });
  }
  return cells;
}

function nearIngested(row: FilterRow, ingested: readonly FilterRow[]): boolean {
  const point = filterRowToInput(row);
  for (const other of ingested) {
    if (String(other.id) === String(row.id)) continue;
    if (withinCorroboration(point, filterRowToInput(other))) return true;
  }
  return false;
}

export interface FilterWrite {
  id: string;
  filter_reason: string | null;
  label: string | null;
}

/** Half-open instant range. `...00Z` and `...00.000Z` are the same instant. */
function inHalfOpen(iso: string, start: string, end: string): boolean {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return false;
  return time >= Date.parse(start) && time < Date.parse(end);
}

function utcMonthStart(iso: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[1]}-${match[2]}-01T00:00:00.000Z`;
}

function utcNextMonth(monthStart: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(monthStart);
  if (!match) return monthStart;
  let year = Number(match[1]);
  let month = Number(match[2]) + 1;
  if (month === 13) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, "0")}-01T00:00:00.000Z`;
}

function utcAddMonths(monthStart: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})/.exec(monthStart);
  if (!match) return monthStart;
  const index = Number(match[1]) * 12 + (Number(match[2]) - 1) + delta;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return `${year}-${String(month).padStart(2, "0")}-01T00:00:00.000Z`;
}

function utcNextYear(monthStart: string): string {
  const match = /^(\d{4})/.exec(monthStart);
  if (!match) return monthStart;
  return `${Number(match[1]) + 1}-01-01T00:00:00.000Z`;
}

function nextUtcDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + 1)).toISOString().slice(0, 10);
}

/** Undefined stays NULL in SQL. A sampled class is stored as that integer. */
function storedLandcover(value: number | null | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
