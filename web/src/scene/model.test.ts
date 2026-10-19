import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseFireScar } from "../parse.ts";
import { decodeDem, sampleDem, suppressSeaSpecks } from "./dem.ts";
import { fireDiscRadius, overviewDiscPixels, overviewRadiusForPixels, rawDiscRadii, separatedHeatRadius, shownDiscRadius } from "./heat.ts";
import { hotspotLabel, roundedCount } from "./hotspot-label.ts";
import { islandLabel, provinceAt, provinceFirePills } from "./labels.ts";
import type { ProvinceCollection } from "../map/adapter.ts";
import { STATIC_MAP_NOTE } from "../map/static-adapter.ts";
import { clusterSpots, convexHull, timeSeries } from "./events.ts";
import { easeInOutCubic, pointInRing, terrariumHeight, tileXY } from "./geo.ts";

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
  assert.equal(shownDiscRadius(12, 0), fireDiscRadius(12));
  assert.equal(shownDiscRadius(12, 9_000), 9_000);
  const apart = rawDiscRadii(
    [
      { lon: 106, lat: 16, intensity: 0.4 },
      { lon: 108, lat: 21, intensity: 0.4 },
    ],
    560,
  );
  assert.equal(apart[0], fireDiscRadius(0.4));
  assert.equal(apart[1], fireDiscRadius(0.4));
  const cluster = [
    { lon: 105.7, lat: 19.2, intensity: 1.2 },
    { lon: 105.71, lat: 19.21, intensity: 0.8 },
    { lon: 105.705, lat: 19.19, intensity: 2 },
  ];
  const stacked = rawDiscRadii(cluster, 667);
  const floor = overviewRadiusForPixels(10, 667);
  const drawn = stacked.filter((radius) => radius > 0);
  assert.equal(drawn.length, 1);
  assert.equal(drawn[0], floor);
  assert.ok(overviewDiscPixels(drawn[0] ?? 0, 667) >= 10);
  const separable = rawDiscRadii(
    [
      { lon: 107, lat: 16, intensity: 40 },
      { lon: 107.2, lat: 16, intensity: 40 },
    ],
    900,
  );
  assert.ok(separable[0] < fireDiscRadius(40), `separated ${separable[0]}`);
  assert.ok(overviewDiscPixels(separable[0], 900) >= 10);
  const week = JSON.parse(readFileSync(new URL("../../tests/fixtures/prod/7d.json", import.meta.url), "utf8")) as {
    rows: [number, number, number][];
  };
  const prod = rawDiscRadii(
    week.rows.map((row) => ({ lat: row[0], lon: row[1], intensity: row[2] ?? 0.4 })),
    667,
  );
  const weekFloor = overviewRadiusForPixels(10, 667);
  let unchanged = 0;
  let floored = 0;
  prod.forEach((radius, index) => {
    const row = week.rows[index];
    const natural = fireDiscRadius(row?.[2] ?? 0.4);
    if (radius <= 0) return;
    assert.ok(overviewDiscPixels(radius, 667) >= 10, `prod px ${overviewDiscPixels(radius, 667)}`);
    if (radius === natural) unchanged += 1;
    if (Math.abs(radius - weekFloor) < 1) floored += 1;
  });
  assert.ok(unchanged > 0, "isolated fires keep the intensity radius");
  assert.ok(floored > 0, "overlapping fires that cannot separate use the 10 px floor");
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
  const vi = hotspotLabel({ name: "Đà Nẵng", count: 860, lang: "vi" });
  const en = hotspotLabel({ name: "Da Nang", count: 860, lang: "en" });
  assert.equal(vi, "Đà Nẵng · 860 điểm nhiệt");
  assert.equal(en, "Da Nang · 860 hotspots");
  assert.equal(vi.includes("5576"), false);
  assert.equal(hotspotLabel({ name: "Da Nang", count: 1, lang: "en" }), "Da Nang · 1 hotspot");
  assert.equal(en.includes("độ nóng") || en.includes("heat"), false);
});

