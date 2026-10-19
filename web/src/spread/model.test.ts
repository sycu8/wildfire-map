import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "../i18n.ts";
import { parseSpreadFeed } from "./feed.ts";
import { airKey, directionKey, gfsRunLabel, leadSentence, mapLabel, windKey, windMs } from "./format.ts";
import { headRateKmh, modelIndex, spreadShape } from "./model.ts";
import { clippedConeMetres, convexSpread, groundPixelsPerKm, placeCaption, projectEllipse, projectLonLat } from "./screen.ts";

test("the head moves downwind and a longer time reaches farther", () => {
  const sample = { tempC: 32, rhPct: 40, windKmh: 20, windFromDeg: 0 };
  const six = spreadShape({ lon: 108, lat: 16 }, sample, 6);
  const day = spreadShape({ lon: 108, lat: 16 }, sample, 24);
  assert.equal(six.headingDeg, 180);
  assert.ok(six.head[1] < 16);
  assert.ok(day.headKm > six.headKm * 3);
  assert.deepEqual(six.ring[0], six.ring.at(-1));
});

test("drier hotter wind raises the model index and the rate", () => {
  const calm = { tempC: 18, rhPct: 90, windKmh: 4, windFromDeg: 90 };
  const harsh = { tempC: 36, rhPct: 25, windKmh: 32, windFromDeg: 90 };
  assert.ok(modelIndex(harsh) > modelIndex(calm));
  assert.ok(headRateKmh(harsh) > headRateKmh(calm));
  const west = spreadShape({ lon: 108, lat: 16 }, { ...harsh, windFromDeg: 90 }, 12);
  assert.ok(west.head[0] < 108);
});

test("spread copy is plain in both languages and does not say FWI", () => {
  const keys = [
    "layerSpread",
    "spreadEstimate",
    "spreadDemo",
    "infoSpread",
    "spreadIndex",
    "spreadLead",
    "infoIndex",
  ] as const;
  for (const key of keys) {
    assert.equal(typeof copy.vi[key], "string");
    assert.equal(typeof copy.en[key], "string");
    assert.doesNotMatch(copy.vi[key], /fwi|open-meteo|113|115/i);
    assert.doesNotMatch(copy.en[key], /fwi|open-meteo|113|115/i);
  }
  assert.match(copy.vi.spreadEstimate, /ước tính từ mô hình/);
  assert.match(copy.en.spreadEstimate, /model estimate/i);
  assert.match(copy.vi.infoSpread, /elip/);
  assert.match(copy.en.infoSpread, /ellipse/);
  assert.doesNotMatch(copy.vi.infoSpread, /mũi tên|dài hơn/);
  assert.doesNotMatch(copy.en.infoSpread, /arrow|drawn longer/i);
  assert.match(copy.vi.spreadCredit, /NOAA/);
  assert.match(copy.en.spreadCredit, /NOAA/);
  assert.equal(mapLabel(true, copy.vi.spreadDemo, copy.vi.spreadEstimate), "Mô phỏng · ước tính từ mô hình");
  assert.equal(mapLabel(false, copy.en.spreadDemo, copy.en.spreadEstimate), "model estimate");
  assert.match(copy.vi.infoIndex, /chỉ số mô hình/i);
  assert.match(copy.vi.spreadLead, /ước tính từ mô hình/);
  assert.match(copy.en.spreadLead, /model estimate/i);
});

test("the public sentence uses a compass point and rounded kilometres", () => {
  assert.equal(directionKey(45), "spreadNorthEast");
  assert.equal(windKey(40), "spreadWindStrong");
  assert.equal(airKey(25), "spreadAirDry");
  const lead = leadSentence(copy.vi, copy.vi.spreadNorthEast, 12.4, 12);
  assert.equal(lead, "Có thể lan về hướng Đông Bắc khoảng 12 km trong 12 giờ tới (ước tính từ mô hình)");
  assert.equal(
    leadSentence(copy.en, copy.en.spreadNorthEast, 12.4, 12),
    "May spread about 12 km to the north-east in the next 12 hours (model estimate)",
  );
  assert.match(leadSentence(copy.vi, copy.vi.spreadEast, 0.2, 6), /chưa tới 1 km/);
  assert.doesNotMatch(lead, /°|m\/s|%|GFS/);
  assert.equal(windMs(18), "5.0 m/s");
  assert.equal(gfsRunLabel("20261019T06Z", copy.vi.spreadRunNone), "2026-10-19 06:00 UTC");
  assert.equal(gfsRunLabel(null, copy.vi.spreadRunNone), "Chưa có lần chạy nào được lưu.");
  const feed = parseSpreadFeed({
    mode: "cache",
    run: "20261019T06Z",
    cells: [{ lat: 16, lon: 108, temp_c: 30, rh_pct: 40, wind_kmh: 18, wind_from_deg: 270, model_index: 55 }],
  });
  assert.equal(feed.run, "20261019T06Z");
  assert.equal(parseSpreadFeed({ mode: "simulation", cells: [] }).run, null);
});

