import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { backfillLoadTableSql } from "../src/export/sql.ts";
import {
  SWAP_ID_SLICES,
  SWAP_INDEXES,
  decideSwapRename,
  eventSwapPlan,
  parseSwapExpect,
  stringRanges,
  swapAlreadyRenamed,
  swapRestoreStatements,
  yearRanges,
  type SwapCounts,
  type SwapStep,
} from "../src/export/event-swap.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const STAMP = "2026-10-18T00:00:00.000Z";
const CPU = "D1 DB exceeded its CPU time limit and was reset";
const DAY_RANGES = [
  { start: "0000-01-01", end: "2024-01-01" },
  { start: "2024-01-01", end: "9999-12-31" },
] as const;
const STAGED = [
  { id: "0-evt", detection: "0-det", day: "2023-06-01", acq: "2023-06-01T01:00:00Z" },
  { id: "1-evt", detection: "1-det", day: "2023-06-02", acq: "2023-06-02T01:00:00Z" },
  { id: "a-evt", detection: "a-det", day: "2024-06-02", acq: "2024-06-02T01:00:00Z" },
  { id: "z-evt", detection: "z-det", day: "2024-06-03", acq: "2024-06-03T01:00:00Z" },
] as const;

function scaledPlan(counts: SwapCounts = { events: STAGED.length, members: STAGED.length, daily: STAGED.length }) {
  return eventSwapPlan({
    tableSql: backfillLoadTableSql().trim(),
    counts,
    stamp: STAMP,
    resetEvents: false,
    idRanges: stringRanges(2),
    dayRanges: [...DAY_RANGES],
  });
}

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
  db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
  db.exec(`INSERT INTO fire_events (
    id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
    detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
  ) VALUES
    ('cron-kept', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', 16, 108, 108, 16, 108, 16, 1, 1, 1, 1, '48', 1.5, 36, '2026-10-01T00:00:00Z'),
    ('cron-overlap', '2024-06-02T01:00:00Z', '2024-06-02T04:00:00Z', 16.1, 108.2, 108.2, 16.1, 108.2, 16.1, 4, 6, 24, 1, '48', 1.5, 36, '2026-10-18T03:00:00Z'),
    ('cron-other', '2026-10-18T03:00:00Z', '2026-10-18T03:00:00Z', 12, 109, 109, 12, 109, 12, 1, 1, 1, 1, '52', 1.5, 36, '2026-10-18T03:00:00Z')`);
  const detection = db.prepare(`INSERT INTO detections (
    id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, brightness,
    daynight, source, type, ingested_at
  ) VALUES (?, 'N', 'VIIRS', ?, 16, 108, ?, 1080000, 6, 'n', 300, 'D', 'VIIRS_SNPP_SP', 0, ?)`);
  STAGED.forEach((row, index) => detection.run(row.detection, row.acq, 160000 + index, STAMP));
  detection.run("det_cron_only", "2026-10-18T03:00:00Z", 120000, "2026-10-18T03:00:00Z");
  const member = db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES (?, ?)");
  for (const row of STAGED) member.run("cron-overlap", row.detection);
  member.run("cron-other", "det_cron_only");
  db.exec(`INSERT INTO event_daily_stats (event_id, day, detection_count, max_frp, sum_frp, est_area_ha) VALUES
    ('cron-overlap', '2024-06-02', 4, 6, 24, 1),
    ('cron-other', '2026-10-18', 1, 1, 1, 1)`);
  return db;
}

function stage(db: DatabaseSync): void {
  const event = db.prepare(`INSERT INTO fire_events_load (
    id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
    detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
  ) VALUES (?, '2024-06-02T01:00:00Z', '2024-06-02T04:00:00Z', 16.1, 108.2, 108.2, 16.1, 108.2, 16.1, 1, 6, 6, 1, '48', 1.5, 36, ?)`);
  const member = db.prepare("INSERT INTO event_detections_load (event_id, detection_id) VALUES (?, ?)");
  const daily = db.prepare(
    "INSERT INTO event_daily_stats_load (event_id, day, detection_count, max_frp, sum_frp, est_area_ha) VALUES (?, ?, 1, 6, 6, 1)",
  );
  for (const row of STAGED) {
    event.run(row.id, STAMP);
    member.run(row.id, row.detection);
    daily.run(row.id, row.day);
  }
}

