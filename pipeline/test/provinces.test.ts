import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  PROVINCE_CATALOG,
  assignProvinceCodes,
  provinceCodeAt,
  provinceIndexFromGeoJson,
  PROVINCE_FIRE_COUNTS_NOTE,
  PROVINCE_FIRE_COUNT_RULE,
  provincesWithFires,
  type ProvinceCatalogEntry,
} from "../src/admin/provinces.ts";
import { validityOf } from "../src/admin/repair.ts";
import { buildBackfill } from "../src/backfill.ts";
import type { Detection, FireEvent } from "../src/types.ts";
import { MemoryFireStore } from "../src/store/memory.ts";
import { detection, fixturePath, readFixture } from "./helpers.ts";

function square(entry: ProvinceCatalogEntry, west: number, south: number, east: number, north: number, hole = false) {
  const outer: [number, number][] = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ];
  const rings = [outer];
  if (hole) {
    const midLon = (west + east) / 2;
    const midLat = (south + north) / 2;
    rings.push([
      [midLon - 0.1, midLat - 0.1],
      [midLon + 0.1, midLat - 0.1],
      [midLon + 0.1, midLat + 0.1],
      [midLon - 0.1, midLat + 0.1],
      [midLon - 0.1, midLat - 0.1],
    ]);
  }
  return {
    type: "Feature",
    properties: {
      code: entry.code,
      name_vi: entry.name_vi,
      name_en: entry.name_en,
      old_provinces: [...entry.old_provinces],
    },
    geometry: { type: "Polygon", coordinates: rings },
  };
}

