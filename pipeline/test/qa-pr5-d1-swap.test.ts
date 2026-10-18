import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "../src/backfill/remote.ts";
import { fixturePath, readFixture } from "./helpers.ts";
import { applyLocalSql, localD1Dir, queryLocalD1, removeLocalD1 } from "./qa-pr5-local-d1.ts";

const FIXTURES = [
  "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
  "fixtures/firms/modis_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
];

const MIGRATIONS = ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql", "0009_filter_reason.sql", "0010_public_daily_stats.sql"];

function sampleBackfill() {
  const inputs = FIXTURES.map((name) => ({ name, text: readFixture(name) }));
  return buildBackfill(inputs, { ingestedAt: REMOTE_BACKFILL_INGESTED_AT, includeNoaa: true });
}

function sqlOrder(contents: string): string[] {
  return contents
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".sql"));
}

describe("WM5-SWAP-01 local D1 swap", () => {
  it("events_swap.sql contains no BEGIN, COMMIT, or SAVEPOINT", () => {
    const built = sampleBackfill();
    const swap = built.files.find((file) => file.relativePath === "sql/events_swap.sql");
    expect(swap).toBeDefined();
    const sql = swap!.contents;
    expect(sql).not.toMatch(/\bBEGIN\b/i);
    expect(sql).not.toMatch(/\bCOMMIT\b/i);
    expect(sql).not.toMatch(/\bSAVEPOINT\b/i);
  });

  it("applies the swap on local D1 and keeps a seeded cron event", () => {
    const persist = localD1Dir();
    try {
      const migrations = MIGRATIONS.map((name) => readFileSync(fixturePath(`migrations/${name}`), "utf8")).join("\n");
      applyLocalSql(persist, "migrations.sql", migrations);
      applyLocalSql(
        persist,
        "seed.sql",
        `INSERT INTO fire_events (
          id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
          detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
        ) VALUES (
          'qa-cron-event-1', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', 16, 108, 108, 16, 108, 16,
          1, 1, 1, 1, '48', 1.5, 36, '2026-10-01T00:00:00Z'
        );`,
      );
      const built = sampleBackfill();
      const order = sqlOrder(built.files.find((file) => file.relativePath === "sql/order.txt")!.contents);
      const swap = built.files.find((file) => file.relativePath === "sql/events_swap.sql")!;
      const load = order
        .filter((path) => path !== "sql/events_swap.sql")
        .map((path) => built.files.find((file) => file.relativePath === path)!.contents)
        .join("\n");
      applyLocalSql(persist, "load.sql", load);
      applyLocalSql(persist, "events_swap.sql", swap.contents);
      const events = queryLocalD1(persist, "SELECT id FROM fire_events ORDER BY id");
      expect(events.map((row) => row.id)).toContain("qa-cron-event-1");
      expect(events).toHaveLength(5);
      const detections = queryLocalD1(persist, "SELECT COUNT(*) AS n FROM detections");
      expect(Number(detections[0]?.n)).toBe(7);
      const staging = queryLocalD1(
        persist,
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('fire_events_load', 'event_detections_load', 'event_daily_stats_load')",
      );
      expect(staging).toEqual([]);
    } finally {
      removeLocalD1(persist);
    }
  }, 60_000);
});