function apply(db: DatabaseSync, steps: readonly SwapStep[], options?: { failAt?: number; stopBefore?: number }): void {
  let staged = false;
  for (let index = 0; index < steps.length; index++) {
    if (options?.stopBefore === index) return;
    const step = steps[index]!;
    if (!staged && step.kind !== "reset" && step.kind !== "index") {
      stage(db);
      staged = true;
    }
    if (options?.failAt === index) throw new Error(CPU);
    db.exec(step.contents);
  }
}

function snapshot(db: DatabaseSync): string {
  return JSON.stringify({
    events: db.prepare("SELECT id, updated_at FROM fire_events ORDER BY id").all(),
    members: db.prepare("SELECT event_id, detection_id FROM event_detections ORDER BY event_id, detection_id").all(),
    daily: db.prepare("SELECT event_id, day, detection_count FROM event_daily_stats ORDER BY event_id, day").all(),
    detections: (db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number }).n,
  });
}

function tableNames(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all()
    .map((row) => String(row.name));
}

describe("event swap CPU steps", () => {
  it("asserts scaled step sizes and keeps the rename metadata-only", () => {
    const steps = scaledPlan();
    expect(steps.filter((step) => step.kind === "index")).toHaveLength(SWAP_INDEXES.length);
    expect(steps.filter((step) => step.kind === "fold-events")).toHaveLength(2);
    expect(steps.filter((step) => step.kind === "fold-members")).toHaveLength(2);
    expect(steps.filter((step) => step.kind === "fold-daily")).toHaveLength(2);
    expect(stringRanges(SWAP_ID_SLICES)).toHaveLength(8);
    expect(yearRanges()).toHaveLength(8);
    expect(new Set(steps.map((step) => step.relativePath)).size).toBe(steps.length);
    const rename = steps.find((step) => step.kind === "rename");
    expect(rename?.relativePath).toBe("sql/events_swap.sql");
    expect(rename?.contents).toContain("ALTER TABLE fire_events RENAME TO fire_events_old");
    expect(rename?.contents).toContain("ALTER TABLE fire_events_load RENAME TO fire_events");
    expect(rename?.contents).toContain("ALTER TABLE event_detections RENAME TO event_detections_old");
    expect(rename?.contents).toContain("ALTER TABLE event_daily_stats RENAME TO event_daily_stats_old");
    expect(rename?.contents).not.toContain("INSERT INTO");
    expect(rename?.contents).not.toContain("CREATE INDEX");
    expect(rename?.contents).not.toContain("DELETE FROM");
    const count = steps.find((step) => step.kind === "count");
    expect(count?.relativePath).toBe("sql/events_swap_count.sql");
    expect(parseSwapExpect(rename?.contents ?? "")).toEqual({
      counts: { events: 4, members: 4, daily: 4 },
      stamp: STAMP,
    });
    const reset = steps.find((step) => step.kind === "reset");
    expect(reset?.contents).toContain("DROP TABLE IF EXISTS fire_events_load;");
    expect(reset?.contents).toContain("DROP TABLE IF EXISTS event_detections_load;");
    expect(reset?.contents).toContain("DROP TABLE IF EXISTS event_daily_stats_load;");
    expect(reset?.contents).toContain("DROP TABLE IF EXISTS fire_events_old;");
    for (const step of steps) {
      expect(step.contents).not.toMatch(/^\s*(BEGIN|COMMIT|SAVEPOINT)\b/m);
    }
    const loader = readFixture("scripts/load-remote-backfill.ts");
    expect(loader).toContain("event_swap_count_mismatch");
    expect(loader).toContain("event_swap_restored");
    expect(loader).toContain("event_swap_restore_failed");
    expect(loader).toContain('"--command"');
    expect(loader).toContain("swapAlreadyRenamed");
  });

  it("leaves live intact when a step hits the CPU limit, then a re-run succeeds", () => {
    const steps = scaledPlan();
    const renameAt = steps.findIndex((step) => step.kind === "rename");
    const dropAt = steps.findIndex((step) => step.kind === "drop-old");
    expect(renameAt).toBeGreaterThan(0);
    expect(dropAt).toBe(steps.length - 1);
    for (let failAt = 0; failAt < steps.length; failAt++) {
      const db = openDb();
      const before = snapshot(db);
      expect(() => apply(db, steps, { failAt })).toThrow(CPU);
      if (failAt <= renameAt) expect(snapshot(db), `step ${failAt} ${steps[failAt]?.relativePath}`).toEqual(before);
      else {
        expect(tableNames(db)).toContain("fire_events_old");
        expect(tableNames(db)).not.toContain("fire_events_load");
      }
      apply(db, steps);
      expect(finalIds(db), `re-run after ${steps[failAt]?.relativePath}`).toEqual([
        "0-evt",
        "1-evt",
        "a-evt",
        "cron-kept",
        "cron-other",
        "z-evt",
      ]);
      const names = tableNames(db);
      expect(names).not.toContain("fire_events_load");
      expect(names).not.toContain("event_detections_load");
      expect(names).not.toContain("event_daily_stats_load");
      expect(names).not.toContain("fire_events_old");
      expect(names).not.toContain("event_detections_old");
      expect(names).not.toContain("event_daily_stats_old");
      expect((db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number }).n).toBe(5);
    }
  });

  it("restores a rename that stopped after the live table was renamed", () => {
    const steps = scaledPlan();
    const db = openDb();
    const before = snapshot(db);
    const renameAt = steps.findIndex((step) => step.kind === "rename");
    apply(db, steps, { stopBefore: renameAt });
    expect(snapshot(db)).toEqual(before);
    db.exec("ALTER TABLE fire_events RENAME TO fire_events_old");
    expect(tableNames(db)).not.toContain("fire_events");
    expect(tableNames(db)).toContain("fire_events_load");
    const restore = swapRestoreStatements(tableNames(db));
    expect(restore).toEqual(["ALTER TABLE fire_events_old RENAME TO fire_events;"]);
    for (const statement of restore) db.exec(statement);
    expect(snapshot(db)).toEqual(before);
    expect(tableNames(db)).not.toContain("fire_events_old");
    expect(swapAlreadyRenamed(tableNames(db))).toBe(false);
    apply(db, steps);
    expect(finalIds(db)).toEqual(["0-evt", "1-evt", "a-evt", "cron-kept", "cron-other", "z-evt"]);
    const again = snapshot(db);
    apply(db, steps);
    expect(snapshot(db)).toEqual(again);
    const doubled = db.prepare("SELECT detection_id FROM event_detections GROUP BY detection_id HAVING COUNT(*) > 1").all();
    expect(doubled).toEqual([]);
    const index = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_fire_events_load_time'").get();
    expect(index).toBeTruthy();
  });

  it("aborts a count mismatch before the rename", () => {
    const steps = scaledPlan({ events: 99, members: 4, daily: 4 });
    const db = openDb();
    const before = snapshot(db);
    const countAt = steps.findIndex((step) => step.kind === "count");
    apply(db, steps, { stopBefore: countAt });
    expect(() => db.exec(steps[countAt]!.contents)).toThrow(/CHECK constraint failed/i);
    expect(snapshot(db)).toEqual(before);
    expect(tableNames(db)).toContain("fire_events_load");
    expect(tableNames(db)).not.toContain("fire_events_old");
    expect(
      decideSwapRename({
        tables: tableNames(db),
        actual: { events: 4, members: 4, daily: 4 },
        expected: { events: 99, members: 4, daily: 4 },
      }),
    ).toEqual({ action: "mismatch" });
    expect(
      decideSwapRename({
        tables: ["fire_events", "fire_events_old", "event_detections", "event_daily_stats"],
        actual: null,
        expected: { events: 4, members: 4, daily: 4 },
      }),
    ).toEqual({ action: "already-renamed" });
  });
});

function finalIds(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT id FROM fire_events ORDER BY id")
    .all()
    .map((row) => String(row.id));
}