test("a fire pill is place, rounded count and time ago, in both languages", () => {
  const now = Date.parse("2026-10-19T09:00:00Z");
  const hour = 3_600_000;
  assert.equal(hotspotLabel({ name: "Nghệ An", count: 4, lang: "vi", latest: now - 3 * hour, now }), "Nghệ An · 4 điểm nhiệt · 3 giờ trước");
  assert.equal(hotspotLabel({ name: "Nghe An", count: 4, lang: "en", latest: now - 3 * hour, now }), "Nghe An · 4 hotspots · 3 hours ago");
  assert.equal(hotspotLabel({ name: "Sơn La", count: 5576, lang: "vi", latest: now - 20_000, now }), "Sơn La · 5.600 điểm nhiệt · vừa xong");
  assert.equal(hotspotLabel({ name: "Son La", count: 12_345, lang: "en", latest: now - 61_000, now }), "Son La · 12,000 hotspots · 1 minute ago");
  assert.equal(hotspotLabel({ name: "Gia Lai", count: 1.4, lang: "en", latest: now - 2 * 24 * hour, now }), "Gia Lai · 1 hotspot · 2 days ago");
  assert.equal(hotspotLabel({ name: "Gia Lai", count: 3, lang: "vi", latest: now - 400 * 24 * hour, now }), "Gia Lai · 3 điểm nhiệt · 1 năm trước");
  assert.equal(hotspotLabel({ name: "Gia Lai", count: 3, lang: "vi", latest: null, now }), "Gia Lai · 3 điểm nhiệt");
  assert.equal(hotspotLabel({ name: "Gia Lai", count: 3, lang: "en", latest: now + hour, now }), "Gia Lai · 3 hotspots · just now");
  assert.deepEqual([99, 104, 995, 1234, 98_765].map(roundedCount), [99, 100, 1000, 1200, 99_000]);
  for (const lang of ["vi", "en"] as const) {
    const text = hotspotLabel({ name: "Lào Cai", count: 2468, lang, latest: now - 5 * hour, now });
    assert.equal(/FRP|MW|VIIRS|MODIS|NOAA|Suomi|Terra|Aqua|confidence|độ chắc|\b[A-Z]{2,}\d*\b/.test(text), false, text);
  }
});

test("pills merge to one per province and keep the busiest", () => {
  const pills = provinceFirePills(
    [
      { lon: 108.1, lat: 12.6, count: 400, provinceCode: "33" },
      { lon: 108.4, lat: 12.9, count: 120, provinceCode: "33" },
      { lon: 108.2, lat: 16, count: 80, provinceCode: "48" },
      { lon: 106, lat: 21, count: 10, provinceCode: "01" },
      { lon: 105, lat: 20, count: 5, provinceCode: "02" },
    ],
    3,
  );
  assert.deepEqual(
    pills.map((pill) => pill.code),
    ["33", "48", "01"],
  );
  assert.equal(pills[0]?.count, 520);
  assert.equal(pills[0]?.lon, 108.1);
  assert.equal(hotspotLabel({ name: "Đắk Lắk", count: pills[0]?.count ?? 0, lang: "vi" }), "Đắk Lắk · 520 điểm nhiệt");
  assert.equal(pills[0]?.latest, null);
});

test("a pill keeps the newest detection time in its province", () => {
  const pills = provinceFirePills(
    [
      { lon: 105.1, lat: 19.1, provinceCode: "40", time: 1_000 },
      { lon: 105.2, lat: 19.2, provinceCode: "40", time: 5_000 },
      { lon: 105.3, lat: 19.3, provinceCode: "40", time: Number.NaN },
      { lon: 104, lat: 21, provinceCode: "14" },
    ],
    5,
  );
  assert.deepEqual(
    pills.map((pill) => [pill.code, pill.count, pill.latest]),
    [
      ["40", 3, 5_000],
      ["14", 1, null],
    ],
  );
});

