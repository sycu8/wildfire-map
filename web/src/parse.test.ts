import assert from "node:assert/strict";
import test from "node:test";
import { GIBS_ACKNOWLEDGEMENT, sentinelAttribution } from "./attribution.ts";
import { resolveSatellite } from "./config.ts";
import { centroid, filterByCursor, parseFires, parseStats, rangeFor, splitProvinces, type FirePoint, type ProvinceFeature } from "./parse.ts";

test("sentinel attribution sentence", () => {
  assert.equal(sentinelAttribution("2026"), "Contains modified Copernicus Sentinel data 2026");
});

test("parse fires keeps valid rows only", () => {
  const fires = parseFires({
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
    rows: [
      [16.5, 112, 12, "nominal", "VIIRS", "2026-10-18T00:00:00Z", "HS"],
      ["nope", 1, 1, "low", "MODIS", "2026-10-18T00:00:00Z", "HN"],
    ],
  });
  assert.equal(fires.length, 1);
  assert.equal(fires[0].provinceCode, "HS");
  assert.equal(fires[0].frp, 12);
});

test("stats read totals and last_updated", () => {
  const stats = parseStats({
    last_updated: "2026-10-18T03:00:00Z",
    totals: { count: 4, frp: 20 },
    provinces: [{ province_code: "HN", count: 4, frp: 20 }],
  });
  assert.equal(stats.lastUpdated, "2026-10-18T03:00:00Z");
  assert.equal(stats.totalCount, 4);
  assert.equal(stats.provinces[0].code, "HN");
});

test("ranges are calendar days the API accepts", () => {
  const now = Date.parse("2026-10-18T12:00:00Z");
  const day = rangeFor("24h", now);
  assert.equal(day.from, "2026-10-17");
  assert.equal(day.to, "2026-10-18");
  assert.match(day.from, /^\d{4}-\d{2}-\d{2}$/);
  const year = rangeFor("1y", now);
  const span = (Date.parse(`${year.to}T00:00:00Z`) - Date.parse(`${year.from}T00:00:00Z`)) / 86_400_000;
  assert.ok(span <= 366 && span >= 364);
});

test("satellite defaults to GIBS and the mosaic keeps the Copernicus sentence", () => {
  assert.equal(resolveSatellite("").attribution, GIBS_ACKNOWLEDGEMENT);
  assert.equal(resolveSatellite("").maxZoom, 8);
  assert.equal(
    resolveSatellite("/tiles/sentinel/{z}/{x}/{y}.jpg", "2026").attribution,
    sentinelAttribution("2026"),
  );
});

test("cursor keeps fires up to the cut", () => {
  const from = Date.parse("2026-10-01T00:00:00Z");
  const to = Date.parse("2026-10-11T00:00:00Z");
  const fires: FirePoint[] = [
    fire("2026-10-02T00:00:00Z"),
    fire("2026-10-09T00:00:00Z"),
  ];
  const shown = filterByCursor(fires, from, to, 0.5);
  assert.deepEqual(shown.map((item) => item.time), ["2026-10-02T00:00:00Z"]);
});

test("Hoàng Sa is listed immediately before Trường Sa", () => {
  const provinces: ProvinceFeature[] = [
    { code: "HN", nameVi: "Hà Nội", nameEn: "Hanoi", geometry: { type: "Point", coordinates: [105.8, 21] } },
    { code: "TS", nameVi: "Trường Sa", nameEn: "Trường Sa", geometry: { type: "Point", coordinates: [114, 10] } },
    { code: "HS", nameVi: "Hoàng Sa", nameEn: "Hoàng Sa", geometry: { type: "Point", coordinates: [112, 16.5] } },
  ];
  const split = splitProvinces(provinces);
  assert.deepEqual(split.islands.map((item) => item.nameVi), ["Hoàng Sa", "Trường Sa"]);
  assert.deepEqual(split.main.map((item) => item.code), ["HN"]);
});

test("missing islands fall back to labelled places", () => {
  const split = splitProvinces([]);
  assert.equal(split.islands[0].nameVi, "Hoàng Sa");
  assert.equal(split.islands[1].nameVi, "Trường Sa");
  const [lon, lat] = centroid(split.islands[1].geometry);
  assert.ok(lon > 113 && lon < 116);
  assert.ok(lat > 8 && lat < 12);
});

function fire(time: string): FirePoint {
  return { lat: 16, lon: 108, frp: 1, confidence: "nominal", satellite: "VIIRS", time, provinceCode: "DN" };
}
