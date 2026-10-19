import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "../i18n.ts";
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
});
