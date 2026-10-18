import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildBackfill } from "../src/backfill.ts";
import { sqlString } from "../src/export/sql.ts";
import { fixturePath, readFixture } from "./helpers.ts";

describe("D1 SQL", () => {
  it("escapes quotes", () => {
    expect(sqlString("high'; DROP TABLE detections;--")).toBe("'high''; DROP TABLE detections;--'");
  });

  it("applies the migration and the sample backfill in SQLite", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const inputs = names.map((name) => ({ name, text: readFixture(name) }));
    const { files } = buildBackfill(inputs, { ingestedAt: "2026-10-18T00:00:00.000Z" });
    const order = files.find((file) => file.relativePath === "sql/order.txt");
    expect(order).toBeDefined();
    const paths = order!.contents
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"));
    for (const path of paths) {
      const file = files.find((item) => item.relativePath === path);
      expect(file, path).toBeDefined();
      db.exec(file!.contents);
    }
    const detections = db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number };
    const events = db.prepare("SELECT COUNT(*) AS n FROM fire_events").get() as { n: number };
    const members = db.prepare("SELECT COUNT(*) AS n FROM event_detections").get() as { n: number };
    expect(detections.n).toBe(7);
    expect(events.n).toBe(4);
    expect(members.n).toBe(7);
    const dupes = db
      .prepare(
        "SELECT satellite, acq_datetime_utc, lat_e4, lon_e4, COUNT(*) AS n FROM detections GROUP BY 1, 2, 3, 4 HAVING n > 1",
      )
      .all();
    expect(dupes).toEqual([]);
    for (const path of paths.filter((item) => item.includes("detections"))) {
      const file = files.find((item) => item.relativePath === path);
      db.exec(file!.contents);
    }
    const after = db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number };
    expect(after.n).toBe(7);
    const biggest = db
      .prepare("SELECT detection_count, max_frp, province FROM fire_events ORDER BY detection_count DESC LIMIT 1")
      .get() as { detection_count: number; max_frp: number; province: null };
    expect(biggest.detection_count).toBe(4);
    expect(biggest.max_frp).toBe(20);
    expect(biggest.province).toBeNull();
  });
});
