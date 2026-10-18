import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { yearsBefore } from "../src/api/validate.ts";
import { addUtcDays, coverageMarkerSql, utcCoverageEnd, vietnamDay } from "../src/export/vietnam-stats.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { D1FireRead } from "../src/store/read.ts";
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

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0008_province_daily_stats.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  db.exec(`INSERT INTO detections (
    id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, daynight, source, ingested_at, province
  ) VALUES (
    'raw', 'N', 'VIIRS', '2024-06-01T00:00:00Z', 16.83, 112.34, 168300, 1123400, 8, 'n', 'D', 'VIIRS_SNPP_SP', '2024-06-01T00:00:00Z', 'hoang-sa'
  )`);
  db.exec(`INSERT INTO province_daily_stats (province, day, detection_count, max_frp, sum_frp) VALUES
    ('hoang-sa', '2024-06-01', 139, 8, 139)`);
  db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
  return db;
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
        end_day: utcCoverageEnd(now),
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

  it("does not insert a marker when the rebuild has not written one", async () => {
    const db = openDb();
    db.exec("DELETE FROM province_daily_coverage");
    await runCron(db, atIct("2026-10-19", 10));
    expect(db.prepare("SELECT COUNT(*) AS n FROM province_daily_coverage").get()).toEqual({ n: 0 });
  });
});
