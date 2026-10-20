import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { buildEvent } from "../src/cluster/stats.ts";
import { regroupEventsForDay, regroupResponse, regroupWindow } from "../src/jobs/regroup.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { MemoryFireStore } from "../src/store/memory.ts";
import { detection, fixturePath } from "./helpers.ts";

describe("day regroup", () => {
  it("uses one UTC day plus the 36 hour overlap", () => {
    expect(regroupWindow("2026-10-13")).toEqual({
      start: "2026-10-11T12:00:00.000Z",
      end: "2026-10-14T00:00:00.000Z",
    });
    expect(regroupWindow("2026-02-31")).toBeNull();
    expect(regroupWindow("13-10-2026")).toBeNull();
  });

  it("keeps an older member, ignores a later day, and is safe to repeat", async () => {
    const store = new MemoryFireStore();
    const older = detection({ id: "older", acq_datetime_utc: "2026-10-11T00:00:00.000Z", lat: 16, lon: 107 });
    const overlap = detection({ id: "overlap", acq_datetime_utc: "2026-10-12T18:00:00.000Z", lat: 16, lon: 107 });
    const today = detection({ id: "today", acq_datetime_utc: "2026-10-13T06:00:00.000Z", lat: 16.001, lon: 107 });
    const later = detection({ id: "later", acq_datetime_utc: "2026-10-18T00:00:00.000Z", lat: 21, lon: 104 });
    await store.upsertDetections([older, overlap, today, later], "2026-10-18T00:00:00.000Z");
    store.events.set("evt_old", buildEvent([older, overlap], "evt_old"));

    const first = await regroupEventsForDay({ store, day: "2026-10-13", now: new Date("2026-10-20T00:00:00.000Z") });
    expect(first.detections).toBe(2);
    expect(first.retained).toBe(1);
    const event = [...store.events.values()].find((row) => row.detection_ids.includes("today"));
    expect(event?.id).toBe("evt_old");
    expect(event?.detection_ids.slice().sort()).toEqual(["older", "overlap", "today"]);
    expect([...store.events.values()].some((row) => row.detection_ids.includes("later"))).toBe(false);

    const second = await regroupEventsForDay({ store, day: "2026-10-13", now: new Date("2026-10-20T01:00:00.000Z") });
    expect(second.events).toBe(first.events);
    expect([...store.events.values()].find((row) => row.id === "evt_old")?.detection_ids.slice().sort()).toEqual([
      "older",
      "overlap",
      "today",
    ]);
  });

  it("does not load a detection outside the requested window", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, ingested_at
      ) VALUES (?, 'N', 'VIIRS', ?, 16, 107, 160000, 1070000, 1, 'n', 'D', 'VIIRS_SNPP_NRT', '2026-10-18T00:00:00Z')`,
    );
    insert.run("in", "2026-10-13T06:00:00Z");
    insert.run("out", "2026-10-18T00:00:00Z");
    const store = new D1FireStore(sqliteD1(db));
    const loaded = await store.loadDetectionsBetween("2026-10-11T12:00:00.000Z", "2026-10-14T00:00:00.000Z");
    expect(loaded.detections.map((row) => row.id)).toEqual(["in"]);
  });

  it("rejects a regroup call unless the bearer token matches", async () => {
    const store = new MemoryFireStore();
    const url = "https://firetrace.orangecloud.vn/api/admin/regroup?day=2026-10-13";
    expect((await regroupResponse(new Request(url, { method: "POST" }), store, undefined)).status).toBe(404);
    expect((await regroupResponse(new Request(url, { method: "POST" }), store, "secret")).status).toBe(401);
    expect((await regroupResponse(new Request(url, { method: "GET" }), store, "secret")).status).toBe(405);
    const ok = await regroupResponse(
      new Request(url, { method: "POST", headers: { authorization: "Bearer secret" } }),
      store,
      "secret",
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { day: string; detections: number };
    expect(body).toMatchObject({ day: "2026-10-13", detections: 0 });
  });
});
