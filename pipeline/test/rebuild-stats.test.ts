import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildEvent, dailyStats } from "../src/cluster/stats.ts";
import { eventSwapPlan } from "../src/export/event-swap.ts";
import { eventSwapSql } from "../src/export/sql.ts";
import { clearProvinceCoverageSql, coverageMarkerSql, displacedDailyStatsSql, eventDetectionCountSql, extendCoverageEndSql, rebuildBatches, rebuildDailyStatsSql, rebuildFinalSql, swapDailyStatsSql, vietnamDay } from "../src/export/vietnam-stats.ts";
import { publicWhere, vietnamScopeWhere } from "../src/store/public-sql.ts";
import { detection, fixturePath } from "./helpers.ts";

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
  db.exec(readFileSync(fixturePath("migrations/0002_landcover.sql"), "utf8"));
  db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
  db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
  db.exec(readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8"));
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

function insertDetection(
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
      frp, confidence, daynight, source, ingested_at, province, landcover_class
    ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, 0, 0, ?, 'n', 'D', 'VIIRS_SNPP_NRT', '2026-10-16T00:00:00Z', ?, 10)`,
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
    insertDetection(db, "moved", "2026-10-16T12:00:00Z", 4, "48");
    db.prepare("UPDATE detections SET filter_reason = 'cropland' WHERE id = 'moved'").run();
    insertDetection(db, "both", "2026-10-17T12:00:00Z", 7, "48");
    insertDetection(db, "island-row", "2026-10-18T12:00:00Z", 3, "hoang-sa", 16.83, 112.34);
    insertDetection(db, "outside", "2026-10-16T08:00:00Z", 40, null, 17.97, 102.63);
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
    const hidden = db
      .prepare(
        "SELECT public_detection_count AS n FROM event_daily_stats WHERE event_id = 'backfill' AND day = '2026-10-16'",
      )
      .get() as { n: number };
    expect(hidden.n).toBe(0);
    const shown = db
      .prepare("SELECT public_detection_count AS n, public_sum_frp AS frp FROM event_daily_stats WHERE event_id = 'cron'")
      .get() as { n: number; frp: number };
    expect(shown).toEqual({ n: 1, frp: 7 });
    const provinces = db
      .prepare("SELECT province, day, detection_count, sum_frp FROM province_daily_stats ORDER BY day, province")
      .all();
    expect(provinces).toEqual([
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
    insertDetection(db, "kept", "2026-10-16T01:00:00Z", 2, "48");
    insertDetection(db, "moved", "2026-10-16T02:00:00Z", 5, "48", 16.01, 108.01);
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
    const keptPublic = db
      .prepare("SELECT public_detection_count AS n, public_max_frp AS max FROM event_daily_stats WHERE event_id = 'cron'")
      .get() as { n: number; max: number };
    expect(keptPublic).toEqual({ n: 1, max: 2 });
  });

  it("counts an empty filter_reason as public, matching the cron day stats", () => {
    const db = openDb();
    event(db, "e", "48", "2026-10-18T00:00:00.000Z");
    insertDetection(db, "pub", "2026-10-16T01:00:00Z", 4, "48");
    insertDetection(db, "blank", "2026-10-16T02:00:00Z", 6, "48", 16.02, 108.02);
    insertDetection(db, "crop", "2026-10-16T03:00:00Z", 9, "48", 16.03, 108.03);
    db.prepare("UPDATE detections SET filter_reason = '' WHERE id = 'blank'").run();
    db.prepare("UPDATE detections SET filter_reason = 'cropland' WHERE id = 'crop'").run();
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4,
        frp, confidence, daynight, source, ingested_at, province, landcover_class, filter_reason
      ) VALUES ('bare', 'N', 'VIIRS', '2026-10-16T04:00:00Z', 16.04, 108.04, 0, 0, 11, 'n', 'D', 'VIIRS_SNPP_NRT', '2026-10-16T00:00:00Z', '48', NULL, NULL)`,
    ).run();
    db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES ('e','bare')").run();
    db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES ('e','pub'),('e','blank'),('e','crop')`);
    db.exec(rebuildDailyStatsSql("2026-10-16", "2026-10-17"));
    const row = db
      .prepare("SELECT public_detection_count AS n, public_sum_frp AS sum, public_max_frp AS max FROM event_daily_stats")
      .get();
    expect(row).toEqual({ n: 2, sum: 10, max: 6 });
    const province = db.prepare("SELECT detection_count AS n, sum_frp AS frp FROM province_daily_stats").get();
    expect(province).toEqual({ n: 2, frp: 10 });
    const members = [
      detection({ id: "pub", acq_datetime_utc: "2026-10-16T01:00:00Z", lat: 16, lon: 108, frp: 4, province: "48", filter_reason: null, landcover_class: 10 }),
      detection({
        id: "blank",
        acq_datetime_utc: "2026-10-16T02:00:00Z",
        lat: 16.02,
        lon: 108.02,
        frp: 6,
        province: "48",
        filter_reason: "",
        landcover_class: 95,
      }),
      detection({
        id: "bare",
        acq_datetime_utc: "2026-10-16T04:00:00Z",
        lat: 16.04,
        lon: 108.04,
        frp: 11,
        province: "48",
        filter_reason: null,
        landcover_class: null,
      }),
      detection({
        id: "crop",
        acq_datetime_utc: "2026-10-16T03:00:00Z",
        lat: 16.03,
        lon: 108.03,
        frp: 9,
        province: "48",
        filter_reason: "cropland",
      }),
    ];
    const day = dailyStats(buildEvent(members, "e"), members)[0];
    expect(day?.public_detection_count).toBe(2);
    expect(day?.public_sum_frp).toBe(10);
    expect(day?.public_max_frp).toBe(6);
  });

  it("does not null public columns when a backfill swap runs after the fill", () => {
    const db = openDb();
    event(db, "backfill", "48", "2021-01-01T00:00:00.000Z");
    insertDetection(db, "shown", "2026-10-16T01:00:00Z", 4, "48");
    insertDetection(db, "hidden", "2026-10-16T02:00:00Z", 9, "48", 16.02, 108.02);
    db.prepare("UPDATE detections SET filter_reason = 'cropland', label = NULL WHERE id = 'hidden'").run();
    db.prepare("UPDATE detections SET filter_reason = NULL, label = 'heat' WHERE id = 'shown'").run();
    db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES ('backfill','shown'),('backfill','hidden')`);
    db.exec(`INSERT INTO event_daily_stats (
      event_id, day, detection_count, max_frp, sum_frp, est_area_ha, public_detection_count, public_sum_frp, public_max_frp
    ) VALUES ('backfill', '2026-10-16', 2, 9, 13, 1, 1, 4, 4)`);
    db.exec(`CREATE TABLE fire_events_load (
      id TEXT PRIMARY KEY, start TEXT NOT NULL, end TEXT NOT NULL,
      centroid_lat REAL NOT NULL, centroid_lon REAL NOT NULL,
      bbox_west REAL NOT NULL, bbox_south REAL NOT NULL, bbox_east REAL NOT NULL, bbox_north REAL NOT NULL,
      detection_count INTEGER NOT NULL, max_frp REAL, sum_frp REAL NOT NULL, est_area_ha REAL NOT NULL,
      province TEXT, cluster_eps_km REAL NOT NULL, cluster_eps_hours REAL NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE event_detections_load (
      event_id TEXT NOT NULL, detection_id TEXT NOT NULL, PRIMARY KEY (event_id, detection_id)
    );
    CREATE TABLE event_daily_stats_load (
      event_id TEXT NOT NULL, day TEXT NOT NULL, detection_count INTEGER NOT NULL,
      max_frp REAL, sum_frp REAL NOT NULL, est_area_ha REAL NOT NULL, PRIMARY KEY (event_id, day)
    );
    INSERT INTO fire_events_load (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (
      'backfill', '2026-10-16T00:00:00Z', '2026-10-16T02:00:00Z', 16, 108, 108, 16, 108, 16,
      2, 9, 13, 1, '48', 1.5, 36, '2021-01-01T00:00:00.000Z'
    );
    INSERT INTO event_detections_load (event_id, detection_id) VALUES ('backfill', 'shown'), ('backfill', 'hidden');
    INSERT INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
    VALUES ('backfill', '2026-10-16', 2, 9, 13, 1);`);
    db.exec(eventSwapSql(false));
    const after = db
      .prepare(
        `SELECT detection_count AS n, public_detection_count AS public_n, public_sum_frp AS public_sum, public_max_frp AS public_max
         FROM event_daily_stats WHERE event_id = 'backfill' AND day = '2026-10-16'`,
      )
      .get() as { n: number; public_n: number | null; public_sum: number | null; public_max: number | null };
    expect(after).toEqual({ n: 2, public_n: 1, public_sum: 4, public_max: 4 });
    db.exec(`CREATE TABLE fire_events_load (
      id TEXT PRIMARY KEY, start TEXT NOT NULL, end TEXT NOT NULL,
      centroid_lat REAL NOT NULL, centroid_lon REAL NOT NULL,
      bbox_west REAL NOT NULL, bbox_south REAL NOT NULL, bbox_east REAL NOT NULL, bbox_north REAL NOT NULL,
      detection_count INTEGER NOT NULL, max_frp REAL, sum_frp REAL NOT NULL, est_area_ha REAL NOT NULL,
      province TEXT, cluster_eps_km REAL NOT NULL, cluster_eps_hours REAL NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE event_detections_load (
      event_id TEXT NOT NULL, detection_id TEXT NOT NULL, PRIMARY KEY (event_id, detection_id)
    );
    CREATE TABLE event_daily_stats_load (
      event_id TEXT NOT NULL, day TEXT NOT NULL, detection_count INTEGER NOT NULL,
      max_frp REAL, sum_frp REAL NOT NULL, est_area_ha REAL NOT NULL, PRIMARY KEY (event_id, day)
    );
    INSERT INTO fire_events_load (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (
      'backfill', '2026-10-16T00:00:00Z', '2026-10-16T02:00:00Z', 16, 108, 108, 16, 108, 16,
      2, 9, 13, 1, '48', 1.5, 36, '2021-01-01T00:00:00.000Z'
    );
    INSERT INTO event_detections_load (event_id, detection_id) VALUES ('backfill', 'shown'), ('backfill', 'hidden');
    INSERT INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
    VALUES ('backfill', '2026-10-16', 2, 9, 13, 1);`);
    db.exec(eventSwapSql(false));
    const again = db
      .prepare("SELECT public_detection_count AS public_n FROM event_daily_stats WHERE event_id = 'backfill'")
      .get() as { public_n: number | null };
    expect(again.public_n).toBe(1);
  });

  it("stores 0, not NULL, when a day has no public detection", () => {
    const db = openDb();
    event(db, "e", "48", "2026-10-18T00:00:00.000Z");
    insertDetection(db, "crop", "2026-10-16T03:00:00Z", 9, "48");
    db.prepare("UPDATE detections SET filter_reason = 'cropland' WHERE id = 'crop'").run();
    db.exec("INSERT INTO event_detections (event_id, detection_id) VALUES ('e','crop')");
    db.exec(rebuildDailyStatsSql("2026-10-16", "2026-10-17"));
    const rebuilt = db
      .prepare(
        "SELECT public_detection_count AS n, public_sum_frp AS sum, public_max_frp AS max FROM event_daily_stats WHERE event_id = 'e'",
      )
      .get() as { n: number | null; sum: number | null; max: number | null };
    expect(rebuilt).toEqual({ n: 0, sum: 0, max: 0 });

    db.exec(`CREATE TABLE fire_events_load (id TEXT PRIMARY KEY);
      INSERT INTO fire_events_load (id) VALUES ('e');
      CREATE TABLE event_detections_load (
        event_id TEXT NOT NULL, detection_id TEXT NOT NULL, PRIMARY KEY (event_id, detection_id)
      );
      CREATE TABLE event_daily_stats_load (
        event_id TEXT NOT NULL, day TEXT NOT NULL, detection_count INTEGER NOT NULL,
        max_frp REAL, sum_frp REAL NOT NULL, est_area_ha REAL NOT NULL, PRIMARY KEY (event_id, day)
      );
      INSERT INTO event_detections_load (event_id, detection_id) VALUES ('e', 'crop');
      INSERT INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha)
      VALUES ('e', '2026-10-16', 1, 9, 9, 1);`);
    db.exec(swapDailyStatsSql());
    const swapped = db
      .prepare(
        "SELECT public_detection_count AS n, public_sum_frp AS sum, public_max_frp AS max FROM event_daily_stats WHERE event_id = 'e'",
      )
      .get() as { n: number | null; sum: number | null; max: number | null };
    expect(swapped).toEqual({ n: 0, sum: 0, max: 0 });
  });

  it("corrects a stale detection_count to the winning Vietnam members", () => {
    const db = openDb();
    event(db, "cron", "48", "2026-10-18T03:00:00.000Z");
    event(db, "backfill", "48", "2021-01-01T00:00:00.000Z");
    event(db, "empty", "01", "2026-10-18T03:00:00.000Z");
    insertDetection(db, "kept", "2026-10-16T01:00:00Z", 2, "48");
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
