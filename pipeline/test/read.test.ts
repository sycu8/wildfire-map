import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { coverageMarkerSql, extendCoverageEndSql } from "../src/export/vietnam-stats.ts";
import { D1FireRead } from "../src/store/read.ts";
import { fixturePath } from "./helpers.ts";

function asD1(db: DatabaseSync): D1Database {
  return {
    prepare(sql: string) {
      const query = async (args: unknown[]) => {
        const values: unknown[] = [];
        const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
          values.push(args[Number(index) - 1]);
          return "?";
        });
        return { results: db.prepare(rewritten).all(...(values as never[])) as Record<string, unknown>[] };
      };
      return {
        bind(...args: unknown[]) {
          return { all: () => query(args) };
        },
        all: () => query([]),
      };
    },
  } as unknown as D1Database;
}

describe("D1 reads", () => {
  it("returns newest detections first, with total, FRP, and heat bins", async () => {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0004_pipeline_runs.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0005_heat_index.sql"), "utf8"));
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, province, ingested_at
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, 0, 0, ?, 'n', 'D', 'VIIRS_SNPP_SP', '48', '2021-01-01T00:00:00.000Z')`,
    );
    insert.run("old", "2024-02-01T00:00:00Z", 16.1, 108.1, 1);
    insert.run("new", "2024-02-10T00:00:00Z", 16.2, 108.2, 4);
    insert.run("mid", "2024-02-05T00:00:00Z", 16.15, 108.2, null);
    db.exec(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, province, ingested_at
      ) VALUES ('china', 'N', 'VIIRS', '2024-02-08T00:00:00Z', 19.83, 110.35, 0, 0, 9, 'n', 'D', 'VIIRS_SNPP_SP', NULL, '2021-01-01T00:00:00.000Z')`,
    );
    db.exec(
      `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail) VALUES
        ('backfill', 'sql/detections_0001.sql', '2026-01-01T00:00:00Z', '2026-01-01T00:01:00Z', 'ok', 'abc'),
        ('backfill', 'coverage', '2026-01-01T00:00:00Z', '2026-01-01T00:02:00Z', 'partial', '{"from":"2024-02-01","to":"2024-02-10","partial":true,"missing":[{"source":"VIIRS_NOAA21_NRT","date":"2026-01-01","day_range":5}]}'),
        ('firms', 'FIRMS', '2026-01-02T00:00:00Z', '2026-01-02T00:05:00Z', 'ok', null)`,
    );
    const read = new D1FireRead(asD1(db));
    const rows = await read.queryFires({ start: "2024-02-01T00:00:00Z", end: "2024-02-11T00:00:00Z", bbox: null, limit: 2 });
    expect(rows.map((row) => row.acq_datetime_utc)).toEqual(["2024-02-10T00:00:00Z", "2024-02-05T00:00:00Z"]);
    expect(await read.countFires({ start: "2024-02-01T00:00:00Z", end: "2024-02-11T00:00:00Z", bbox: null })).toBe(3);
    const counts = await read.counts("2024-02-01T00:00:00Z", "2024-02-11T00:00:00Z");
    expect(counts).toEqual([{ province_code: "48", count: 3, frp_sum: 5, frp_max: 4 }]);
    const bins = await read.heat({ start: "2024-02-01T00:00:00Z", end: "2024-02-11T00:00:00Z", bbox: null, cell: 0.5 });
    expect(bins).toEqual([{ lon: 108, lat: 16, count: 3, frp_sum: 5, frp_max: 4 }]);
    const runs = await read.lastRuns();
    expect(runs.map((run) => run.source)).toEqual(["FIRMS", "coverage"]);
    const freshness = await read.freshness();
    expect(freshness.latest_detection_utc).toBe("2024-02-10T00:00:00Z");
    expect(freshness.backfill).toMatchObject({
      from: "2024-02-01",
      to: "2024-02-10",
      partial: true,
      missing: [{ source: "VIIRS_NOAA21_NRT", date: "2026-01-01", day_range: 5 }],
    });
    expect(await read.lastUpdated()).toBe("2026-01-02T00:05:00Z");
    db.exec(
      `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail) VALUES
        ('backfill', 'sql/detections_0002.sql', '2026-10-18T00:00:00Z', '2026-10-18T03:00:00Z', 'failed', 'busy'),
        ('backfill', 'coverage', '2026-10-18T00:00:00Z', '2026-10-18T04:00:00Z', 'partial', '{}')`,
    );
    expect(await read.lastUpdated()).toBe("2026-01-02T00:05:00Z");
    db.exec(
      `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail) VALUES
        ('fwi', 'fwi', '2026-10-19T00:00:00Z', '2026-10-19T00:10:00Z', 'ok', null)`,
    );
    expect(await read.lastUpdated()).toBe("2026-01-02T00:05:00Z");
    db.exec("DELETE FROM pipeline_runs WHERE status = 'ok' AND job != 'fwi'");
    expect(await read.lastUpdated()).toBeNull();
    // Public filtering must not change the raw observation span.
    db.exec("UPDATE detections SET acq_datetime_utc='2021-01-01T01:00:00Z' WHERE id='china'");
    expect((await read.freshness()).backfill?.from).toBe("2021-01-01");
    expect((await read.freshness()).latest_detection_utc).toBe("2024-02-10T00:00:00Z");
    db.exec(`INSERT INTO pipeline_runs (job,source,started_at,finished_at,status) VALUES
      ('firms_source','VIIRS_SNPP_NRT','2026-12-11T00:00:00Z','2026-12-11T00:01:00Z','ok'),
      ('firms_source','MODIS_NRT','2026-12-11T00:00:00Z','2026-12-11T00:02:00Z','failed')`);
    expect((await read.sourceRuns()).map(row => row.source).sort()).toEqual(["MODIS_NRT", "VIIRS_SNPP_NRT"]);
    expect((await read.lastRuns()).some(row => row.job === "firms_source")).toBe(false);
  });

  it("attributes a long window to the detection province, using the day index", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql", "0006_daily_stats_day.sql", "0008_province_daily_stats.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.exec(`INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, ingested_at, province
    ) VALUES (
      'raw', 'N', 'VIIRS', '2021-06-01T00:00:00Z', 16.83, 112.34, 168300, 1123400, 8, 'n', 'D', 'VIIRS_SNPP_SP', '2021-06-01T00:00:00Z', 'hoang-sa'
    )`);
    db.exec("UPDATE detections SET landcover_class = 10 WHERE id = 'raw'");
    db.exec(`INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (
      'e1', '2021-06-01T00:00:00Z', '2021-06-01T00:00:00Z', 16.83, 112.34, 112, 16, 113, 17, 5, 6, 12, 1, '48', 1.5, 36, '2024-01-01T00:00:00Z'
    )`);
    db.exec(`INSERT INTO event_daily_stats (event_id, day, detection_count, max_frp, sum_frp, est_area_ha) VALUES
      ('e1', '2021-06-01', 5, 6, 12, 1)`);
    db.exec(`INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp) VALUES
      ('hoang-sa', '2021-06-01', 139, 8, 139)`);
    const plan = db.prepare(
      `EXPLAIN QUERY PLAN
       SELECT province
       FROM province_daily_stats INDEXED BY idx_province_daily_stats_day
       WHERE day >= ? AND day < ?
       GROUP BY province`,
    ).all("2021-01-01", "2027-01-01") as { detail: string }[];
    expect(plan.map((row) => row.detail).join("\n")).toContain("idx_province_daily_stats_day");
    const read = new D1FireRead(asD1(db));
    const fromDetections = [{ province_code: "hoang-sa", count: 1, frp_sum: 8, frp_max: 8 }];
    const fromRollup = [{ province_code: "hoang-sa", count: 139, frp_sum: 139, frp_max: 8 }];
    const shortStart = "2021-06-01T00:00:00Z";
    const shortEnd = "2021-06-02T00:00:00Z";
    const longStart = "2021-01-01T00:00:00Z";
    const longEnd = "2027-01-01T00:00:00Z";
    expect(await read.counts(shortStart, shortEnd)).toEqual(fromDetections);
    expect(await read.totalsFrom(longStart, longEnd)).toBe("detections");
    expect(await read.counts(longStart, longEnd)).toEqual(fromDetections);
    db.exec(`INSERT INTO province_daily_coverage (id, start_day, end_day) VALUES (1, '2021-01-01', '2022-01-01')`);
    expect(await read.counts(longStart, longEnd)).toEqual(fromDetections);
    db.exec(`INSERT OR REPLACE INTO province_daily_coverage (id, start_day, end_day) VALUES (1, '2020-12-31', '2027-01-01')`);
    expect(await read.totalsFrom(longStart, longEnd)).toBe("daily");
    expect(await read.counts(longStart, longEnd)).toEqual(fromRollup);
    expect(await read.counts(shortStart, shortEnd)).toEqual(fromDetections);
    db.exec("DELETE FROM province_daily_coverage");
    expect(await read.counts(longStart, longEnd)).toEqual(fromDetections);
    db.exec("DELETE FROM province_daily_stats");
    db.exec(`INSERT INTO province_daily_coverage (id, start_day, end_day) VALUES (1, '2020-12-31', '2027-01-01')`);
    expect(await read.counts(longStart, longEnd)).toEqual([]);
  });

  it("keeps the daily path two cron days after a rebuild and falls back on a gap", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0003_province.sql", "0008_province_daily_stats.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.exec(`INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, ingested_at, province
    ) VALUES (
      'raw', 'N', 'VIIRS', '2021-06-01T00:00:00Z', 16.83, 112.34, 168300, 1123400, 8, 'n', 'D', 'VIIRS_SNPP_SP', '2021-06-01T00:00:00Z', 'hoang-sa'
    )`);
    db.exec(`INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp) VALUES
      ('hoang-sa', '2021-06-01', 139, 8, 139)`);
    db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
    const read = new D1FireRead(asD1(db));
    const fromDetections = [{ province_code: "hoang-sa", count: 1, frp_sum: 8, frp_max: 8 }];
    const fromRollup = [{ province_code: "hoang-sa", count: 139, frp_sum: 139, frp_max: 8 }];
    const longStart = "2021-01-02T00:00:00Z";
    const twoDaysLater = "2026-10-21T00:00:00Z";
    expect(await read.totalsFrom(longStart, twoDaysLater)).toBe("detections");
    expect(await read.counts(longStart, twoDaysLater)).toEqual(fromDetections);
    db.exec(extendCoverageEndSql(["2026-10-19", "2026-10-20"]));
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-21",
    });
    expect(await read.totalsFrom(longStart, twoDaysLater)).toBe("daily");
    expect(await read.counts(longStart, twoDaysLater)).toEqual(fromRollup);
    db.exec("UPDATE province_daily_coverage SET end_day = '2026-10-19' WHERE id = 1");
    db.exec(extendCoverageEndSql(["2026-10-20"]));
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-19",
    });
    expect(await read.totalsFrom(longStart, twoDaysLater)).toBe("detections");
    expect(await read.counts(longStart, twoDaysLater)).toEqual(fromDetections);
  });

  it("does not rewrite start_day when the Vietnam window begins the UTC day before", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0003_province.sql", "0008_province_daily_stats.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.exec(`INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, ingested_at, province
    ) VALUES (
      'raw', 'N', 'VIIRS', '2021-06-01T00:00:00Z', 16.83, 112.34, 168300, 1123400, 8, 'n', 'D', 'VIIRS_SNPP_SP', '2021-06-01T00:00:00Z', 'hoang-sa'
    )`);
    db.exec(`INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp) VALUES
      ('hoang-sa', '2021-06-01', 139, 8, 139)`);
    db.exec(coverageMarkerSql("2021-01-01", "2027-01-01"));
    const read = new D1FireRead(asD1(db));
    expect(await read.totalsFrom("2021-01-01T00:00:00Z", "2027-01-01T00:00:00Z")).toBe("detections");
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2027-01-01",
    });
  });

  it("leaves a detection with no Vietnam province out of points and totals", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0003_province.sql", "0005_heat_index.sql", "0006_daily_stats_day.sql", "0008_province_daily_stats.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, ingested_at, province
      ) VALUES (?, 'N', 'VIIRS', '2026-10-16T00:00:00Z', ?, ?, ?, ?, ?, 'n', 'D', 'VIIRS_SNPP_NRT', '2026-10-16T00:00:00Z', ?)`,
    );
    insert.run("island", 16.83, 112.34, 168300, 1123400, 8, "hoang-sa");
    insert.run("laos", 17.97, 102.63, 179700, 1026300, 40, null);
    db.exec(`INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES
      ('island', '2021-01-01T00:00:00Z', '2026-10-16T00:00:00Z', 16.83, 112.34, 112, 16, 113, 17, 1, 8, 8, 1, 'hoang-sa', 1.5, 36, '2026-10-16T00:00:00Z'),
      ('laos', '2021-01-01T00:00:00Z', '2026-10-16T00:00:00Z', 17.97, 102.63, 102, 17, 103, 18, 1, 40, 40, 1, NULL, 1.5, 36, '2026-10-16T00:00:00Z')`);
    db.exec(`INSERT INTO event_daily_stats (event_id, day, detection_count, max_frp, sum_frp, est_area_ha) VALUES
      ('island', '2026-10-16', 1, 8, 8, 1),
      ('laos', '2026-10-16', 1, 40, 40, 1)`);
    const read = new D1FireRead(asD1(db));
    const start = "2026-10-16T00:00:00Z";
    const end = "2026-10-17T00:00:00Z";
    expect((await read.queryFires({ start, end, bbox: null, limit: 10 })).map((row) => row.province_code)).toEqual(["hoang-sa"]);
    expect(await read.countFires({ start, end, bbox: null })).toBe(1);
    expect(await read.heat({ start, end, bbox: null, cell: 1 })).toEqual([
      { lon: 112, lat: 17, count: 1, frp_sum: 8, frp_max: 8 },
    ]);
    expect(await read.counts(start, end)).toEqual([{ province_code: "hoang-sa", count: 1, frp_sum: 8, frp_max: 8 }]);
    expect(await read.counts("2021-01-01T00:00:00Z", "2027-01-01T00:00:00Z")).toEqual([
      { province_code: "hoang-sa", count: 1, frp_sum: 8, frp_max: 8 },
    ]);
  });
});
