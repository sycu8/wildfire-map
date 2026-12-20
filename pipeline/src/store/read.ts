import {forestPasses} from "./forest.ts";
import type { BBoxQuery } from "../api/validate.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import { API_MAX_RANGE_DAYS, CURRENT_MAP_DAYS, NEWS_MATCH_THRESHOLD } from "../config.ts";
import { addUtcDays } from "../export/vietnam-stats.ts";
import {
  classifyDetections,
  dedupeKept,
  emptySummary,
  forestSql,
  isFilterReason,
  isForestClass,
  LANDCOVER_SHARE_DENOMINATOR,
  landcoverSharePending,
  landcoverSql,
  withinCorroboration,
  type ClassifiedInput,
  type FilterSummary,
  type FireLabel,
  type PublicPoint,
} from "../filter/public.ts";
import { isPublicArticleUrl } from "../news/url.ts";
import { publicWhere } from "./public-sql.ts";

export interface FirePoint {
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  acq_datetime_utc: string;
  province_code: string | null;
  id?: string;
  instrument?: string;
  landcover_class?: number | null;
  type?: number | null;
  label?: FireLabel;
  /** True when this detection's event has a public http(s) news match. */
  verified?: boolean;
}

export interface StoredNewsLink {
  url: string;
  summary: string;
  source_name: string | null;
  published_at: string | null;
}

function publicNews(rows: readonly StoredNewsLink[]): StoredNewsLink[] {
  return rows.filter((row) => isPublicArticleUrl(row.url));
}

export interface StoredFire {
  id: string;
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  instrument: string;
  acq_datetime_utc: string;
  province_code: string | null;
  landcover_class: number | null;
  type: number | null;
  label: FireLabel;
  event_id: string | null;
  district: string | null;
  commune_vi: string | null;
  commune_en: string | null;
  district_vi: string | null;
  district_en: string | null;
  stac_json: string | null;
  news: StoredNewsLink[];
}

export interface ProvinceCount {
  province_code: string | null;
  count: number;
  frp_sum: number;
  frp_max: number | null;
}

export type MapObservation = [lon: number, lat: number, frp: number | null, id: string, province: string];

export interface HeatBin {
  lon: number;
  lat: number;
  count: number;
  frp_sum: number;
  frp_max: number | null;
}

export interface MissingWindow {
  source: string;
  date: string;
  day_range: number;
}

export interface PipelineRunRow {
  job: string;
  source: string;
  started_at: string;
  finished_at: string;
  status: string;
  detail?: string | null;
}

export interface CronSuccess {
  job: string;
  finished_at: string;
  status: string;
}

export interface DataFreshness {
  /** Newest publicly displayable hotspot, not the last ingest timestamp. */
  latest_detection_utc: string | null;
  /** Latest source acquisition, independently of the public confidence gate. */
  latest_source_detection_utc?: string | null;
  /**
   * First and last detection dates actually stored, plus whether the area
   * catch-up left windows out. Null when D1 has no rows and no coverage row.
   */
  missing_landcover?: number | null;
  coverage?: { from: string; to: string; partial: boolean; missing: MissingWindow[] } | null;
  backfill: { from: string; to: string; partial: boolean; missing: MissingWindow[] } | null;
  /** Latest successful firms and fwi cron, one row per job. */
  crons: CronSuccess[];
}

export const EMPTY_FRESHNESS: DataFreshness = {
  latest_detection_utc: null,
  backfill: null,
  crons: [],
};

export interface FireRead {
  forestPasses?(args:Parameters<typeof forestPasses>[1]):ReturnType<typeof forestPasses>;
  queryFires(args: { province?: string;
    start: string;
    end: string;
    bbox: BBoxQuery | null;
    limit: number;
  }): Promise<FirePoint[]>;
  /**
   * News-confirmed points in a history window. The current map already returns
   * only those points from `queryFires`, so this is empty there.
   */
  verifiedFires?(args: { province?: string; start: string; end: string; bbox: BBoxQuery | null }): Promise<FirePoint[]>;
  queryProvinceFires(args: { province: string; start: string; end: string; limit: number }): Promise<FirePoint[]>;
  countFires(args: { province?: string; start: string; end: string; bbox: BBoxQuery | null }): Promise<number>;
  /**
   * True when more than 5% of detections in `[start, end)` have a null
   * `landcover_class`. Unclassified points remain hidden.
   */
  landcoverPending?(start: string, end: string): Promise<boolean>;
  mapPoints?(args: {start: string; end: string; bbox: BBoxQuery | null}): Promise<MapObservation[] | null>;
  heat(args: { start: string; end: string; bbox: BBoxQuery | null; cell: number }): Promise<HeatBin[]>;
  counts(start: string, end: string): Promise<ProvinceCount[]>;
  /** `daily` only when the full-rebuild marker covers `[start, end)`. */
  totalsFrom?(start: string, end: string): Promise<"daily" | "detections">;
  lastUpdated(): Promise<string | null>;
  provincesSince(start: string): Promise<string[]>;
  lastRuns(): Promise<PipelineRunRow[]>;
  sourceRuns?(): Promise<PipelineRunRow[]>;
  freshness(): Promise<DataFreshness>;
  /** Present when the read model can load one public fire. Absent means 404. */
  getFire?(id: string): Promise<StoredFire | null>;
  /** Counts by drop reason. No coordinates. Optional bounds limit the aggregate. */
  filterSummary?(start?: string, end?: string): Promise<FilterSummary>;
}

interface FireSqlRow {
  id: string;
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  instrument?: string;
  acq_datetime_utc: string;
  filter_reason?: string | null;
  label?: string | null;
  province_code: string | null;
  landcover_class?: number | null;
  type?: number | null;
  verified?: number | null;
  near_built_up?: number | null;
}

