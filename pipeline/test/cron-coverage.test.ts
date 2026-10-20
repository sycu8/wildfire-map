import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { yearsBefore } from "../src/api/validate.ts";
import {
  addUtcDays,
  coverageMarkerSql,
  cronLeadDays,
  cronRefreshDays,
  scheduledCoverageEnd,
  vietnamDay,
} from "../src/export/vietnam-stats.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { D1FireRead, type ProvinceCount } from "../src/store/read.ts";
import { fixturePath } from "./helpers.ts";

type Bound = {
  sql: string;
  args: unknown[];
  bind: (...next: unknown[]) => Bound;
  all: () => Promise<{ results: Record<string, unknown>[] }>;
  run: () => Promise<{ meta: { changes: number } }>;
};

function rewrite(sql: string, args: readonly unknown[]): { sql: string; args: unknown[] } {
  if (!/\?\d+/.test(sql)) return { sql, args: [...args] };
  const values: unknown[] = [];
  const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
    values.push(args[Number(index) - 1]);
    return "?";
  });
  return { sql: rewritten, args: values };
}

function asD1(db: DatabaseSync, options?: { failCoverage?: boolean; batches?: string[][] }): D1Database {
  const prepared = (sql: string, args: unknown[] = []): Bound => ({
    sql,
    args,
    bind(...next: unknown[]) {
      return prepared(sql, next);
    },
    async all() {
      const query = rewrite(sql, args);
      return { results: db.prepare(query.sql).all(...(query.args as never[])) as Record<string, unknown>[] };
    },
    async run() {
      const query = rewrite(sql, args);
      db.prepare(query.sql).run(...(query.args as never[]));
      return { meta: { changes: 0 } };
    },
  });
  return {
    prepare(sql: string) {
      return prepared(sql);
    },
    async batch(statements: Bound[]) {
      const sqls = statements.map((statement) => statement.sql);
      options?.batches?.push(sqls);
      db.exec("BEGIN");
      try {
        for (const statement of statements) {
          if (options?.failCoverage && statement.sql.includes("UPDATE province_daily_coverage")) {
            throw new Error("batch failed");
          }
          const query = rewrite(statement.sql, statement.args);
          db.prepare(query.sql).run(...(query.args as never[]));
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return [];
    },
  } as unknown as D1Database;
}

function openDb(rollup = { count: 139, sumFrp: 139 }): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0008_province_daily_stats.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  db.exec(`INSERT INTO detections (
    id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, ingested_at, province, landcover_class
  ) VALUES (
    'raw', 'N', 'VIIRS', '2024-06-01T00:00:00Z', 16.83, 112.34, 168300, 1123400, 8, 'n', 'D', 'VIIRS_SNPP_SP', '2024-06-01T00:00:00Z', 'hoang-sa', 10
  )`);
  db.exec(`INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp) VALUES
    ('hoang-sa', '2024-06-01', ${rollup.count}, 8, ${rollup.sumFrp})`);
  db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
  return db;
}

/** Rollup row equals the seeded detection, so a daily total can be checked against detections. */
function openMatchedDb(): DatabaseSync {
  return openDb({ count: 1, sumFrp: 8 });
}

/** Vietnam local time on `day` as a UTC instant. */
function atIct(day: string, hour: number, minute = 0): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date, hour - 7, minute)).toISOString();
}

async function runCron(db: DatabaseSync, updatedAt: string, batches?: string[][], failCoverage = false): Promise<void> {
  const store = new D1FireStore(asD1(db, { batches, failCoverage }));
  await store.replaceEvents({
    events: [],
    daily: [],
    touchedEventIds: [],
    retiredEventIds: [],
    updatedAt,
  });
}

