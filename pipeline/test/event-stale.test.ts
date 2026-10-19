import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { REMOTE_BACKFILL_INGESTED_AT } from "../src/backfill/remote.ts";
import { MemoryFireStore } from "../src/store/memory.ts";
import type { FireEvent } from "../src/types.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const CORE = ["fixtures/firms/viirs-snpp_2024_Vietnam.csv", "fixtures/firms/modis_2024_Vietnam.csv"];
const NOAA = ["fixtures/firms/viirs-noaa20_2024_Vietnam.csv", "fixtures/firms/viirs-noaa21_2024_Vietnam.csv"];

function openDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0004_pipeline_runs.sql", "0005_heat_index.sql", "0009_filter_reason.sql", "0010_public_daily_stats.sql"]) {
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

describe("WM9-CRON-OVERLAP", () => {
  it("assigns four shared detections to one event and keeps an unrelated cron event", () => {
    const header = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight,type";
    const rows = [1, 2, 3, 4].map(
      (hour) => `16.1000,108.2000,320,0.4,0.4,2024-06-02,0${hour}00,N,VIIRS,n,2.0,300,6,D,0`,
    );
    const built = buildBackfill([{ name: "viirs-snpp_2024_Vietnam.csv", text: [header, ...rows].join("\n") }], {
      ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
      includeNoaa: false,
    });
    expect(built.events).toHaveLength(1);
    expect(built.events[0]?.detection_ids).toHaveLength(4);
    const db = openDb();
    const order = built.files.find((file) => file.relativePath === "sql/order.txt")!.contents;
    const paths = order
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"));
    const apply = (): void => {
      for (const path of paths) db.exec(built.files.find((file) => file.relativePath === path)!.contents);
    };
    apply();
    const backfillId = built.events[0]!.id;
    for (const detectionId of built.events[0]!.detection_ids) {
      db.prepare("INSERT INTO event_detections (event_id, detection_id) VALUES ('cron-overlap', ?)").run(detectionId);
    }
    db.exec(`INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (
      'cron-overlap', '2024-06-02T01:00:00Z', '2024-06-02T04:00:00Z', 16.1, 108.2, 108.2, 16.1, 108.2, 16.1,
      4, 6, 24, 1, '48', 1.5, 36, '2026-10-18T03:00:00Z'
    )`);
    db.exec(`INSERT INTO detections (
      id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence, brightness,
      daynight, source, type, ingested_at
    ) VALUES (
      'det_cron_only', 'N', 'VIIRS', '2026-10-18T03:00:00Z', 12, 109, 120000, 1090000, 1, 'n', 300,
      'D', 'VIIRS_SNPP_NRT', 0, '2026-10-18T03:00:00Z'
    )`);
    db.exec(`INSERT INTO fire_events (
      id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
      detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
    ) VALUES (
      'cron-other', '2026-10-18T03:00:00Z', '2026-10-18T03:00:00Z', 12, 109, 109, 12, 109, 12,
      1, 1, 1, 1, '52', 1.5, 36, '2026-10-18T03:00:00Z'
    )`);
    db.exec("INSERT INTO event_detections (event_id, detection_id) VALUES ('cron-other', 'det_cron_only')");
    const doubled = (): unknown[] =>
      db.prepare("SELECT detection_id FROM event_detections GROUP BY detection_id HAVING COUNT(*) > 1").all();
    expect(doubled()).toHaveLength(4);

    apply();

    expect(doubled()).toEqual([]);
    expect(eventIds(db)).toEqual([backfillId, "cron-kept", "cron-other"].sort());
    const members = db.prepare("SELECT event_id FROM event_detections WHERE detection_id != 'det_cron_only'").all() as {
      event_id: string;
    }[];
    expect(members).toHaveLength(4);
    expect(new Set(members.map((row) => row.event_id))).toEqual(new Set([backfillId]));
  });

  it("removes the previous event when a later replace claims the same four detections", async () => {
    const store = new MemoryFireStore();
    const ids = ["d1", "d2", "d3", "d4"];
    const event = (id: string): FireEvent => ({
      id,
      start: "2024-06-02T01:00:00Z",
      end: "2024-06-02T04:00:00Z",
      centroid: { lat: 16.1, lon: 108.2 },
      bbox: { west: 108.2, south: 16.1, east: 108.2, north: 16.1 },
      detection_count: 4,
      max_frp: 6,
      sum_frp: 24,
      est_area_ha: 1,
      province: "48",
      detection_ids: ids,
      cluster_eps_km: 1.5,
      cluster_eps_hours: 36,
    });
    await store.replaceEvents({
      events: [event("backfill")],
      daily: [],
      touchedEventIds: [],
      retiredEventIds: [],
      updatedAt: REMOTE_BACKFILL_INGESTED_AT,
    });
    await store.replaceEvents({
      events: [event("cron")],
      daily: [],
      touchedEventIds: ["cron"],
      retiredEventIds: [],
      updatedAt: "2026-10-18T03:00:00.000Z",
    });
    expect([...store.events.keys()]).toEqual(["cron"]);
    expect(store.events.get("cron")?.detection_ids).toEqual(ids);
  });
});
