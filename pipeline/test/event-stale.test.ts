import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "../src/backfill/remote.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const CORE = ["fixtures/firms/viirs-snpp_2024_Vietnam.csv", "fixtures/firms/modis_2024_Vietnam.csv"];
const NOAA = ["fixtures/firms/viirs-noaa20_2024_Vietnam.csv", "fixtures/firms/viirs-noaa21_2024_Vietnam.csv"];

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql"]) {
    db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
  }
  db.exec(`INSERT INTO fire_events (
    id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
    detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
  ) VALUES (
    'cron-kept', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', 16, 108, 108, 16, 108, 16,
    1, 1, 1, 1, '48', 1.5, 36, '2026-10-01T00:00:00Z'
  )`);
  return db;
}

function apply(db: DatabaseSync, includeNoaa: boolean): string[] {
  const names = includeNoaa ? [...CORE, ...NOAA] : CORE;
  const built = buildBackfill(names.map((name) => ({ name, text: readFixture(name) })), {
    ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
    includeNoaa,
  });
  const order = built.files.find((file) => file.relativePath === "sql/order.txt")!.contents;
  const paths = order
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith(".sql"));
  for (const path of paths) db.exec(built.files.find((file) => file.relativePath === path)!.contents);
  return built.events.map((event) => event.id).sort();
}

function eventIds(db: DatabaseSync): string[] {
  return db
    .prepare("SELECT id FROM fire_events ORDER BY id")
    .all()
    .map((row) => String(row.id));
}

describe("WM8-EVT-STALE", () => {
  it("replaces the previous backfill clustering when include_noaa changes and keeps a cron event", () => {
    const db = openDb();
    const coreIds = apply(db, false);
    expect(eventIds(db)).toEqual([...coreIds, "cron-kept"].sort());

    const noaaIds = apply(db, true);
    expect(eventIds(db)).toEqual([...noaaIds, "cron-kept"].sort());
    const doubled = db
      .prepare("SELECT detection_id FROM event_detections GROUP BY detection_id HAVING COUNT(*) > 1")
      .all();
    expect(doubled).toEqual([]);

    const backToCore = apply(db, false);
    expect(backToCore).toEqual(coreIds);
    expect(eventIds(db)).toEqual([...coreIds, "cron-kept"].sort());
    const stillDoubled = db
      .prepare("SELECT detection_id FROM event_detections GROUP BY detection_id HAVING COUNT(*) > 1")
      .all();
    expect(stillDoubled).toEqual([]);
    const cron = db.prepare("SELECT province, updated_at FROM fire_events WHERE id = 'cron-kept'").get();
    expect(cron).toMatchObject({ province: "48", updated_at: "2026-10-01T00:00:00Z" });
  });
});