test("island labels use the official full name and a short form", () => {
  assert.deepEqual(islandLabel("hoang-sa", "Hoàng Sa", "vi"), {
    short: "Hoàng Sa",
    full: "Đặc khu Hoàng Sa (TP Đà Nẵng)",
  });
  assert.deepEqual(islandLabel("truong-sa", "Trường Sa", "en"), {
    short: "Truong Sa",
    full: "Truong Sa Special Zone (Khanh Hoa)",
  });
  assert.equal(islandLabel("48", "Đà Nẵng", "vi"), null);
});

test("a cell just outside a border follows the outline, not the centroid", () => {
  const provinces = {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        id: "near",
        properties: { code: "near", name_vi: "Gần", name_en: "Near" },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [100, 16],
              [107, 15.5],
              [107, 16.5],
              [100, 16],
            ],
          ],
        },
      },
      {
        type: "Feature" as const,
        id: "far",
        properties: { code: "far", name_vi: "Xa", name_en: "Far" },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [108.2, 15.8],
              [108.6, 15.8],
              [108.6, 16.2],
              [108.2, 16.2],
              [108.2, 15.8],
            ],
          ],
        },
      },
    ],
  };
  assert.equal(provinceAt(provinces, 107.15, 16), "near");
  assert.equal(provinceAt(provinces, 103, 16.1), "near");
});

test("real province edges keep a point just outside the outline", () => {
  const parsed = JSON.parse(
    readFileSync(new URL("../../../pipeline/boundaries/vietnam_provinces_34.geojson", import.meta.url), "utf8"),
  ) as {
    features: {
      properties: { code: string };
      geometry: { type: string; coordinates: number[][][] | number[][][][] };
    }[];
  };
  const collection = { type: "FeatureCollection" as const, features: parsed.features };
  const covers = (geometry: { type: string; coordinates: number[][][] | number[][][][] }, lon: number, lat: number) => {
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
    return polygons.some((polygon) => {
      const ring = polygon[0];
      return ring ? pointInRing(lon, lat, ring) && !polygon.slice(1).some((hole) => pointInRing(lon, lat, hole)) : false;
    });
  };
  let checked = 0;
  let kept = 0;
  for (const feature of collection.features) {
    const code = feature.properties.code;
    const polygons = feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates as number[][][]]
      : (feature.geometry.coordinates as number[][][][]);
    for (const polygon of polygons) {
      const ring = polygon[0];
      if (!code || !ring || ring.length < 4) continue;
      const step = Math.max(1, Math.floor(ring.length / 8));
      for (let i = 0; i < ring.length - 1; i += step) {
        const a = ring[i];
        const b = ring[i + 1];
        if (!a || !b) continue;
        const dx = (b[0] ?? 0) - (a[0] ?? 0);
        const dy = (b[1] ?? 0) - (a[1] ?? 0);
        const len = Math.hypot(dx, dy) || 1;
        const mx = ((a[0] ?? 0) + (b[0] ?? 0)) / 2;
        const my = ((a[1] ?? 0) + (b[1] ?? 0)) / 2;
        const ox = (-dy / len) * 0.03;
        const oy = (dx / len) * 0.03;
        const candidates = [
          [mx + ox, my + oy],
          [mx - ox, my - oy],
        ];
        const point = candidates.find((pair) => !covers(feature.geometry, pair[0] ?? 0, pair[1] ?? 0));
        if (!point) continue;
        const lon = point[0] ?? 0;
        const lat = point[1] ?? 0;
        if (collection.features.some((other) => covers(other.geometry, lon, lat))) continue;
        checked += 1;
        if (provinceAt(collection as ProvinceCollection, lon, lat) === code) kept += 1;
      }
    }
  }
  assert.ok(checked >= 80, `sampled ${checked} edge points`);
  assert.ok(kept / checked >= 0.8, `edge survival ${kept}/${checked}`);
  assert.equal(provinceAt(collection as ProvinceCollection, 105.85, 21.03), "01");
  assert.equal(provinceAt(collection as ProvinceCollection, 109, 5), "");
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