describe("cron coverage", () => {
  it("keeps the daily path at every hour of the next two Vietnam days", async () => {
    const days = ["2026-10-19", "2026-10-20"];
    const samples: { day: string; hour: number; minute: number }[] = [];
    for (const day of days) {
      for (let hour = 0; hour < 24; hour += 1) samples.push({ day, hour, minute: 0 });
      samples.push({ day, hour: 0, minute: 30 });
    }
    expect(samples.some((sample) => sample.hour === 0 && sample.minute === 30)).toBe(true);
    expect(samples.some((sample) => sample.hour === 10 && sample.minute === 0)).toBe(true);
    for (const sample of samples) {
      const db = openDb();
      const updatedAt = atIct(sample.day, sample.hour, sample.minute);
      await runCron(db, updatedAt);
      const now = Date.parse(updatedAt);
      const to = vietnamDay(now);
      const from = yearsBefore(to, 5);
      const read = new D1FireRead(asD1(db));
      const start = `${from}T00:00:00Z`;
      const end = `${addUtcDays(to, 1)}T00:00:00Z`;
      expect(await read.totalsFrom(start, end), updatedAt).toBe("daily");
      expect(await read.counts(start, end)).toEqual([{ province_code: "hoang-sa", count: 139, frp_sum: 139, frp_max: 8 }]);
      expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
        start_day: "2021-01-01",
        end_day: scheduledCoverageEnd(now),
      });
    }
  });

  it("extends across a quiet UTC day and writes no province row for it", async () => {
    const db = openDb();
    const updatedAt = atIct("2026-10-19", 10);
    await runCron(db, updatedAt);
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-20",
    });
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM province_daily_stats WHERE day = '2026-10-19'").get(),
    ).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM province_daily_coverage").get()).toEqual({ n: 1 });
  });

  it("puts the day refresh and the end_day update in one batch", async () => {
    const db = openDb();
    const batches: string[][] = [];
    await runCron(db, atIct("2026-10-19", 10), batches);
    const coverage = batches.filter((sqls) => sqls.some((sql) => sql.includes("UPDATE province_daily_coverage")));
    expect(coverage).toHaveLength(1);
    expect(coverage[0]?.some((sql) => sql.includes("DELETE FROM province_daily_stats"))).toBe(true);
    expect(coverage[0]?.some((sql) => /INSERT\s+(OR\s+REPLACE\s+)?INTO\s+province_daily_coverage/i.test(sql))).toBe(false);
    expect(coverage[0]?.join("\n")).not.toMatch(/start_day\s*=/);
  });

  it("leaves end_day and the day rows alone when the coverage batch fails", async () => {
    const db = openDb();
    db.exec(`INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp) VALUES
      ('hoang-sa', '2026-10-19', 7, 1, 7)`);
    await expect(runCron(db, atIct("2026-10-19", 10), [], true)).rejects.toThrow(/batch failed/);
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-19",
    });
    expect(
      db.prepare("SELECT detection_count AS n FROM province_daily_stats WHERE day = '2026-10-19'").get(),
    ).toEqual({ n: 7 });
  });

  it("drops a non-forest reason from the cron province rollup", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0003_province.sql", "0008_province_daily_stats.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
    db.exec(`INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
      daynight, source, ingested_at, province, filter_reason
    ) VALUES
      ('trees', 'N', 'VIIRS', '2026-10-19T01:00:00Z', 16.4, 107.6, 164000, 1076000, 5, 'n', 'D', 'VIIRS_SNPP_SP', '2026-10-19T00:00:00Z', '48', NULL),
      ('field', 'N', 'VIIRS', '2026-10-19T02:00:00Z', 16.5, 107.7, 165000, 1077000, 9, 'n', 'D', 'VIIRS_SNPP_SP', '2026-10-19T00:00:00Z', '48', 'cropland')`);
    await runCron(db, atIct("2026-10-19", 10));
    expect(
      db.prepare("SELECT detection_count AS n, sum_frp AS frp FROM province_daily_stats WHERE day = '2026-10-19'").get(),
    ).toEqual({ n: 1, frp: 5 });
  });

  it("drops a null landcover class from the cron province rollup", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0008_province_daily_stats.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
    db.exec(`INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
      daynight, source, ingested_at, province, landcover_class, filter_reason
    ) VALUES
      ('trees', 'N', 'VIIRS', '2026-10-19T01:00:00Z', 16.4, 107.6, 164000, 1076000, 5, 'n', 'D', 'VIIRS_SNPP_SP', '2026-10-19T00:00:00Z', '48', 10, NULL),
      ('bare', 'N', 'VIIRS', '2026-10-19T02:00:00Z', 16.5, 107.7, 165000, 1077000, 8, 'n', 'D', 'VIIRS_SNPP_SP', '2026-10-19T00:00:00Z', '48', NULL, NULL),
      ('field', 'N', 'VIIRS', '2026-10-19T03:00:00Z', 21.3, 103.9, 213000, 1039000, 9, 'n', 'D', 'VIIRS_SNPP_SP', '2026-10-19T00:00:00Z', '14', 40, NULL)`);
    await runCron(db, atIct("2026-10-19", 10));
    expect(
      db.prepare("SELECT province, detection_count AS n, sum_frp AS frp FROM province_daily_stats WHERE day = '2026-10-19'").all(),
    ).toEqual([{ province: "48", n: 1, frp: 5 }]);
  });

  it("does not insert a marker when the rebuild has not written one", async () => {
    const db = openDb();
    db.exec("DELETE FROM province_daily_coverage");
    await runCron(db, atIct("2026-10-19", 10));
    expect(db.prepare("SELECT COUNT(*) AS n FROM province_daily_coverage").get()).toEqual({ n: 0 });
  });

  it("keeps the daily rollup between slots after the 15:00Z run, including a missed 18:00Z run", async () => {
    const cronAt = "2026-10-18T15:00:00Z";
    const now = Date.parse(cronAt);
    // Past range stays the current Vietnam day. The lead is the next one.
    expect(cronRefreshDays("2026-10-19", now)).toEqual(["2026-10-18"]);
    expect(cronLeadDays("2026-10-19", now)).toEqual(["2026-10-19"]);
    expect(scheduledCoverageEnd(now)).toBe("2026-10-20");
    const db = openMatchedDb();
    const batches: string[][] = [];
    await runCron(db, cronAt, batches);
    const coverage = batches.filter((sqls) => sqls.some((sql) => sql.includes("UPDATE province_daily_coverage")));
    expect(coverage).toHaveLength(1);
    expect(coverage[0]?.some((sql) => sql.includes("DELETE FROM province_daily_stats"))).toBe(true);
    expect(db.prepare("SELECT COUNT(*) AS n FROM province_daily_stats WHERE day = '2026-10-19'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-20",
    });
    // 18:00Z is not run. 20:00Z is still inside the lead from 15:00Z.
    const reads = ["2026-10-18T15:30:00Z", "2026-10-18T17:00:00Z", "2026-10-18T17:30:00Z", "2026-10-18T20:00:00Z"];
    for (const instant of reads) await expectDailyMatchesDetections(db, instant);
  });

  it("keeps the daily rollup for every 30-minute read when the cron runs only on its 3-hour slots", async () => {
    const db = openMatchedDb();
    await runCron(db, "2026-10-17T21:00:00Z");
    const start = Date.parse("2026-10-18T00:00:00Z");
    const fallbacks: string[] = [];
    for (let step = 0; step < 48; step += 1) {
      const now = start + step * 30 * 60 * 1000;
      const instant = new Date(now).toISOString();
      const hour = new Date(now).getUTCHours();
      const minute = new Date(now).getUTCMinutes();
      if (minute === 0 && hour % 3 === 0) await runCron(db, instant);
      const read = await dailyRead(db, instant);
      if (read.totalsFrom !== "daily" || !sameTotals(read.counts, read.detections)) fallbacks.push(instant);
    }
    expect(fallbacks).toEqual([]);
  });
});

