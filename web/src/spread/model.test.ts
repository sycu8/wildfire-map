import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "../i18n.ts";
import { parseSpreadFeed } from "./feed.ts";
import { airKey, directionKey, gfsRunLabel, leadSentence, windKey, windMs } from "./format.ts";
import { headRateKmh, modelIndex, spreadShape } from "./model.ts";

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
