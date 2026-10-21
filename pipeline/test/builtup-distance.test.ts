import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { BUILTUP_MIN_DISTANCE_KM } from "../src/config.ts";
import { dropReason } from "../src/filter/public.ts";
import { builtUpBackfillResponse, builtUpDayWindow, builtUpMarks } from "../src/jobs/builtup-backfill.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { D1FireRead } from "../src/store/read.ts";
import { BUILTUP_GRID_COUNTS } from "../src/urban/builtup.ts";
import { detectionId } from "../src/ids.ts";
import { fixturePath } from "./helpers.ts";

const FAR = { lat: 21.5, lon: 104.2 };
const NEAR = { lat: 16.07, lon: 108.22 };

function forest(partial: { lat: number; lon: number; id?: string; acq?: string; province?: string }) {
  const acq = partial.acq ?? "2024-03-01T00:00:00Z";
  return {
    id: partial.id ?? detectionId("N", acq, partial.lat, partial.lon),
    lat: partial.lat,
    lon: partial.lon,
    frp: 4,
    confidence: "n",
    satellite: "N",
    instrument: "VIIRS",
    acq_datetime_utc: acq,
    province_code: partial.province ?? "14",
    landcover_class: 10,
    type: 0,
  };
}

describe("5 km built-up distance", () => {
  it("keeps the distance at 5 km and does not treat villages as built-up", () => {
    expect(BUILTUP_MIN_DISTANCE_KM).toBe(5);
    expect(BUILTUP_GRID_COUNTS).not.toHaveProperty("village");
    expect(BUILTUP_GRID_COUNTS).not.toHaveProperty("place_village");
    expect(BUILTUP_GRID_COUNTS.residential).toBeGreaterThan(0);
    expect(BUILTUP_GRID_COUNTS.industrial).toBeGreaterThan(0);
    expect(BUILTUP_GRID_COUNTS.kcn).toBeGreaterThan(0);
    expect(BUILTUP_GRID_COUNTS.place_city).toBeGreaterThan(0);
    expect(JSON.stringify(BUILTUP_GRID_COUNTS)).not.toContain("open_meteo");
  });

  it("drops forest inside 5 km and keeps forest beyond it, including a news-verified ward", () => {
    expect(dropReason(forest(FAR), new Set())).toBeNull();
    expect(dropReason(forest(NEAR), new Set())).toBe("near_built_up");
    expect(dropReason({ ...forest(NEAR), landcover_class: 40 }, new Set())).toBe("cropland");
    expect(dropReason({ ...forest(NEAR), commune_kind: "phuong", news_verified: true }, new Set())).toBe("near_built_up");
    expect(dropReason({ ...forest(FAR), commune_kind: "phuong", news_verified: true }, new Set())).toBeNull();
  });

  it("marks only the requested UTC day and does not mark it again", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql", "0011_verified_fires.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const insert = db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', ?, ?, ?, ?, ?, 4, 'n', 'D', 'VIIRS_SNPP_NRT', 0, '14', ?, '2026-10-21T00:00:00Z', NULL, 'heat')`,
    );
    insert.run("near", "2026-10-21T02:00:00Z", NEAR.lat, NEAR.lon, 160700, 1082200, 10);
    insert.run("far", "2026-10-21T03:00:00Z", FAR.lat, FAR.lon, 215000, 1042000, 10);
    insert.run("crop", "2026-10-21T04:00:00Z", NEAR.lat, NEAR.lon, 160701, 1082201, 40);
    insert.run("next", "2026-10-22T02:00:00Z", NEAR.lat, NEAR.lon, 160702, 1082202, 10);
    const store = new D1FireStore(sqliteD1(db));
    const first = await store.markBuiltUpDay("2026-10-21");
    expect(first).toEqual({ day: "2026-10-21", scanned: 2, marked: 1, already: 0 });
    const second = await store.markBuiltUpDay("2026-10-21");
    expect(second).toEqual({ day: "2026-10-21", scanned: 2, marked: 0, already: 1 });
    const reasons = db.prepare("SELECT id, filter_reason, near_built_up FROM detections ORDER BY id").all() as {
      id: string;
      filter_reason: string | null;
      near_built_up: number | null;
    }[];
    expect(reasons).toEqual([
      { id: "crop", filter_reason: null, near_built_up: null },
      { id: "far", filter_reason: null, near_built_up: null },
      { id: "near", filter_reason: "near_built_up", near_built_up: 1 },
      { id: "next", filter_reason: null, near_built_up: null },
    ]);
    expect(builtUpDayWindow("2026-02-31")).toBeNull();
    expect(builtUpMarks([{ id: "near", ...NEAR, landcover_class: 10, filter_reason: "near_built_up" }])).toEqual({
      mark: [],
      already: 1,
    });
  });

  it("applies 5 km on top of the news gate and does not show an unconfirmed current-map layer", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql", "0011_verified_fires.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES (?, 'N', 'VIIRS', '2026-10-21T02:00:00Z', ?, ?, ?, ?, 4, 'n', 'D', 'VIIRS_SNPP_NRT', 0, '14', 10, '2026-10-21T00:00:00Z', NULL, 'heat')`,
    ).run("near", NEAR.lat, NEAR.lon, 160700, 1082200);
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, ingested_at, filter_reason, label
      ) VALUES ('far', 'N', 'VIIRS', '2026-10-21T03:00:00Z', ?, ?, ?, ?, 4, 'n', 'D', 'VIIRS_SNPP_NRT', 0, '14', 10, '2026-10-21T00:00:00Z', NULL, 'heat')`,
    ).run(FAR.lat, FAR.lon, 215000, 1042000);
    db.prepare(
      `INSERT INTO event_detections (event_id, detection_id) VALUES ('evt_near', 'near'), ('evt_far', 'far')`,
    ).run();
    db.prepare(
      `INSERT INTO news_matches (id, event_id, url, title, source, match_score, created_at)
       VALUES ('m1', 'evt_near', 'https://vnexpress.net/near', 'near', 'vnexpress', 0.9, '2026-10-21T00:00:00Z'),
              ('m2', 'evt_far', 'https://vnexpress.net/far', 'far', 'vnexpress', 0.9, '2026-10-21T00:00:00Z')`,
    ).run();
    const store = new D1FireStore(sqliteD1(db));
    expect(await store.markBuiltUpDay("2026-10-21")).toMatchObject({ marked: 1, already: 0 });
    const read = new D1FireRead(sqliteD1(db));
    const history = await read.queryFires({
      start: "2026-09-01T00:00:00Z",
      end: "2026-10-22T00:00:00Z",
      bbox: null,
      limit: 20,
    });
    expect(history.map((fire) => fire.id)).toEqual(["far"]);
    const current = await read.queryFires({
      start: "2026-10-15T00:00:00Z",
      end: "2026-10-22T00:00:00Z",
      bbox: null,
      limit: 20,
    });
    expect(current.map((fire) => fire.id)).toEqual(["far"]);
    const detail = await read.getFire("far");
    expect(detail?.news.map((item) => item.url)).toEqual(["https://vnexpress.net/far"]);
    expect(await read.getFire("near")).toBeNull();
  });

  it("answers 404 without the token and 200 for a repeated empty day", async () => {
    const store = new D1FireStore(sqliteD1(new DatabaseSync(":memory:")));
    const url = "https://firetrace.orangecloud.vn/api/admin/builtup?day=2026-10-21";
    expect((await builtUpBackfillResponse(new Request(url, { method: "POST" }), store, undefined)).status).toBe(404);
    expect((await builtUpBackfillResponse(new Request(url, { method: "POST" }), store, "secret")).status).toBe(401);
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0009_filter_reason.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const ready = new D1FireStore(sqliteD1(db));
    const ok = await builtUpBackfillResponse(
      new Request(url, { method: "POST", headers: { authorization: "Bearer secret" } }),
      ready,
      "secret",
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ day: "2026-10-21", scanned: 0, marked: 0, already: 0 });
    const again = await builtUpBackfillResponse(
      new Request(url, { method: "POST", headers: { authorization: "Bearer secret" } }),
      ready,
      "secret",
    );
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ day: "2026-10-21", scanned: 0, marked: 0, already: 0 });
  });
});
