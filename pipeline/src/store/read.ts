import type { BBoxQuery } from "../api/validate.ts";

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
  /** First and last detection dates actually stored. Null when D1 has no rows. */
  backfill: { from: string; to: string } | null;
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
  counts(start: string, end: string): Promise<ProvinceCount[]>;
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

export class D1FireRead implements FireRead {
  constructor(private readonly db: D1Database) {}

  async queryFires(args: { start: string; end: string; bbox: BBoxQuery | null; limit: number }): Promise<FirePoint[]> {
    const binds: (string | number)[] = [args.start, args.end];
    let sql = `SELECT lat, lon, frp, confidence, satellite, acq_datetime_utc, province AS province_code
      FROM detections
      WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2`;
    if (args.bbox) {
      sql += " AND lon >= ?3 AND lat >= ?4 AND lon <= ?5 AND lat <= ?6";
      binds.push(args.bbox.minLon, args.bbox.minLat, args.bbox.maxLon, args.bbox.maxLat);
    }
    sql += ` ORDER BY acq_datetime_utc, id LIMIT ?${binds.length + 1}`;
    binds.push(args.limit);
    const response = await this.db.prepare(sql).bind(...binds).all<FireSqlRow>();
    return response.results ?? [];
  }

  async counts(start: string, end: string): Promise<ProvinceCount[]> {
    const response = await this.db
      .prepare(
        `SELECT province AS province_code, COUNT(*) AS count
         FROM detections
         WHERE acq_datetime_utc >= ?1 AND acq_datetime_utc < ?2
         GROUP BY province`,
      )
      .bind(start, end)
      .all<ProvinceCount>();
    return response.results ?? [];
  }

  async lastUpdated(): Promise<string | null> {
    const detections = await this.db
      .prepare("SELECT MAX(ingested_at) AS last_updated FROM detections")
      .all<{ last_updated: string | null }>();
    const fromRows = detections.results?.[0]?.last_updated ?? null;
    const runs = await this.db
      .prepare("SELECT MAX(finished_at) AS last_updated FROM pipeline_runs")
      .all<{ last_updated: string | null }>();
    const fromRuns = runs.results?.[0]?.last_updated ?? null;
    if (fromRows && fromRuns) return fromRows > fromRuns ? fromRows : fromRuns;
    return fromRows ?? fromRuns;
  }

  async provincesSince(start: string): Promise<string[]> {
    const response = await this.db
      .prepare(
        `SELECT DISTINCT province AS province_code
         FROM detections
         WHERE province IS NOT NULL AND acq_datetime_utc >= ?1`,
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
         WHERE id IN (SELECT MAX(id) FROM pipeline_runs GROUP BY source)
         ORDER BY source`,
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
    return {
      latest_detection_utc: latest,
      backfill: start && latest ? { from: start.slice(0, 10), to: latest.slice(0, 10) } : null,
      crons: crons.results ?? [],
    };
  }
}