interface FireDetailRow extends FireSqlRow {
  event_id: string | null;
  district: string | null;
  commune_vi?: string | null;
  commune_en?: string | null;
  district_vi?: string | null;
  district_en?: string | null;
  stac_json: string | null;
}

export class D1FireRead implements FireRead {
  private columnNames: Set<string> | null = null;
  private pendingByKey = new Map<string, boolean>();
  private hasIncidents = false;
  private hasPcccr = false;
  private newsGate: boolean | null = null;
  private columnRead: Promise<Set<string>> | null = null;
  private newsRead: Promise<boolean> | null = null;
  private pendingReads = new Map<string, Promise<boolean>>();

  constructor(private readonly db: D1Database, private readonly selectedOnly = false) {}

  async forestPasses(args:Parameters<typeof forestPasses>[1]){
    if(this.selectedOnly)return [];
    // Older test/preview databases may predate the PCCCR archive.
    await this.newsVerified();
    return this.hasPcccr ? forestPasses(this.db,args) : [];
  }

  async queryFires(args: { province?: string; start: string; end: string; bbox: BBoxQuery | null; limit: number }): Promise<FirePoint[]> {
    const points = await this.publicPoints(args);
    return points.slice(0, args.limit).map(toFirePoint);
  }

  async verifiedFires(args: { province?: string; start: string; end: string; bbox: BBoxQuery | null }): Promise<FirePoint[]> {
    if (!(await this.newsVerified())) return [];
    const cols = await this.columns();
    const binds: (string | number)[] = [args.start, args.end];
    let where = "acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2";
    if (args.bbox) {
      where += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    if (args.province) {
      binds.push(args.province);
      where += ` AND province = ?${binds.length}`;
    }
    if (cols.has("province")) where += " AND province IS NOT NULL";
    where += forestAnd(cols);
    where += urbanAnd(cols);
    where += ` AND ${newsMatchSql("id")}${this.unlinked("id")}`;
    const sql = cols.has("filter_reason")
      ? `SELECT * FROM (${indexedPublicReadSql(selectList(cols), where)}) ORDER BY acq_datetime_utc DESC, id DESC LIMIT 400`
      : `SELECT ${selectList(cols)} FROM detections WHERE ${where} ORDER BY acq_datetime_utc DESC, id DESC LIMIT 400`;
    const response = await this.db.prepare(sql).bind(...binds).all<FireSqlRow>();
    return (response.results ?? []).map((row) => ({ ...toFirePoint({ ...toClassified(row, cols), label: storedLabel(row.label) }), verified: true }));
  }

  async landcoverPending(start: string, end: string): Promise<boolean> {
    const key = `${start}\u0000${end}`;
    let read = this.pendingReads.get(key);
    if (!read) {
      read = this.pendingBetween(start, end).finally(() => this.pendingReads.delete(key));
      this.pendingReads.set(key, read);
    }
    return read;
  }

  async queryProvinceFires(args: { province: string; start: string; end: string; limit: number }): Promise<FirePoint[]> {
    const cols = await this.columns();
    const where = `province = ?1 AND acq_datetime_utc >= ?2 AND acq_datetime_utc < ?3${forestAnd(cols)}${urbanAnd(cols)}${await this.verifiedAnd("id", args)}`;
    const sql = cols.has("filter_reason")
      ? `SELECT id, lat, lon, frp, confidence, satellite, acq_datetime_utc, province_code
         FROM (${indexedPublicReadSql(
           "lat, lon, frp, confidence, satellite, acq_datetime_utc, province AS province_code, id",
           where,
         )})
         ORDER BY acq_datetime_utc DESC, id DESC
         LIMIT ?4`
      : `SELECT lat, lon, frp, confidence, satellite, acq_datetime_utc, province AS province_code
         FROM detections
         WHERE ${where}
         ORDER BY acq_datetime_utc DESC, id DESC
         LIMIT ?4`;
    const response = await this.db
      .prepare(sql)
      .bind(args.province, args.start, args.end, args.limit)
      .all<FireSqlRow>();
    return (response.results ?? []).map((row) => ({
      ...(row.id?{id:row.id}:{}),
      lat: Number(row.lat),
      lon: Number(row.lon),
      frp: row.frp == null ? null : Number(row.frp),
      confidence: String(row.confidence ?? ""),
      satellite: String(row.satellite ?? ""),
      acq_datetime_utc: row.acq_datetime_utc,
      province_code: row.province_code,
    }));
  }

  async countFires(args: { province?: string; start: string; end: string; bbox: BBoxQuery | null }): Promise<number> {
    const cols = await this.columns();
    if (cols.has("filter_reason")) return this.countSql(args);
    return (await this.publicPoints({ ...args, limit: Number.MAX_SAFE_INTEGER })).length;
  }

  // One bounded shard. Keep sensor coordinates and IDs so picking opens the original observation.
  async mapPoints(args: {start: string; end: string; bbox: BBoxQuery | null}): Promise<MapObservation[] | null> {
    const cols = await this.columns();
    const binds: (string | number)[] = [args.start, args.end];
    let where = "acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND province IS NOT NULL";
    if (args.bbox) {
      where += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    where += forestAnd(cols) + urbanAnd(cols) + await this.verifiedAnd("id", args);
    const sql = indexedPublicReadSql("lon, lat, frp, id, province", where) + " LIMIT 20001";
    const { results } = await this.db.prepare(sql).bind(...binds)
      .all<{lon:number; lat:number; frp:number|null; id:string; province:string}>();
    if (results.length > 20000) return null;
    return results.map(row => [row.lon, row.lat, row.frp, row.id, row.province]);
  }

  async heat(args: { start: string; end: string; bbox: BBoxQuery | null; cell: number }): Promise<HeatBin[]> {
    const cols = await this.columns();
    if (cols.has("filter_reason")) return this.heatSql(args);
    const points = await this.publicPoints({ ...args, limit: Number.MAX_SAFE_INTEGER });
    const bins = new Map<string, HeatBin>();
    for (const point of points) {
      const lon = roundCell(Math.round(point.lon / args.cell) * args.cell);
      const lat = roundCell(Math.round(point.lat / args.cell) * args.cell);
      const key = `${lon}:${lat}`;
      const prev = bins.get(key);
      if (!prev) {
        bins.set(key, { lon, lat, count: 1, frp_sum: point.frp ?? 0, frp_max: point.frp });
      } else {
        prev.count += 1;
        prev.frp_sum += point.frp ?? 0;
        if (point.frp != null && (prev.frp_max == null || point.frp > prev.frp_max)) prev.frp_max = point.frp;
      }
    }
    return [...bins.values()].sort((a, b) => b.count - a.count || a.lon - b.lon || a.lat - b.lat);
  }

  async counts(start: string, end: string): Promise<ProvinceCount[]> {
    // province_daily_stats was rolled up before the urban mask, so it still
    // counts town points. Count the detection rows once news_matches exists.
    if (await this.newsVerified()) return this.countsFromDetections(start, end);
    if (await this.landcoverPending(start, end)) return this.countsFromDetections(start, end);
    const window = coverageWindow(start, end);
    if (daySpan(window.fromDay, window.endDay) > API_MAX_RANGE_DAYS + 1 && (await this.coverageCovers(window))) {
      return this.countsFromDaily(window.fromDay, window.endDay);
    }
    return this.countsFromDetections(start, end);
  }

  async totalsFrom(start: string, end: string): Promise<"daily" | "detections"> {
    if (await this.newsVerified()) return "detections";
    if (await this.landcoverPending(start, end)) return "detections";
    const window = coverageWindow(start, end);
    if (daySpan(window.fromDay, window.endDay) <= API_MAX_RANGE_DAYS + 1) return "detections";
    return (await this.coverageCovers(window)) ? "daily" : "detections";
  }

  /** One-year and shorter totals. Grouped by the province on the detection. */
  private async countsFromDetections(start: string, end: string): Promise<ProvinceCount[]> {
    const cols = await this.columns();
    const gate = await this.verifiedAnd("id", { start, end });
    const urban = urbanAnd(cols);
    const sql = cols.has("filter_reason")
      ? `SELECT province_code,
                COUNT(*) AS count,
                COALESCE(SUM(frp), 0) AS frp_sum,
                MAX(frp) AS frp_max
         FROM (${indexedPublicReadSql(
           "province AS province_code, frp",
           `acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND ${publicWhere("")}${forestAnd(cols)}${urban}${gate}`,
         )})
         GROUP BY province_code`
      : `SELECT province AS province_code,
                COUNT(*) AS count,
                COALESCE(SUM(frp), 0) AS frp_sum,
                MAX(frp) AS frp_max
         FROM detections
         WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND ${publicWhere("detections")}${forestAnd(cols, "detections.landcover_class")}${urbanAnd(cols, "detections.near_built_up")}${await this.verifiedAnd("detections.id", { start, end })}
         GROUP BY province`;
    const response = await this.db.prepare(sql).bind(start, end).all<ProvinceCount>();
    return mapCounts(response.results ?? []);
  }

  /**
   * Five-year totals from `province_daily_stats`. `endDay` is exclusive.
   * Call only when `coverageCovers` is true. A partial table is not read.
   */
  private async countsFromDaily(fromDay: string, endDay: string): Promise<ProvinceCount[]> {
    const response = await this.db
      .prepare(
        `SELECT province AS province_code,
                SUM(detection_count) AS count,
                COALESCE(SUM(sum_frp), 0) AS frp_sum,
                MAX(max_frp) AS frp_max
         FROM province_daily_stats INDEXED BY idx_province_daily_stats_day
         WHERE day >= ?1 AND day < ?2
         GROUP BY province`,
      )
      .bind(fromDay, endDay)
      .all<ProvinceCount>();
    return mapCounts(response.results ?? []);
  }

  /**
   * The marker must cover the UTC days the Vietnam window touches.
   * This select does not write `start_day` or `end_day`.
   */
  private async coverageCovers(window: { coveredFrom: string; endDay: string }): Promise<boolean> {
    const response = await this.db
      .prepare("SELECT start_day, end_day FROM province_daily_coverage WHERE id = 1")
      .all<{ start_day: string; end_day: string }>();
    const row = response.results?.[0];
    if (!row) return false;
    return row.start_day <= window.coveredFrom && row.end_day >= window.endDay;
  }

  async lastUpdated(): Promise<string | null> {
    const runs = await this.db
      .prepare(
        `SELECT finished_at AS last_updated FROM pipeline_runs
         WHERE status = 'ok' AND job = 'firms'
         ORDER BY finished_at DESC, id DESC
         LIMIT 1`,
      )
      .all<{ last_updated: string | null }>();
    return runs.results?.[0]?.last_updated ?? null;
  }

  async provincesSince(start: string): Promise<string[]> {
    const cols = await this.columns();
    const gate = await this.verifiedAnd("id", "history");
    const urban = urbanAnd(cols);
    if (cols.has("filter_reason")) {
      const province = cols.has("province") ? " AND province IS NOT NULL" : "";
      const response = await this.db
        .prepare(
          `SELECT DISTINCT province_code FROM (${indexedPublicReadSql(
            "province AS province_code",
            `acq_datetime_utc >= ?1${province}${forestAnd(cols)}${urban}${gate}`,
          )})`,
        )
        .bind(start)
        .all<{ province_code: string }>();
      return (response.results ?? []).map((row) => row.province_code);
    }
    const response = await this.db
      .prepare(
        `SELECT DISTINCT province AS province_code
         FROM detections
         WHERE ${publicWhere("")} AND acq_datetime_utc >= ?1${forestAnd(cols)}${urban}${gate}`,
      )
      .bind(start)
      .all<{ province_code: string }>();
    return (response.results ?? []).map((row) => row.province_code);
  }

  async lastRuns(): Promise<PipelineRunRow[]> {
    const response = await this.db
      .prepare(
        `SELECT job, source, started_at, finished_at, status, detail
         FROM pipeline_runs
         WHERE instr(source, '/') = 0 AND job != 'firms_source'
         ORDER BY id DESC
         LIMIT 40`,
      )
      .all<PipelineRunRow>();
    return response.results ?? [];
  }

  async sourceRuns(): Promise<PipelineRunRow[]> {
    const response = await this.db.prepare(`SELECT job, source, started_at, finished_at, status, detail
      FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY source ORDER BY id DESC) AS position
        FROM pipeline_runs WHERE job = 'firms_source') WHERE position <= 3 ORDER BY started_at DESC`).all<PipelineRunRow>();
    return response.results ?? [];
  }

  async freshness(): Promise<DataFreshness> {
    const cols = await this.columns();
    // Seek each endpoint independently. Avoid forcing an index on pre-0023
    // databases. Selected views still apply the full verification gate.
    const fast = !this.selectedOnly && ["filter_reason","landcover_class","province","near_built_up"].every(c => cols.has(c));
    const extremes = ["IS NULL", "= ''"].flatMap(reason => ["ASC", "DESC"].map(order =>
      `SELECT (SELECT acq_datetime_utc FROM detections WHERE filter_reason ${reason}
       AND province IS NOT NULL${forestAnd(cols)}${urbanAnd(cols)}
       ORDER BY acq_datetime_utc ${order} LIMIT 1) AS t`));
    const spanSql = fast ?
      `SELECT MIN(t) AS start, MAX(t) AS latest FROM (${extremes.join(" UNION ALL ")})` : cols.has("filter_reason")
      ? `SELECT MIN(acq_datetime_utc) AS start, MAX(acq_datetime_utc) AS latest FROM (${indexedPublicReadSql(
          "acq_datetime_utc",
          `${cols.has("province") ? "province IS NOT NULL" : "1=1"}${forestAnd(cols)}${urbanAnd(cols)}${await this.verifiedAnd("id", "history")}`,
        )})`
      : `SELECT MIN(acq_datetime_utc) AS start, MAX(acq_datetime_utc) AS latest FROM detections WHERE ${await this.publicClause("detections", false)}`;
    const span = await this.db.prepare(spanSql).all<{ start: string | null; latest: string | null }>();
    const start = span.results?.[0]?.start ?? null;
    const latest = span.results?.[0]?.latest ?? null;
    const sourceSpan = await this.db.prepare(`SELECT
      (SELECT MIN(acq_datetime_utc) FROM detections) AS earliest,
      (SELECT MAX(acq_datetime_utc) FROM detections) AS latest,
      ${cols.has("landcover_class") ? "(SELECT COUNT(*) FROM detections WHERE landcover_class IS NULL)" : "NULL"} AS missing_cover`).all<{ earliest: string | null; latest: string | null; missing_cover: number | null }>();
    const crons = await this.db
      .prepare(
        `SELECT job, finished_at, status FROM pipeline_runs
         WHERE status = 'ok' AND job IN ('firms', 'fwi')
           AND id IN (
             SELECT MAX(id) FROM pipeline_runs
             WHERE status = 'ok' AND job IN ('firms', 'fwi')
             GROUP BY job
           )
         ORDER BY job`,
      )
      .all<CronSuccess>();
    const coverage = await this.db
      .prepare(
        `SELECT status, detail FROM pipeline_runs
         WHERE job = 'backfill' AND source = 'coverage'
         ORDER BY id DESC LIMIT 1`,
      )
      .all<{ status: string; detail: string | null }>();
    const gap = parseCoverage(coverage.results?.[0]?.status, coverage.results?.[0]?.detail ?? null);
    const from = sourceSpan.results?.[0]?.earliest?.slice(0, 10) ?? start?.slice(0, 10) ?? gap?.from ?? null;
    const to = sourceSpan.results?.[0]?.latest?.slice(0, 10) ?? latest?.slice(0, 10) ?? gap?.to ?? null;
    return {
      latest_detection_utc: latest,
      latest_source_detection_utc: sourceSpan.results?.[0]?.latest ?? null,
      coverage: gap,
      missing_landcover: sourceSpan.results?.[0]?.missing_cover ?? null,
      backfill:
        from && to
          ? { from, to, partial: gap?.partial ?? false, missing: gap?.missing ?? [] }
          : null,
      crons: crons.results ?? [],
    };
  }

  async getFire(id: string): Promise<StoredFire | null> {
    const cols = await this.columns();
    const landcover = cols.has("landcover_class") ? "d.landcover_class" : "NULL";
    const type = cols.has("type") ? "d.type" : "NULL";
    const reason = cols.has("filter_reason") ? "d.filter_reason" : "NULL";
    const label = cols.has("label") ? "d.label" : "NULL";
    const urbanCol = cols.has("near_built_up") ? "d.near_built_up" : "NULL";
    const commune = cols.has("commune_vi")
      ? "d.commune_vi AS commune_vi, d.commune_en AS commune_en, d.district_vi AS district_vi, d.district_en AS district_en"
      : "NULL AS commune_vi, NULL AS commune_en, NULL AS district_vi, NULL AS district_en";
    const response = await this.db
      .prepare(
        `SELECT d.id, d.lat, d.lon, d.frp, d.confidence, d.satellite, d.instrument, d.acq_datetime_utc,
                d.province AS province_code, ${landcover} AS landcover_class, ${type} AS type,
                ${reason} AS filter_reason, ${label} AS label, ${urbanCol} AS near_built_up,
                ed.event_id AS event_id, det.district AS district, ${commune}, det.stac_json AS stac_json
         FROM detections d
         LEFT JOIN event_detections ed ON ed.detection_id = d.id
         LEFT JOIN event_detail det ON det.event_id = ed.event_id
         WHERE d.id = ?1${this.selectedOnly ? await this.verifiedAnd("d.id", "history") : ""}
         LIMIT 1`,
      )
      .bind(id)
      .all<FireDetailRow>();
    const row = response.results?.[0];
    if (!row) return null;
    if (cols.has("near_built_up") && Number(row.near_built_up) === 1) return null;
    const news = row.event_id ? await this.newsFor(row.event_id) : [];
    const input = toClassified(row, cols);
    if (cols.has("filter_reason")) {
      const stored = row.filter_reason ?? null;
      if (stored && stored !== "duplicate") return null;
      if (cols.has("landcover_class") && !isForestClass(row.landcover_class)) return null;
      if (!stored) {
        if (cols.has("province") && row.province_code == null) return null;
        return storedFire(input, storedLabel(row.label), row, news);
      }
      const hour = 60 * 60 * 1000;
      const start = new Date(Date.parse(row.acq_datetime_utc) - 24 * hour).toISOString();
      const end = new Date(Date.parse(row.acq_datetime_utc) + 24 * hour).toISOString();
      const province = cols.has("province") ? " AND province IS NOT NULL" : "";
      const cover = `${forestAnd(cols)}${urbanAnd(cols)}`;
      const neighbors = await this.db
        .prepare(
          `SELECT * FROM (${indexedPublicReadSql(
            selectList(cols),
            `acq_datetime_utc >= ?1 AND acq_datetime_utc <= ?2 AND lat >= ?3 AND lat <= ?4 AND lon >= ?5 AND lon <= ?6${province}${cover}`,
          )})`,
        )
        .bind(start, end, row.lat - 0.02, row.lat + 0.02, row.lon - 0.02, row.lon + 0.02)
        .all<FireSqlRow>();
      const nearby = (neighbors.results ?? []).map((item) => toClassified(item, cols));
      const { publicPoints } = dedupeKept(nearby);
      const chosen = publicPoints.find((point) => withinCorroboration(point, input));
      if (!chosen) return null;
      return storedFire(chosen, chosen.label, row, news);
    }
    const clause = await this.publicClause("detections", false);
    const hour = 60 * 60 * 1000;
    const start = new Date(Date.parse(row.acq_datetime_utc) - 24 * hour).toISOString();
    const end = new Date(Date.parse(row.acq_datetime_utc) + 24 * hour).toISOString();
    const neighbors = await this.db
      .prepare(
        `SELECT ${selectList(cols)}
         FROM detections
         WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc <= ?2
           AND lat >= ?3 AND lat <= ?4 AND lon >= ?5 AND lon <= ?6
           AND ${clause}`,
      )
      .bind(start, end, row.lat - 0.02, row.lat + 0.02, row.lon - 0.02, row.lon + 0.02)
      .all<FireSqlRow>();
    const nearby = (neighbors.results ?? []).map((item) => toClassified(item, cols));
    if (!nearby.some((item) => item.id === input.id)) return null;
    const { publicPoints } = dedupeKept(nearby);
    const chosen =
      publicPoints.find((point) => point.id === input.id) ??
      publicPoints.find((point) => withinCorroboration(point, input));
    if (!chosen) return null;
    return storedFire(chosen, chosen.label, row, news);
  }

  async filterSummary(start?: string, end?: string): Promise<FilterSummary> {
    const cols = await this.columns();
    if (cols.has("filter_reason")) return this.summaryFromColumn(start, end);
    const rows = await this.auditRows(start, end);
    return classifyDetections(rows.inputs, rows.truncated, bundledProvinceIndex).summary;
  }

  private async newsFor(eventId: string): Promise<StoredNewsLink[]> {
    if (await this.newsVerified()) {
      const response = await this.db
        .prepare(
          `SELECT url, title AS summary, source AS source_name, published_at
           FROM news_matches
           WHERE event_id = ?1 AND match_score >= ?2
           ORDER BY match_score DESC, published_at DESC, url`,
        )
        .bind(eventId, NEWS_MATCH_THRESHOLD)
        .all<StoredNewsLink>();
      return publicNews(response.results ?? []);
    }
    const response = await this.db
      .prepare(
        `SELECT url, summary, source_name, published_at
         FROM news_links
         WHERE event_id = ?1
         ORDER BY published_at, url`,
      )
      .bind(eventId)
      .all<StoredNewsLink>();
    return publicNews(response.results ?? []);
  }

  private async publicPoints(args: { province?: string;
    start: string;
    end: string;
    bbox: BBoxQuery | null;
    limit: number;
  }): Promise<PublicPoint[]> {
    const cols = await this.columns();
    const binds: (string | number)[] = [args.start, args.end];
    let where = "acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2";
    if (args.bbox) {
      where += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    if (args.province) {
      binds.push(args.province);
      where += ` AND province = ?${binds.length}`;
    }
    // Two equality searches. OR filter_reason = '' scans this index on a small table.
    const gate = await this.verifiedAnd("id", args);
    const urban = urbanAnd(cols);
    const flag = await this.verifiedSelect();
    const sql = cols.has("filter_reason")
      ? `SELECT * FROM (${indexedPublicReadSql(
          `${selectList(cols)}, ${flag}`,
          `${where}${cols.has("province") ? " AND province IS NOT NULL" : ""}${forestAnd(cols)}${urban}${gate}`,
        )}) ORDER BY acq_datetime_utc DESC, id DESC LIMIT ?${binds.length + 1}`
      : `SELECT ${selectList(cols)}, ${flag} FROM detections WHERE ${where} AND ${await this.publicClause("detections", false, args)} ORDER BY acq_datetime_utc DESC, id DESC`;
    // Legacy schemas still need the full set for deduplication; persisted filters do not.
    if (cols.has("filter_reason")) binds.push(args.limit);
    const response = await this.db.prepare(sql).bind(...binds).all<FireSqlRow>();
    const results = response.results ?? [];
    // Stored filter_reason is the only persistent test. Do not walk the table here.
    if (cols.has("filter_reason")) {
      return results.map((row) => ({ ...toClassified(row, cols), label: storedLabel(row.label), verified: Number(row.verified) === 1 }));
    }
    return dedupeKept(results.map((row) => ({ ...toClassified(row, cols), verified: Number(row.verified) === 1 }))).publicPoints;
  }

  private async auditRows(start?: string, end?: string): Promise<{ inputs: ClassifiedInput[]; truncated: boolean }> {
    const cols = await this.columns();
    const binds: string[] = [];
    let sql = `SELECT ${selectList(cols)} FROM detections`;
    if (start && end) {
      sql += " WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2";
      binds.push(start, end);
    }
    sql += " ORDER BY acq_datetime_utc, id LIMIT 50001";
    const response = await this.db.prepare(sql).bind(...binds).all<FireSqlRow>();
    const results = response.results ?? [];
    const truncated = results.length > 50000;
    return { inputs: results.slice(0, 50000).map((row) => toClassified(row, cols)), truncated };
  }

  private async summaryFromColumn(start?: string, end?: string): Promise<FilterSummary> {
    const cols = await this.columns();
    const unknownProvince = cols.has("province") ? "province IS NULL" : "0";
    const missingForest = cols.has("landcover_class")
      ? `WHEN (filter_reason IS NULL OR filter_reason = '') AND (landcover_class IS NULL OR landcover_class NOT IN (10, 95)) THEN CASE WHEN landcover_class = 40 THEN 'cropland' WHEN landcover_class = 50 THEN 'built_up' ELSE 'not_forest' END`
      : "";
    const binds: string[] = [];
    let sql = `SELECT CASE
         WHEN (filter_reason IS NULL OR filter_reason = '') AND ${unknownProvince} THEN 'outside_vn'
         ${missingForest}
         ELSE filter_reason
       END AS filter_reason, COUNT(*) AS n FROM detections`;
    if (start && end) {
      sql += " WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2";
      binds.push(start, end);
    }
    sql += " GROUP BY 1";
    const response = await this.db.prepare(sql).bind(...binds).all<{ filter_reason: string | null; n: number }>();
    const summary = emptySummary(false);
    let publicCount = 0;
    for (const row of response.results ?? []) {
      const n = Number(row.n);
      if (row.filter_reason == null || row.filter_reason === "") publicCount += n;
      else if (isFilterReason(row.filter_reason)) summary.counts[row.filter_reason] += n;
    }
    summary.counts.public = publicCount;
    summary.counts.kept = publicCount + summary.counts.duplicate;
    summary.truncated = false;
    return summary;
  }

  private async columns(): Promise<Set<string>> {
    if (this.columnNames) return this.columnNames;
    return this.columnRead ??= this.db.prepare("PRAGMA table_info(detections)").all<{ name: string }>()
      .then(response => this.columnNames = new Set((response.results ?? []).map(row => row.name)))
      .finally(() => { this.columnRead = null; });
  }

  private async countSql(args: { province?: string; start: string; end: string; bbox: BBoxQuery | null }): Promise<number> {
    const cols = await this.columns();
    const binds: (string | number)[] = [args.start, args.end];
    let where = "acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2";
    if (args.bbox) {
      where += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    if (args.province) {
      binds.push(args.province);
      where += ` AND province = ?${binds.length}`;
    }
    if (cols.has("province")) where += " AND province IS NOT NULL";
    where += forestAnd(cols);
    where += urbanAnd(cols);
    where += await this.verifiedAnd("id", args);
    const response = await this.db
      .prepare(`SELECT COUNT(*) AS total FROM (${indexedPublicReadSql("1", where)})`)
      .bind(...binds)
      .all<{ total: number }>();
    return Number(response.results?.[0]?.total ?? 0);
  }

  private async heatSql(args: { start: string; end: string; bbox: BBoxQuery | null; cell: number }): Promise<HeatBin[]> {
    const cols = await this.columns();
    const binds: (string | number)[] = [args.cell, args.start, args.end];
    let where = "acq_datetime_utc >= ?2 AND acq_datetime_utc < ?3";
    if (args.bbox) {
      where += " AND lon >= ?4 AND lat >= ?5 AND lon <= ?6 AND lat <= ?7";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    if (cols.has("province")) where += " AND province IS NOT NULL";
    where += forestAnd(cols);
    where += urbanAnd(cols);
    where += await this.verifiedAnd("id", args);
    const sql = `SELECT
        CAST(ROUND(lon / ?1) AS INTEGER) AS lon_bin,
        CAST(ROUND(lat / ?1) AS INTEGER) AS lat_bin,
        COUNT(*) AS count,
        COALESCE(SUM(frp), 0) AS frp_sum,
        MAX(frp) AS frp_max
      FROM (${indexedPublicReadSql("lon, lat, frp", where)})
      GROUP BY lon_bin, lat_bin ORDER BY count DESC, lon_bin, lat_bin`;
    const response = await this.db
      .prepare(sql)
      .bind(...binds)
      .all<{ lon_bin: number; lat_bin: number; count: number; frp_sum: number; frp_max: number | null }>();
    return (response.results ?? []).map((row) => ({
      lon: roundCell(Number(row.lon_bin) * args.cell),
      lat: roundCell(Number(row.lat_bin) * args.cell),
      count: Number(row.count),
      frp_sum: Number(row.frp_sum),
      frp_max: row.frp_max == null ? null : Number(row.frp_max),
    }));
  }

  private async publicClause(
    alias: string,
    pending = false,
    scope: { start: string; end: string } | "history" = "history",
  ): Promise<string> {
    const cols = await this.columns();
    const urban = urbanAnd(cols, `${alias}.near_built_up`);
    const gate = await this.verifiedAnd(`${alias}.id`, scope);
    if (cols.has("filter_reason")) {
      const province = cols.has("province") ? ` AND ${alias}.province IS NOT NULL` : "";
      // Indexed map reads use indexedPublicReadSql. This OR is only for a query
      // that does not pin idx_detections_filter_reason_time.
      const cover = forestAnd(cols, `${alias}.landcover_class`, pending);
      return `(${alias}.filter_reason IS NULL OR ${alias}.filter_reason = '')${province}${cover}${urban}${gate}`;
    }
    const parts = ["1=1"];
    if (cols.has("province")) parts.push(`${alias}.province IS NOT NULL`);
    if (cols.has("type")) parts.push(`(${alias}.type IS NULL OR ${alias}.type = 0)`);
    if (cols.has("landcover_class")) parts.push(landcoverSql(alias));
    if (urban) parts.push(urban.replace(/^ AND /, ""));
    return `${parts.join(" AND ")}${gate}`;
  }

  /** True once migration 0011 has created news_matches. */
  private async newsVerified(): Promise<boolean> {
    if (this.newsGate != null) return this.newsGate;
    return this.newsRead ??= this.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('news_matches','incidents','incident_observations','pcccr_observations')")
      .all<{ name: string }>()
      .then(response => {
        const tables = new Set(response.results.map(row => row.name));
        this.hasPcccr = tables.has("pcccr_observations");
        this.hasIncidents = tables.has("incidents") && tables.has("incident_observations");
        return this.newsGate = tables.has("news_matches");
      })
      .finally(() => { this.newsRead = null; });
  }

  /**
   * Optional stricter view: corroborated satellite detections or matched news.
   */
  private unlinked(id: string): string {
    // Public cases replace their observations in the suspected view, including reviewed negatives.
    if (!this.selectedOnly || !this.hasIncidents) return "";
    return ` AND ${id} NOT IN (SELECT o.detection_id FROM incident_observations o JOIN incidents i ON i.id=o.incident_id WHERE i.is_public=1)`;
  }

  private async verifiedAnd(idColumn: string, scope: { start: string; end: string } | "history"): Promise<string> {
    if (!this.selectedOnly) return "";
    const news = await this.newsVerified();
    void scope;
    const labelColumn = idColumn.replace(/id$/, "label");
    return ` AND (${labelColumn} = 'likely_fire' OR ${news ? newsMatchSql(idColumn) : "0"})${this.unlinked(idColumn)}`;
  }

  private async verifiedSelect(): Promise<string> {
    if (!(await this.newsVerified())) return "0 AS verified";
    return `CASE WHEN ${newsMatchSql("id")} THEN 1 ELSE 0 END AS verified`;
  }

  /**
   * Null share of detections in the window. No start or end means the whole table.
   * A missing landcover column is not pending: there is nothing to fill.
   */
  private async pendingBetween(start: string | null, end: string | null): Promise<boolean> {
    const cols = await this.columns();
    if (!cols.has("landcover_class")) return false;
    const key = `${start ?? ""}\u0000${end ?? ""}`;
    const cached = this.pendingByKey.get(key);
    if (cached !== undefined) return cached;
    const binds: string[] = [];
    const where: string[] = [];
    if (start) {
      binds.push(start);
      where.push(`acq_datetime_utc >= ?${binds.length}`);
    }
    if (end) {
      binds.push(end);
      where.push(`acq_datetime_utc < ?${binds.length}`);
    }
    const filter = where.length ? " WHERE " + where.join(" AND ") : "";
    // Once we see 20 rows per missing label, the share cannot exceed 5%.
    // Materialize the numerator once and bound the denominator in the same snapshot.
    const measure = async (hint: string) => {
      const sql = `WITH gaps AS MATERIALIZED (SELECT COUNT(*) AS missing FROM detections${hint}${filter}${filter?" AND ":" WHERE "}landcover_class IS NULL)
        SELECT missing, CASE WHEN missing > 0 THEN (SELECT COUNT(*) FROM
          (SELECT 1 FROM detections${filter} LIMIT (SELECT missing * ${LANDCOVER_SHARE_DENOMINATOR} FROM gaps)))
          ELSE 0 END AS total FROM gaps`;
      const statement = this.db.prepare(sql);
      return (binds.length ? statement.bind(...binds) : statement).all<{total:number; missing:number}>();
    };
    const response = await measure(" INDEXED BY missing_cover_time").catch(error => {
      // A database predating migration 0023 may lack the partial index.
      if (!/no such index: missing_cover_time/i.test(String(error))) throw error;
      return measure("");
    });
    const row = response.results?.[0];
    const pending = landcoverSharePending(Number(row?.missing ?? 0), Number(row?.total ?? 0));
    this.pendingByKey.set(key, pending);
    return pending;
  }
}

/**
 * Two searches on idx_detections_filter_reason_time.
 * `filter_reason IS NULL OR filter_reason = ''` scans that index on a small
 * table. Numbered placeholders in `where` are shared by both arms.
 */
export function indexedPublicReadSql(select: string, where: string): string {
  // Let SQLite use the covering forest index for supported schemas. Older
  // installations can still plan these queries before the migration lands.
  const hint = where.includes(forestSql("landcover_class")) ? "" : " INDEXED BY idx_detections_filter_reason_time";
  const arm = (reason: string) =>
    `SELECT ${select} FROM detections${hint} WHERE filter_reason ${reason} AND ${where}`;
  return `${arm("IS NULL")} UNION ALL ${arm("= ''")}`;
}

function forestAnd(cols: Set<string>, column = "landcover_class", pending = false): string {
  // Missing land-cover data must never broaden the public map.
  if (!cols.has("landcover_class")) return "";
  void pending;
  return ` AND ${forestSql(column)}`;
}

function storedLabel(value: string | null | undefined): FireLabel {
  return value === "likely_fire" ? "likely_fire" : "heat";
}

function storedFire(
  point: ClassifiedInput & { label?: FireLabel },
  label: FireLabel,
  row: FireDetailRow,
  news: StoredNewsLink[],
): StoredFire {
  return {
    id: point.id,
    lat: point.lat,
    lon: point.lon,
    frp: point.frp,
    confidence: point.confidence,
    satellite: point.satellite,
    instrument: point.instrument ?? row.instrument ?? "",
    acq_datetime_utc: point.acq_datetime_utc,
    province_code: point.province_code ?? null,
    landcover_class: point.landcover_class ?? null,
    type: point.type ?? null,
    label,
    event_id: row.event_id ?? null,
    district: row.district || null,
    commune_vi: row.commune_vi || null,
    commune_en: row.commune_en || null,
    district_vi: row.district_vi || null,
    district_en: row.district_en || null,
    stac_json: row.stac_json ?? null,
    news,
  };
}

function toFirePoint(point: PublicPoint & { verified?: boolean }): FirePoint {
  return { ...point, province_code: point.province_code ?? null, verified: point.verified === true };
}

/** 24h, 7d, and 30d. A longer span is history and is not news-gated. */
export function currentMapWindow(start: string, end: string): boolean {
  const span = Date.parse(end) - Date.parse(start);
  if (!Number.isFinite(span) || span < 0) return true;
  return span <= CURRENT_MAP_DAYS * 86_400_000;
}

function newsMatchSql(idColumn: string): string {
  return `${idColumn} IN (SELECT ed.detection_id FROM news_matches m CROSS JOIN event_detections ed ON ed.event_id = m.event_id WHERE m.match_score >= ${NEWS_MATCH_THRESHOLD} AND (lower(substr(m.url, 1, 8)) = 'https://' OR lower(substr(m.url, 1, 7)) = 'http://'))`;
}

function urbanAnd(cols: Set<string>, column = "near_built_up"): string {
  if (!cols.has("near_built_up")) return "";
  return ` AND (${column} IS NULL OR ${column} = 0)`;
}

function selectList(cols: Set<string>): string {
  const parts = [
    "id",
    "lat",
    "lon",
    "frp",
    "confidence",
    "satellite",
    "instrument",
    "acq_datetime_utc",
    "province AS province_code",
  ];
  if (cols.has("landcover_class")) parts.push("landcover_class");
  if (cols.has("type")) parts.push("type");
  if (cols.has("label")) parts.push("label");
  return parts.join(", ");
}

function toClassified(row: FireSqlRow, cols: Set<string>): ClassifiedInput {
  return {
    id: row.id,
    lat: Number(row.lat),
    lon: Number(row.lon),
    frp: row.frp == null ? null : Number(row.frp),
    confidence: String(row.confidence ?? ""),
    satellite: String(row.satellite ?? ""),
    instrument: row.instrument ?? "",
    acq_datetime_utc: row.acq_datetime_utc,
    province_code: cols.has("province") ? (row.province_code ?? null) : undefined,
    landcover_class: cols.has("landcover_class") ? (row.landcover_class ?? null) : undefined,
    type: cols.has("type") ? (row.type == null ? null : Number(row.type)) : undefined,
  };
}

function roundCell(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/**
 * `start` and `end` are the API bounds: Vietnam `from` at UTC midnight, and
 * the UTC midnight after Vietnam `to`. The Vietnam `from` day begins at
 * 17:00Z the previous date, so the marker has to include that UTC day.
 * The sum still uses the API dates. A short marker is a fallback, not a
 * reason to rewrite `start_day`.
 */
function coverageWindow(start: string, end: string): { fromDay: string; endDay: string; coveredFrom: string } {
  const fromDay = start.slice(0, 10);
  const endDay = end.slice(0, 10);
  return { fromDay, endDay, coveredFrom: addUtcDays(fromDay, -1) };
}

function daySpan(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

function mapCounts(rows: ProvinceCount[]): ProvinceCount[] {
  return rows.map((row) => ({
    province_code: row.province_code,
    count: Number(row.count),
    frp_sum: Number(row.frp_sum),
    frp_max: row.frp_max == null ? null : Number(row.frp_max),
  }));
}

function parseCoverage(
  status: string | undefined,
  detail: string | null,
): { from: string; to: string; partial: boolean; missing: MissingWindow[] } | null {
  if (!detail) return null;
  try {
    const parsed = JSON.parse(detail) as {
      from?: unknown;
      to?: unknown;
      partial?: unknown;
      missing?: unknown;
    };
    if (typeof parsed.from !== "string" || typeof parsed.to !== "string") return null;
    const missing = Array.isArray(parsed.missing)
      ? parsed.missing.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const row = item as { source?: unknown; date?: unknown; day_range?: unknown };
          if (typeof row.source !== "string" || typeof row.date !== "string" || typeof row.day_range !== "number") return [];
          return [{ source: row.source, date: row.date, day_range: row.day_range }];
        })
      : [];
    return { from: parsed.from, to: parsed.to, partial: status === "partial" || parsed.partial === true || missing.length > 0, missing };
  } catch {
    const match = detail.match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})/);
    if (!match) return null;
    return { from: match[1], to: match[2], partial: status === "partial", missing: [] };
  }
}
