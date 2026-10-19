import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { clearProvinceCoverageSql, coverageMarkerSql, displacedDailyStatsSql, eventDetectionCountSql, extendCoverageEndSql, rebuildBatches, rebuildDailyStatsSql, rebuildFinalSql, vietnamDay } from "../src/export/vietnam-stats.ts";
import { publicWhere, vietnamScopeWhere } from "../src/store/public-sql.ts";
import { eventSwapPlan } from "../src/export/event-swap.ts";
import { fixturePath } from "./helpers.ts";

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
  db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
  return db;
}

function event(db: DatabaseSync, id: string, province: string | null, updatedAt: string): void {
  db.prepare(
    `INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (?, '2026-10-16T00:00:00Z', '2026-10-18T00:00:00Z', 16, 108, 102, 8, 114, 21, 1, 1, 1, 1, ?, 1.5, 36, ?)`,
  ).run(id, province, updatedAt);
}

function detection(
  db: DatabaseSync,
  id: string,
  when: string,
  frp: number,
  province: string | null,
  lat = 16,
  lon = 108,
): void {
  db.prepare(
    `INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4,
      frp, confidence, daynight, source, ingested_at, province
    ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, 0, 0, ?, 'n', 'D', 'VIIRS_SNPP_NRT', '2026-10-16T00:00:00Z', ?)`,
  ).run(id, when, lat, lon, frp, province);
}

function stats(db: DatabaseSync): { event_id: string; day: string; detection_count: number; sum_frp: number }[] {
  return db
    .prepare("SELECT event_id, day, detection_count, sum_frp FROM event_daily_stats ORDER BY day, event_id")
    .all() as { event_id: string; day: string; detection_count: number; sum_frp: number }[];
}

