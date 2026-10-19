import type { BBoxQuery } from "../api/validate.ts";
import { API_MAX_RANGE_DAYS } from "../config.ts";
import { addUtcDays } from "../export/vietnam-stats.ts";
import { publicWhere } from "./public-sql.ts";

export interface FirePoint {
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  acq_datetime_utc: string;
  province_code: string | null;
}

export interface ProvinceCount {
  province_code: string | null;
  count: number;
  frp_sum: number;
  frp_max: number | null;
}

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
  /** Newest detection time. This is the honest "Cập nhật lúc" value. */
  latest_detection_utc: string | null;
  /**
   * First and last detection dates actually stored, plus whether the area
   * catch-up left windows out. Null when D1 has no rows and no coverage row.
   */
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
  queryFires(args: {
    start: string;
    end: string;
    bbox: BBoxQuery | null;
    limit: number;
  }): Promise<FirePoint[]>;
  queryProvinceFires(args: { province: string; start: string; end: string; limit: number }): Promise<FirePoint[]>;
  countFires(args: { start: string; end: string; bbox: BBoxQuery | null }): Promise<number>;
  heat(args: { start: string; end: string; bbox: BBoxQuery | null; cell: number }): Promise<HeatBin[]>;
  counts(start: string, end: string): Promise<ProvinceCount[]>;
  /** `daily` only when the full-rebuild marker covers `[start, end)`. */
  totalsFrom?(start: string, end: string): Promise<"daily" | "detections">;
  lastUpdated(): Promise<string | null>;
  provincesSince(start: string): Promise<string[]>;
  lastRuns(): Promise<PipelineRunRow[]>;
  freshness(): Promise<DataFreshness>;
}

interface FireSqlRow {
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  acq_datetime_utc: string;
  province_code: string | null;
}

/**
 * Public map and totals. A null province is outside every Vietnam polygon
 * (Laos, Cambodia, Thailand, open sea). Hoàng Sa and Trường Sa have codes
 * and stay. Rows are not deleted. `publicWhere` composes `vietnamScopeWhere`.
 * #13 adds `filter_reason IS NULL` in `publicWhere` only.
 */
const IN_VIETNAM = publicWhere("");

export class D1FireRead implements FireRead {
  constructor(private readonly db: D1Database) {}