test("an ellipse stays true to kilometres on a phone and on a desktop", () => {
  const phone = { lon: 107.6, lat: 15.8, zoom: 4.62, bearing: -16, pitch: 0, width: 390, height: 844 };
  const desktop = { lon: 107.6, lat: 15.8, zoom: 4.62, bearing: -16, pitch: 58, width: 1366, height: 768 };
  const weather = { tempC: 32, rhPct: 40, windKmh: 20, windFromDeg: 90 };
  const shape = spreadShape({ lon: 108, lat: 16 }, weather, 12);
  for (const camera of [phone, desktop]) {
    const ring = projectEllipse(shape.ring, 0, camera, 0, shape.headKm);
    assert.ok(ring);
    const xs = ring.map((point) => point.x);
    const ys = ring.map((point) => point.y);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const expected = shape.headKm * 2 * groundPixelsPerKm(camera.zoom, camera.height);
    assert.ok(span < camera.width * 0.45, `span ${span} covers ${camera.width}`);
    assert.ok(span < Math.max(64, expected * 5));
    assert.ok(span > 1);
  }
  const ngheAn = { lon: 104.88, lat: 19.22, zoom: 9, bearing: -18, pitch: 0, width: 390, height: 844 };
  const shapeClose = spreadShape({ lon: 104.95, lat: 19.15 }, weather, 12);
  const cone = convexSpread(
    104.95,
    19.15,
    shapeClose.headingDeg,
    shapeClose.headKm,
    shapeClose.backKm,
    shapeClose.flankKm,
    0,
    ngheAn,
    0,
  );
  assert.ok(cone);
  assert.ok(isConvex(cone));
  const box = bounds(cone);
  assert.ok(box.width <= 390 && box.height <= 844, `cone ${box.width}x${box.height}`);
  assert.ok(box.width < 390 * 0.45, `cone covers the phone (${box.width})`);
  const wide = convexSpread(104.95, 19.15, 90, 80, 20, 12, 0, ngheAn, 0);
  assert.ok(wide);
  const wideBox = bounds(wide);
  assert.ok(wideBox.width <= 390 && wideBox.height <= 844);

  const blocked = placeCaption(
    { width: 390, height: 844 },
    { x: 300, y: 24 },
    [{ x: 270, y: 8, width: 112, height: 48 }],
    { width: 230, height: 18 },
  );
  assert.ok(blocked);
  assert.equal(overlaps(blocked, { x: 270, y: 8, width: 112, height: 48 }), false);
  assert.ok(blocked.x >= 8 && blocked.y >= 8);
  assert.ok(blocked.x + blocked.width <= 382);
  assert.ok(blocked.y + blocked.height <= 836);
  assert.equal(clippedConeMetres(40_000), 6_000);
  assert.equal(clippedConeMetres(2_400), 2_400);
  assert.equal(clippedConeMetres(20), null);

  const close = { ...phone, zoom: 9 };
  const origin = projectLonLat(108, 16, 0, close, 0);
  const east = projectLonLat(108 + 10 / (111.32 * Math.cos((16 * Math.PI) / 180)), 16, 0, close, 0);
  assert.ok(origin && east);
  const pixels = Math.hypot(east.x - origin.x, east.y - origin.y);
  const perKm = groundPixelsPerKm(close.zoom, close.height);
  assert.ok(pixels > perKm * 6 && pixels < perKm * 14, `10 km is ${pixels}px, scale ${perKm}`);
});

function bounds(points: { x: number; y: number }[]): { width: number; height: number } {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

function isConvex(points: { x: number; y: number }[]): boolean {
  let sign = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const c = points[(i + 2) % points.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) continue;
    const next = Math.sign(cross);
    if (sign && next !== sign) return false;
    sign = next;
  }
  return sign !== 0;
}

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