describe("Vietnam daily-stats rebuild", () => {
  it("counts each Vietnam detection once, drops a null province, and is idempotent", () => {
    const db = openDb();
    event(db, "backfill", "48", "2021-01-01T00:00:00.000Z");
    event(db, "cron", "48", "2026-10-18T03:00:00.000Z");
    event(db, "island", "hoang-sa", "2026-10-18T03:00:00.000Z");
    event(db, "foreign", null, "2026-10-18T03:00:00.000Z");
    event(db, "old", "01", "2024-01-01T00:00:00.000Z");
    detection(db, "moved", "2026-10-16T12:00:00Z", 4, "48");
    detection(db, "both", "2026-10-17T12:00:00Z", 7, "48");
    detection(db, "island-row", "2026-10-18T12:00:00Z", 3, "hoang-sa", 16.83, 112.34);
    detection(db, "outside", "2026-10-16T08:00:00Z", 40, null, 17.97, 102.63);
    const member = db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES (?, ?)");
    member.run("backfill", "moved");
    member.run("backfill", "both");
    member.run("cron", "both");
    member.run("island", "island-row");
    member.run("foreign", "outside");
    db.exec(`INSERT INTO event_daily_stats (event_id, day, detection_count, max_frp, sum_frp, est_area_ha) VALUES
      ('cron', '2026-10-16', 1, 4, 4, 1),
      ('backfill', '2026-10-16', 1, 4, 4, 1),
      ('cron', '2026-10-17', 1, 7, 7, 1),
      ('backfill', '2026-10-17', 1, 7, 7, 1),
      ('island', '2026-10-18', 1, 3, 3, 1),
      ('foreign', '2026-10-16', 9, 40, 40, 1),
      ('old', '2021-06-01', 2, 1, 2, 1)`);

    const sql = rebuildDailyStatsSql("2026-10-01", "2026-11-01");
    expect(sql).not.toContain("DELETE FROM detections");
    expect(sql).not.toContain("DELETE FROM fire_events");
    db.exec(sql);
    const once = stats(db);
    expect(once).toEqual([
      { event_id: "old", day: "2021-06-01", detection_count: 2, sum_frp: 2 },
      { event_id: "backfill", day: "2026-10-16", detection_count: 1, sum_frp: 4 },
      { event_id: "cron", day: "2026-10-17", detection_count: 1, sum_frp: 7 },
      { event_id: "island", day: "2026-10-18", detection_count: 1, sum_frp: 3 },
    ]);
    const counted = db.prepare("SELECT SUM(detection_count) AS n FROM event_daily_stats WHERE day >= '2026-10-16' AND day <= '2026-10-18'").get() as {
      n: number;
    };
    expect(counted.n).toBe(3);
    const provinces = db
      .prepare("SELECT province, day, detection_count, sum_frp FROM province_daily_stats ORDER BY day, province")
      .all();
    expect(provinces).toEqual([
      { province: "48", day: "2026-10-16", detection_count: 1, sum_frp: 4 },
      { province: "48", day: "2026-10-17", detection_count: 1, sum_frp: 7 },
      { province: "hoang-sa", day: "2026-10-18", detection_count: 1, sum_frp: 3 },
    ]);
    db.exec(sql);
    expect(stats(db)).toEqual(once);
    expect(db.prepare("SELECT province, day, detection_count, sum_frp FROM province_daily_stats ORDER BY day, province").all()).toEqual(
      provinces,
    );
    expect(sql).not.toContain("province_daily_coverage");
    expect(rebuildBatches("2021-01-01", "2021-02-15", 31).map((batch) => [batch.from, batch.to])).toEqual([
      ["2021-01-01", "2021-02-01"],
      ["2021-02-01", "2021-02-15"],
    ]);
  });

  it("rewrites a cron event that still holds some of the detections the backfill took", () => {
    const db = openDb();
    event(db, "cron", "48", "2026-10-18T03:00:00.000Z");
    event(db, "backfill", "48", "2021-01-01T00:00:00.000Z");
    detection(db, "kept", "2026-10-16T01:00:00Z", 2, "48");
    detection(db, "moved", "2026-10-16T02:00:00Z", 5, "48", 16.01, 108.01);
    db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES
      ('cron', 'kept'),
      ('backfill', 'moved')`);
    db.exec(`INSERT INTO event_daily_stats (event_id, day, detection_count, max_frp, sum_frp, est_area_ha) VALUES
      ('cron', '2026-10-16', 2, 5, 7, 1),
      ('backfill', '2026-10-16', 1, 5, 5, 1)`);
    db.exec(`CREATE TABLE event_detections_displaced (event_id TEXT PRIMARY KEY);
      INSERT INTO event_detections_displaced (event_id) VALUES ('cron');`);
    db.exec(displacedDailyStatsSql());
    expect(stats(db)).toEqual([
      { event_id: "backfill", day: "2026-10-16", detection_count: 1, sum_frp: 5 },
      { event_id: "cron", day: "2026-10-16", detection_count: 1, sum_frp: 2 },
    ]);
    db.exec(displacedDailyStatsSql());
    expect(stats(db)).toEqual([
      { event_id: "backfill", day: "2026-10-16", detection_count: 1, sum_frp: 5 },
      { event_id: "cron", day: "2026-10-16", detection_count: 1, sum_frp: 2 },
    ]);
  });

  it("corrects a stale detection_count to the winning Vietnam members", () => {
    const db = openDb();
    event(db, "cron", "48", "2026-10-18T03:00:00.000Z");
    event(db, "backfill", "48", "2021-01-01T00:00:00.000Z");
    event(db, "empty", "01", "2026-10-18T03:00:00.000Z");
    detection(db, "kept", "2026-10-16T01:00:00Z", 2, "48");
    db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES
      ('cron', 'kept'),
      ('backfill', 'kept')`);
    db.exec("UPDATE fire_events SET detection_count = 4");
    const sql = eventDetectionCountSql();
    expect(sql).not.toContain("DELETE FROM detections");
    expect(sql).not.toContain("DELETE FROM fire_events");
    const counts = (): { id: string; detection_count: number }[] =>
      db.prepare("SELECT id, detection_count FROM fire_events ORDER BY id").all() as { id: string; detection_count: number }[];
    db.exec(sql);
    const once = [
      { id: "backfill", detection_count: 0 },
      { id: "cron", detection_count: 1 },
      { id: "empty", detection_count: 0 },
    ];
    expect(counts()).toEqual(once);
    db.exec(sql);
    expect(counts()).toEqual(once);
    expect(db.prepare("SELECT COUNT(*) AS n FROM detections").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM fire_events").get()).toEqual({ n: 3 });
  });

  it("marks a full rebuild and lets a backfill clear that marker", () => {
    expect(vietnamDay(Date.parse("2026-10-18T17:30:00Z"))).toBe("2026-10-19");
    const batch = rebuildDailyStatsSql("2021-01-01", "2021-02-01");
    expect(batch).not.toContain("province_daily_coverage");
    expect(eventDetectionCountSql()).not.toContain("province_daily_coverage");
    const finalSql = rebuildFinalSql("2021-01-01", "2026-10-19");
    expect(finalSql).toContain("INSERT OR REPLACE INTO province_daily_coverage");
    expect(finalSql).toContain("'2021-01-01', '2026-10-19'");
    const db = openDb();
    db.exec(finalSql);
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-19",
    });
    const swap = eventSwapPlan({
      tableSql: "",
      counts: { events: 0, members: 0, daily: 0 },
      stamp: "2026-10-18T00:00:00Z",
      resetEvents: false,
    }).find((step) => step.kind === "drop-old")?.contents;
    expect(swap).toContain("DELETE FROM province_daily_coverage");
    expect(swap).not.toContain("INSERT OR REPLACE INTO province_daily_coverage");
    db.exec(clearProvinceCoverageSql());
    expect(db.prepare("SELECT COUNT(*) AS n FROM province_daily_coverage").get()).toEqual({ n: 0 });
    expect(coverageMarkerSql("2021-01-01", "2026-10-19")).toContain("INSERT OR REPLACE INTO province_daily_coverage");
    expect(publicWhere("d")).toBe(vietnamScopeWhere("d"));
    expect(publicWhere("detections")).toBe("detections.province IS NOT NULL");
  });

  it("moves coverage end_day across contiguous cron days and leaves a gap", () => {
    const db = openDb();
    db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
    const twoDays = extendCoverageEndSql(["2026-10-19", "2026-10-20"]);
    expect(twoDays).not.toMatch(/start_day\s*=/);
    expect(twoDays).toContain("UPDATE province_daily_coverage");
    expect(twoDays).not.toContain("INSERT");
    db.exec("BEGIN");
    db.exec(twoDays);
    db.exec("COMMIT");
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-21",
    });
    db.exec("DELETE FROM province_daily_coverage");
    db.exec(coverageMarkerSql("2021-01-01", "2026-10-19"));
    db.exec(extendCoverageEndSql(["2020-12-31", "2026-10-20"]));
    expect(db.prepare("SELECT start_day, end_day FROM province_daily_coverage").get()).toEqual({
      start_day: "2021-01-01",
      end_day: "2026-10-19",
    });
    db.exec("DELETE FROM province_daily_coverage");
    db.exec(extendCoverageEndSql(["2026-10-19", "2026-10-20"]));
    expect(db.prepare("SELECT COUNT(*) AS n FROM province_daily_coverage").get()).toEqual({ n: 0 });
  });

  it("counts events with the Vietnam scope and leaves the public filter for the map rollup", () => {
    const source = readFileSync(fixturePath("src/export/vietnam-stats.ts"), "utf8");
    const eventFn = source.slice(
      source.indexOf("export function eventDetectionCountSql"),
      source.indexOf("const PROVINCE_DAILY_TABLE"),
    );
    const insertFn = source.slice(source.indexOf("function insertVietnamDailyStats"));
    const provinceInsert = source.slice(source.indexOf("INSERT INTO province_daily_stats"), source.indexOf("const COVERAGE_TABLE"));
    expect(eventFn).toContain("vietnamScopeWhere(");
    expect(eventFn).not.toContain("publicWhere(");
    expect(insertFn).toContain("vietnamScopeWhere(");
    expect(insertFn).not.toContain("publicWhere(");
    expect(provinceInsert).toContain("publicWhere(");
    expect(eventDetectionCountSql()).toContain(vietnamScopeWhere("d"));
    expect(displacedDailyStatsSql()).toContain(vietnamScopeWhere("d"));
  });
});