describe("province point in polygon", () => {
  const catalog = new Map(PROVINCE_CATALOG.map((entry) => [entry.code, entry]));
  const daNang = catalog.get("48");
  const khanhHoa = catalog.get("56");
  const haNoi = catalog.get("01");
  if (!daNang || !khanhHoa || !haNoi) throw new Error("catalog missing a test province");
  const features = [
    square(daNang, 108, 15.5, 109, 16.5),
    square(khanhHoa, 111.5, 8.4, 112.2, 8.9),
    square(haNoi, 105.5, 20.7, 106.2, 21.4, true),
  ];
  for (const entry of PROVINCE_CATALOG) {
    if (features.some((feature) => feature.properties.code === entry.code)) continue;
    features.push(square(entry, 0, 0, 0.01, 0.01));
  }
  const index = provinceIndexFromGeoJson({ type: "FeatureCollection", features });

  it("assigns Đà Nẵng, Khánh Hòa, and a hole, and leaves open water null", () => {
    expect(provinceCodeAt(index, 108.2, 16.0)).toBe("48");
    expect(provinceCodeAt(index, 111.9, 8.6)).toBe("56");
    expect(provinceCodeAt(index, 105.6, 20.8)).toBe("01");
    expect(provinceCodeAt(index, 105.85, 21.05)).toBeNull();
    expect(provinceCodeAt(index, 112.0, 16.5)).toBeNull();
  });

  it("gives an event the majority province and breaks a tie with the centroid", () => {
    const a = detection({ id: "a", lat: 16, lon: 108.2, acq_datetime_utc: "2024-03-01T00:00:00Z" });
    const b = detection({ id: "b", lat: 16.1, lon: 108.3, acq_datetime_utc: "2024-03-01T01:00:00Z" });
    const c = detection({ id: "c", lat: 8.6, lon: 111.9, acq_datetime_utc: "2024-03-01T02:00:00Z" });
    const event = {
      id: "evt_test",
      start: a.acq_datetime_utc,
      end: c.acq_datetime_utc,
      centroid: { lat: 16.05, lon: 108.25 },
      bbox: { west: 108.2, south: 8.6, east: 111.9, north: 16.1 },
      detection_count: 3,
      max_frp: 1,
      sum_frp: 3,
      est_area_ha: 1,
      province: null,
      detection_ids: ["a", "b", "c"],
      cluster_eps_km: 1.5,
      cluster_eps_hours: 36,
    } satisfies FireEvent;
    assignProvinceCodes([a, b, c], [event], index);
    expect(a.province).toBe("48");
    expect(c.province).toBe("56");
    expect(event.province).toBe("48");

    const tieA = detection({ id: "ta", lat: 16, lon: 108.2, acq_datetime_utc: "2024-03-01T00:00:00Z" });
    const tieB = detection({ id: "tb", lat: 8.6, lon: 111.9, acq_datetime_utc: "2024-03-01T01:00:00Z" });
    const tied = { ...event, id: "evt_tie", centroid: { lat: 8.6, lon: 111.9 }, detection_ids: ["ta", "tb"] };
    assignProvinceCodes([tieA, tieB], [tied], index);
    expect(tied.province).toBe("56");
  });

  it("counts only WorldCover tree cover and mangrove", () => {
    expect(PROVINCE_FIRE_COUNT_RULE).toContain("10");
    expect(PROVINCE_FIRE_COUNT_RULE).toContain("95");
    expect(PROVINCE_FIRE_COUNTS_NOTE).toContain("newest acquisition date");
    expect(PROVINCE_FIRE_COUNTS_NOTE).toContain("not a live query of D1");
    const forest = detection({
      id: "forest",
      lat: 16,
      lon: 108.2,
      acq_datetime_utc: "2024-03-01T00:00:00Z",
      landcover_class: 10,
    });
    const mangrove = detection({
      id: "mangrove",
      lat: 8.65,
      lon: 111.95,
      acq_datetime_utc: "2024-03-01T03:00:00Z",
      landcover_class: 95,
    });
    const field = detection({
      id: "field",
      lat: 16.1,
      lon: 108.3,
      acq_datetime_utc: "2024-03-01T01:00:00Z",
      landcover_class: 40,
    });
    const grass = detection({
      id: "grass",
      lat: 16.2,
      lon: 108.4,
      acq_datetime_utc: "2024-03-01T01:30:00Z",
      landcover_class: 30,
    });
    const unknown = detection({
      id: "unknown",
      lat: 8.6,
      lon: 111.9,
      acq_datetime_utc: "2024-03-01T02:00:00Z",
      landcover_class: null,
    });
    const events: FireEvent[] = [
      {
        id: "evt_forest",
        start: forest.acq_datetime_utc,
        end: forest.acq_datetime_utc,
        centroid: { lat: 16, lon: 108.2 },
        bbox: { west: 108.2, south: 16, east: 108.2, north: 16 },
        detection_count: 1,
        max_frp: 1,
        sum_frp: 1,
        est_area_ha: 1,
        province: null,
        detection_ids: ["forest"],
        cluster_eps_km: 1.5,
        cluster_eps_hours: 36,
      },
      {
        id: "evt_field",
        start: field.acq_datetime_utc,
        end: field.acq_datetime_utc,
        centroid: { lat: 16.1, lon: 108.3 },
        bbox: { west: 108.3, south: 16.1, east: 108.3, north: 16.1 },
        detection_count: 1,
        max_frp: 1,
        sum_frp: 1,
        est_area_ha: 1,
        province: null,
        detection_ids: ["field"],
        cluster_eps_km: 1.5,
        cluster_eps_hours: 36,
      },
    ];
    events.push({
      id: "evt_mangrove",
      start: mangrove.acq_datetime_utc,
      end: mangrove.acq_datetime_utc,
      centroid: { lat: 8.65, lon: 111.95 },
      bbox: { west: 111.95, south: 8.65, east: 111.95, north: 8.65 },
      detection_count: 1,
      max_frp: 1,
      sum_frp: 1,
      est_area_ha: 1,
      province: null,
      detection_ids: ["mangrove"],
      cluster_eps_km: 1.5,
      cluster_eps_hours: 36,
    });
    const rows = [forest, mangrove, field, grass, unknown];
    assignProvinceCodes(rows, events, index);
    const counts = provincesWithFires(index, rows, events);
    expect(counts.map((row) => row.code)).toEqual(["48", "56"]);
    expect(counts[0]).toMatchObject({
      name_vi: "Đà Nẵng",
      name_en: "Da Nang",
      old_provinces: ["Đà Nẵng", "Quảng Nam"],
      detection_count: 1,
      event_count: 1,
    });
    expect(counts[1]).toMatchObject({ code: "56", detection_count: 1, event_count: 1 });
  });
});