function fiveYearBounds(nowMs: number): { start: string; end: string } {
  const to = vietnamDay(nowMs);
  const from = yearsBefore(to, 5);
  return { start: `${from}T00:00:00Z`, end: `${addUtcDays(to, 1)}T00:00:00Z` };
}

async function dailyRead(db: DatabaseSync, instant: string): Promise<{
  totalsFrom: "daily" | "detections";
  counts: ProvinceCount[];
  detections: ProvinceCount[];
}> {
  const bounds = fiveYearBounds(Date.parse(instant));
  const read = new D1FireRead(asD1(db));
  const detections = db
    .prepare(
      `SELECT province AS province_code, COUNT(*) AS count, COALESCE(SUM(frp), 0) AS frp_sum, MAX(frp) AS frp_max
       FROM detections
       WHERE acq_datetime_utc >= ? AND acq_datetime_utc < ? AND province IS NOT NULL
       GROUP BY province`,
    )
    .all(bounds.start, bounds.end) as unknown as ProvinceCount[];
  return {
    totalsFrom: await read.totalsFrom(bounds.start, bounds.end),
    counts: await read.counts(bounds.start, bounds.end),
    detections,
  };
}

function sameTotals(counts: ProvinceCount[], detections: ProvinceCount[]): boolean {
  return JSON.stringify(counts) === JSON.stringify(detections);
}

async function expectDailyMatchesDetections(db: DatabaseSync, instant: string): Promise<void> {
  const read = await dailyRead(db, instant);
  expect(read.totalsFrom, instant).toBe("daily");
  expect(read.counts, instant).toEqual(read.detections);
}
