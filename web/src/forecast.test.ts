import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "./i18n.ts";
import { FWI_LEVELS, FWI_LEVEL_COLOR, cellRing, forecastCreditKey, parseFwi } from "./forecast.ts";

test("forecast copy warns that this is not an official warning", () => {
  assert.match(copy.vi.forecastDisclaimer, /không phải cảnh báo chính thức/);
  assert.match(copy.en.forecastDisclaimer, /not an official warning/i);
  assert.match(copy.vi.infoFwi, /Canada/);
  assert.match(copy.en.infoFwi, /still an estimate/);
});

test("parse keeps a week of cells and ignores a bad class", () => {
  const payload = parseFwi({
    status: "ok",
    cell_cols: ["lon", "lat", "fwi", "class"],
    days: [
      {
        day: "2026-10-18",
        available: true,
        spin_up: false,
        source: "ecmwf_ifs",
        cells: [
          [108, 16, 12.2, "high"],
          [108, 16, 4, "nope"],
        ],
      },
      { day: "2026-10-19", available: false, cells: [] },
    ],
  });
  assert.ok(payload);
  assert.equal(payload.days[0].cells.length, 1);
  assert.equal(payload.days[0].cells[0].level, "high");
  assert.equal(payload.days[1].available, false);
  assert.equal(forecastCreditKey("ecmwf_aifs"), "forecastCreditEcmwf");
  assert.equal(forecastCreditKey("era5"), "forecastCreditEra5");
  assert.equal(FWI_LEVELS.length, 5);
  assert.equal(FWI_LEVEL_COLOR.extreme, "#6b1d3a");
  const ring = cellRing(108, 16);
  assert.equal(ring[0][0], 107.875);
  assert.equal(ring[2][1], 16.125);
});

test("a missing forecast body does not throw", () => {
  assert.equal(parseFwi(null), null);
  assert.equal(parseFwi({ status: "nope" }), null);
});