  async queryFires(args: { start: string; end: string; bbox: BBoxQuery | null; limit: number }): Promise<FirePoint[]> {
    const binds: (string | number)[] = [args.start, args.end];
    let sql = `SELECT lat, lon, frp, confidence, satellite, acq_datetime_utc, province AS province_code
      FROM detections
      WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND ${IN_VIETNAM}`;
    if (args.bbox) {
      sql += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    sql += ` ORDER BY acq_datetime_utc DESC, id DESC LIMIT ?${binds.length + 1}`;
    binds.push(args.limit);
    const response = await this.db.prepare(sql).bind(...binds).all<FireSqlRow>();
    return response.results ?? [];
  }

  async queryProvinceFires(args: { province: string; start: string; end: string; limit: number }): Promise<FirePoint[]> {
    const response = await this.db
      .prepare(
        `SELECT lat, lon, frp, confidence, satellite, acq_datetime_utc, province AS province_code
         FROM detections
         WHERE province = ?1 AND acq_datetime_utc >= ?2 AND acq_datetime_utc < ?3
         ORDER BY acq_datetime_utc DESC, id DESC
         LIMIT ?4`,
      )
      .bind(args.province, args.start, args.end, args.limit)
      .all<FireSqlRow>();
    return response.results ?? [];
  }

  async countFires(args: { start: string; end: string; bbox: BBoxQuery | null }): Promise<number> {
    const binds: (string | number)[] = [args.start, args.end];
    let sql = `SELECT COUNT(*) AS total FROM detections
      WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND ${IN_VIETNAM}`;
    if (args.bbox) {
      sql += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    const response = await this.db.prepare(sql).bind(...binds).all<{ total: number }>();
    return Number(response.results?.[0]?.total ?? 0);
  }

  async heat(args: { start: string; end: string; bbox: BBoxQuery | null; cell: number }): Promise<HeatBin[]> {
    const binds: (string | number)[] = [args.cell, args.start, args.end];
    let sql = `SELECT
        CAST(ROUND(lon / ?1) AS INTEGER) AS lon_bin,
        CAST(ROUND(lat / ?1) AS INTEGER) AS lat_bin,
        COUNT(*) AS count,
        COALESCE(SUM(frp), 0) AS frp_sum,
        MAX(frp) AS frp_max
      FROM detections
      WHERE acq_datetime_utc >= ?2 AND acq_datetime_utc < ?3 AND ${IN_VIETNAM}`;
    if (args.bbox) {
      sql += " AND lon >= ?4 AND lat >= ?5 AND lon <= ?6 AND lat <= ?7";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    sql += " GROUP BY lon_bin, lat_bin ORDER BY count DESC, lon_bin, lat_bin";
    const response = await this.db.prepare(sql).bind(...binds).all<{
      lon_bin: number;
      lat_bin: number;
      count: number;
      frp_sum: number;
      frp_max: number | null;
    }>();
    return (response.results ?? []).map((row) => ({
      lon: roundCell(Number(row.lon_bin) * args.cell),
      lat: roundCell(Number(row.lat_bin) * args.cell),
      count: Number(row.count),
      frp_sum: Number(row.frp_sum),
      frp_max: row.frp_max == null ? null : Number(row.frp_max),
    }));
  }

  async counts(start: string, end: string): Promise<ProvinceCount[]> {
    const window = coverageWindow(start, end);
    if (daySpan(window.fromDay, window.endDay) > API_MAX_RANGE_DAYS + 1 && (await this.coverageCovers(window))) {
      return this.countsFromDaily(window.fromDay, window.endDay);
    }
    return this.countsFromDetections(start, end);
  }

  async totalsFrom(start: string, end: string): Promise<"daily" | "detections"> {
    const window = coverageWindow(start, end);
    if (daySpan(window.fromDay, window.endDay) <= API_MAX_RANGE_DAYS + 1) return "detections";
    return (await this.coverageCovers(window)) ? "daily" : "detections";
  }

  /** One-year and shorter totals. Grouped by the province on the detection. */
  private async countsFromDetections(start: string, end: string): Promise<ProvinceCount[]> {
    const response = await this.db
      .prepare(
        `SELECT province AS province_code,
                COUNT(*) AS count,
                COALESCE(SUM(frp), 0) AS frp_sum,
                MAX(frp) AS frp_max
         FROM detections
         WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2 AND ${publicWhere("detections")}
         GROUP BY province`,
      )
      .bind(start, end)
      .all<ProvinceCount>();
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
         WHERE status = 'ok' AND job != 'fwi'
         ORDER BY finished_at DESC, id DESC
         LIMIT 1`,
      )
      .all<{ last_updated: string | null }>();
    return runs.results?.[0]?.last_updated ?? null;
  }

  async provincesSince(start: string): Promise<string[]> {
    const response = await this.db
      .prepare(
        `SELECT DISTINCT province AS province_code
         FROM detections
         WHERE ${publicWhere("")} AND acq_datetime_utc >= ?1`,
      )
      .bind(start)
      .all<{ province_code: string }>();
    return (response.results ?? []).map((row) => row.province_code);
  }

  async lastRuns(): Promise<PipelineRunRow[]> {
    const response = await this.db
      .prepare(
        `SELECT job, source, started_at, finished_at, status
         FROM pipeline_runs
         WHERE instr(source, '/') = 0
         ORDER BY id DESC
         LIMIT 10`,
      )
      .all<PipelineRunRow>();
    return response.results ?? [];
  }

  async freshness(): Promise<DataFreshness> {
    const span = await this.db
      .prepare("SELECT MIN(acq_datetime_utc) AS start, MAX(acq_datetime_utc) AS latest FROM detections")
      .all<{ start: string | null; latest: string | null }>();
    const start = span.results?.[0]?.start ?? null;
    const latest = span.results?.[0]?.latest ?? null;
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
    const from = start ? start.slice(0, 10) : gap?.from ?? null;
    const to = latest ? latest.slice(0, 10) : gap?.to ?? null;
    return {
      latest_detection_utc: latest,
      backfill:
        from && to
          ? { from, to, partial: gap?.partial ?? false, missing: gap?.missing ?? [] }
          : null,
      crons: crons.results ?? [],
    };
  }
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