describe("committed province boundaries", () => {
  const geojson = JSON.parse(readFixture("boundaries/vietnam_provinces_34.geojson")) as unknown;
  const index = provinceIndexFromGeoJson(geojson);

  it("has the 34 July 2025 units plus Hoàng Sa and Trường Sa as their own areas", () => {
    expect(index.provinces).toHaveLength(36);
    expect(provinceCodeAt(index, 105.854, 21.028)).toBe("01");
    expect(provinceCodeAt(index, 108.202, 16.067)).toBe("48");
    expect(provinceCodeAt(index, 112.3086, 16.8352)).toBe("hoang-sa");
    expect(provinceCodeAt(index, 111.6116, 16.4729)).toBe("hoang-sa");
    expect(provinceCodeAt(index, 111.92, 8.646)).toBe("truong-sa");
    expect(provinceCodeAt(index, 114.655, 8.857)).toBe("truong-sa");
    expect(provinceCodeAt(index, 106.698, 10.776)).toBe("79");
    expect(provinceCodeAt(index, 112, 16.5)).toBeNull();
    expect(provinceCodeAt(index, 113, 10)).toBeNull();
    const daNang = index.provinces.find((province) => province.code === "48");
    const khanhHoa = index.provinces.find((province) => province.code === "56");
    const hoangSa = index.provinces.find((province) => province.code === "hoang-sa");
    const truongSa = index.provinces.find((province) => province.code === "truong-sa");
    const caoBang = index.provinces.find((province) => province.code === "04");
    expect(daNang?.archipelago).toBeNull();
    expect(daNang?.east).toBeLessThan(110);
    expect(daNang?.old_provinces).toEqual(["Đà Nẵng", "Quảng Nam"]);
    expect(khanhHoa?.archipelago).toBeNull();
    expect(khanhHoa?.east).toBeLessThan(110.5);
    expect(khanhHoa?.old_provinces).toEqual(["Ninh Thuận", "Khánh Hòa"]);
    expect(hoangSa).toMatchObject({ parent_id: "48", archipelago: "Hoàng Sa" });
    expect(truongSa).toMatchObject({ parent_id: "56", archipelago: "Trường Sa" });
    expect(caoBang?.old_provinces).toEqual([]);
    expect(new TextEncoder().encode(readFixture("boundaries/vietnam_provinces_34.geojson")).byteLength).toBeLessThan(1_500_000);
  });

  it("assigns the offshore islands a land-mask clip would drop", () => {
    const islands = [
      ["Lý Sơn", 109.117, 15.383, "51"],
      ["Bạch Long Vĩ", 107.733, 20.133, "31"],
      ["Cồn Cỏ", 107.34, 17.16, "44"],
      ["Thổ Chu", 103.467, 9.3, "91"],
      ["Nam Du", 104.367, 9.683, "91"],
      ["Hòn Khoai", 104.833, 8.433, "96"],
      ["Cù Lao Chàm", 108.517, 15.95, "48"],
      ["Hòn Mê", 105.917, 19.367, "38"],
    ] as const;
    for (const [name, lon, lat, code] of islands) {
      expect(provinceCodeAt(index, lon, lat), name).toBe(code);
    }
  });

  it("repairs every unit to a valid multipolygon, including Đà Nẵng and Khánh Hòa", () => {
    const collection = JSON.parse(readFixture("boundaries/vietnam_provinces_34.geojson")) as {
      features: { properties: { code: string }; geometry: { type: string; coordinates: unknown } }[];
    };
    expect(collection.features).toHaveLength(36);
    const invalid = collection.features.flatMap((feature) => {
      const result = validityOf(feature.geometry);
      return result.valid ? [] : [`${feature.properties.code} ${result.reason}`];
    });
    expect(invalid).toEqual([]);
    const fires = JSON.parse(readFixture("boundaries/provinces_with_fires.geojson")) as {
      vn_wildfire: { licence: string; attribution: string; public_fires_url: string; as_of: string; counts: string; counts_note: string };
    };
    expect(fires.vn_wildfire.licence).toBe("ODbL-1.0");
    expect(fires.vn_wildfire.attribution).toContain("OpenStreetMap");
    expect(fires.vn_wildfire.public_fires_url).toBe("https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson");
    expect(fires.vn_wildfire.as_of).toBe("2025-12-31T00:00:00.000Z");
    expect(fires.vn_wildfire.counts).toBe("snapshot");
    expect(fires.vn_wildfire.counts_note).toContain("newest acquisition date");
    expect(fires.vn_wildfire.counts_note).toContain("not a live query of D1");
    const naturalEarth = JSON.parse(readFixture("boundaries/natural-earth.json")) as {
      datasets: { name: string; version: string; url: string; sha256: string }[];
    };
    expect(naturalEarth.datasets.map((dataset) => dataset.name)).toEqual(["ne_10m_land", "ne_10m_minor_islands"]);
    for (const dataset of naturalEarth.datasets) {
      expect(dataset.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(dataset.url).toMatch(/^https:\/\/naciscdn\.org\/naturalearth\/10m\/physical\/.+\.zip$/);
      expect(dataset.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });
});

describe("backfill province SQL", () => {
  it("writes the province code onto detections and the majority event", () => {
    const geojson = JSON.parse(readFixture("boundaries/vietnam_provinces_34.geojson")) as unknown;
    const index = provinceIndexFromGeoJson(geojson);
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const built = buildBackfill(
      names.map((name) => ({ name, text: readFixture(name) })),
      { ingestedAt: "2026-10-18T00:00:00.000Z", provinces: index },
    );
    const withProvince = built.detections.filter((row: Detection) => row.province);
    expect(withProvince.length).toBeGreaterThan(0);
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
    db.exec(readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8"));
    const order = built.files.find((file) => file.relativePath === "sql/order.txt");
    const paths = order!.contents
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"));
    for (const path of paths) db.exec(built.files.find((file) => file.relativePath === path)!.contents);
    const coded = db.prepare("SELECT COUNT(*) AS n FROM detections WHERE province IS NOT NULL").get() as { n: number };
    expect(coded.n).toBe(withProvince.length);
    const again = db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number };
    for (const path of paths.filter((item) => item.startsWith("sql/detections"))) {
      db.exec(built.files.find((file) => file.relativePath === path)!.contents);
    }
    const after = db.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number };
    expect(after.n).toBe(again.n);
  });
});

describe("cron keeps a province the backfill already stored", () => {
  it("does not clear province when the replacement event has none", async () => {
    const store = new MemoryFireStore();
    const row = detection({ id: "a", lat: 16, lon: 108, acq_datetime_utc: "2024-03-01T00:00:00Z", province: "48" });
    await store.upsertDetections([row], "2026-10-18T00:00:00.000Z");
    await store.replaceEvents({
      events: [
        {
          id: "evt_keep",
          start: row.acq_datetime_utc,
          end: row.acq_datetime_utc,
          centroid: { lat: 16, lon: 108 },
          bbox: { west: 108, south: 16, east: 108, north: 16 },
          detection_count: 1,
          max_frp: 1,
          sum_frp: 1,
          est_area_ha: 1,
          province: "48",
          detection_ids: [row.id],
          cluster_eps_km: 1.5,
          cluster_eps_hours: 36,
        },
      ],
      daily: [],
      touchedEventIds: [],
      retiredEventIds: [],
      updatedAt: "2026-10-18T00:00:00.000Z",
    });
    await store.replaceEvents({
      events: [
        {
          id: "evt_keep",
          start: row.acq_datetime_utc,
          end: row.acq_datetime_utc,
          centroid: { lat: 16, lon: 108 },
          bbox: { west: 108, south: 16, east: 108, north: 16 },
          detection_count: 1,
          max_frp: 1,
          sum_frp: 1,
          est_area_ha: 1,
          province: null,
          detection_ids: [row.id],
          cluster_eps_km: 1.5,
          cluster_eps_hours: 36,
        },
      ],
      daily: [],
      touchedEventIds: ["evt_keep"],
      retiredEventIds: [],
      updatedAt: "2026-10-18T03:00:00.000Z",
    });
    expect(store.events.get("evt_keep")?.province).toBe("48");
  });
});
