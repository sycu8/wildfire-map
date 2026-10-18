import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseFireScar } from "../parse.ts";
import { decodeDem, sampleDem, suppressSeaSpecks } from "./dem.ts";
import { fireDiscRadius, overviewDiscPixels, separatedHeatRadius } from "./heat.ts";
import { hotspotLabel, provinceAt } from "./labels.ts";
import { STATIC_MAP_NOTE } from "../map/static-adapter.ts";
import { clusterSpots, convexHull, timeSeries } from "./events.ts";
import { easeInOutCubic, terrariumHeight, tileXY } from "./geo.ts";

test("terrarium height decodes the Mapzen offset", () => {
  assert.equal(terrariumHeight(128, 0, 0), 0);
  assert.equal(terrariumHeight(128, 10, 0), 10);
  assert.ok(terrariumHeight(140, 0, 0) > 3000);
});

test("camera ease is slow at both ends", () => {
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(1), 1);
  assert.ok(easeInOutCubic(0.25) < 0.25);
  assert.ok(easeInOutCubic(0.75) > 0.75);
});

test("vietnam overview tiles stay inside the country", () => {
  const hanoi = tileXY(105.85, 21.03, 6);
  assert.equal(hanoi.x, 50);
  assert.equal(hanoi.y, 28);
});

test("nearby detections in one province become one fire", () => {
  const now = Date.parse("2024-03-01T00:00:00Z");
  const events = clusterSpots([
    { lon: 108.1, lat: 14.2, frp: 10, time: now, provinceCode: "GL" },
    { lon: 108.2, lat: 14.25, frp: 40, time: now + 86_400_000, provinceCode: "GL" },
    { lon: 105.8, lat: 21.0, frp: 5, time: now, provinceCode: "HN" },
  ]);
  assert.equal(events.length, 2);
  assert.equal(events.find((event) => event.provinceCode === "GL")?.spots.length, 2);
});

test("hull keeps every corner", () => {
  const ring = convexHull([
    { lon: 0, lat: 0 },
    { lon: 1, lat: 0 },
    { lon: 1, lat: 1 },
    { lon: 0, lat: 1 },
    { lon: 0.5, lat: 0.5 },
  ]);
  assert.equal(ring[0][0], ring[ring.length - 1][0]);
  assert.equal(ring.length, 5);
});

test("series grows as later spots are included", () => {
  const from = Date.parse("2024-03-01T00:00:00Z");
  const to = from + 4 * 86_400_000;
  const series = timeSeries(
    [
      { lon: 108, lat: 14, frp: 10, time: from + 86_400_000, provinceCode: "GL" },
      { lon: 108.1, lat: 14.1, frp: 30, time: from + 3 * 86_400_000, provinceCode: "GL" },
    ],
    from,
    to,
    () => 1200,
  );
  assert.equal(series[0].hotspots, 0);
  assert.equal(series[series.length - 1].hotspots, 2);
  assert.equal(series[series.length - 1].frp, 40);
  assert.equal(series[series.length - 1].elev, 1200);
});

test("baked terrarium grid has mountains and a low delta", () => {
  const grid = decodeDem(readFileSync(new URL("../../public/dem/vietnam.bin", import.meta.url)));
  const fansipan = sampleDem(grid, 103.78, 22.3);
  const delta = sampleDem(grid, 105.7, 10.2);
  assert.ok(fansipan > 800, `fansipan ${fansipan}`);
  assert.ok(delta < 80, `delta ${delta}`);
});

test("open-sea speckle east of the mainland is dropped", () => {
  const grid = decodeDem(readFileSync(new URL("../../public/dem/vietnam.bin", import.meta.url)));
  const before = sampleDem(grid, 114.4, 10.75);
  assert.ok(before > 0 && before < 80);
  suppressSeaSpecks(grid);
  assert.equal(sampleDem(grid, 114.4, 10.75), 0);
  assert.ok(sampleDem(grid, 103.78, 22.3) > 800);
});

test("a year of quarter-degree heat cells stay separate", () => {
  const spots = [];
  for (let i = 0; i < 420; i += 1) {
    spots.push({ lon: 102.125 + (i % 21) * 0.25, lat: 8.125 + Math.floor(i / 21) * 0.25 });
  }
  const radius = separatedHeatRadius(spots);
  const spacing = 0.25 * 111_320;
  assert.ok(radius * 2 < spacing * 0.92, `diameter ${radius * 2} spacing ${spacing}`);
});

test("raw fire discs stay visible at the overview", () => {
  const quiet = fireDiscRadius(0.4);
  const hot = fireDiscRadius(12);
  assert.ok(quiet >= 10_000 && quiet <= 14_000, `quiet ${quiet}`);
  assert.ok(hot > quiet && hot <= 36_000, `hot ${hot}`);
  // Map height left under the header: a 390×844 phone and a 1366×768 desktop.
  assert.ok(overviewDiscPixels(quiet, 560) >= 6, `phone ${overviewDiscPixels(quiet, 560)}`);
  assert.ok(overviewDiscPixels(quiet, 450) >= 6, `desktop ${overviewDiscPixels(quiet, 450)}`);
  const close = [
    { lon: 108, lat: 16 },
    { lon: 108.002, lat: 16 },
    { lon: 106, lat: 21 },
  ];
  assert.equal(fireDiscRadius(1), fireDiscRadius(1));
  assert.ok(separatedHeatRadius(close) <= 1_200);
  assert.ok(fireDiscRadius(1) >= 10_000);
});

test("a year pill names the province and counts fires", () => {
  const provinces = {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        id: "48",
        properties: { code: "48", name_vi: "Đà Nẵng", name_en: "Da Nang" },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [108, 15],
              [109, 15],
              [109, 16.5],
              [108, 16.5],
              [108, 15],
            ],
          ],
        },
      },
    ],
  };
  assert.equal(provinceAt(provinces, 108.4, 16), "48");
  const vi = hotspotLabel({ year: true, name: "Đà Nẵng", heat: 5576, count: 860, lang: "vi" });
  const en = hotspotLabel({ year: true, name: "Da Nang", heat: 5576, count: 860, lang: "en" });
  assert.equal(vi, "Đà Nẵng · 860 điểm");
  assert.equal(en, "Da Nang · 860 points");
  assert.equal(vi.includes("5576"), false);
  assert.equal(hotspotLabel({ year: false, name: "Đà Nẵng", heat: 12, count: 1, lang: "vi" }), "Đà Nẵng · 12 độ nóng");
  assert.equal(hotspotLabel({ year: false, name: "Da Nang", heat: 12, count: 1, lang: "en" }), "Da Nang · 12 heat");
});

test("static fallback names the missing 3D map in both languages", () => {
  assert.equal(
    STATIC_MAP_NOTE,
    "Không hỗ trợ bản đồ 3D trên thiết bị này / 3D map isn't supported on this device",
  );
});

test("fire detail accepts a polygon ring", () => {
  const ring = parseFireScar({
    type: "Polygon",
    coordinates: [
      [
        [108, 14],
        [108.2, 14],
        [108.1, 14.2],
        [108, 14],
      ],
    ],
  });
  assert.equal(ring?.length, 4);
  assert.equal(parseFireScar({ ok: true }), null);
});
