import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "./i18n.ts";
import { FWI_LEVELS, FWI_LEVEL_COLOR, cellRing, forecastCreditKey, parseFwi } from "./forecast.ts";

test("forecast copy warns that this is not an official warning", () => {
  assert.equal(copy.vi.forecastTitle, "Chỉ số mô hình FWI");
  assert.equal(copy.en.forecastTitle, "FWI model index");
  assert.equal(copy.vi.forecastLoading, "Đang tải chỉ số…");
  assert.equal(copy.en.forecastLoading, "Loading the index…");
  assert.equal(copy.vi.forecastError, "Chưa tải được chỉ số.");
  assert.equal(copy.en.forecastError, "Could not load the index.");
  assert.equal(copy.vi.forecastMissing, "Chưa có số liệu buổi trưa.");
  assert.equal(copy.en.forecastMissing, "Midday weather is not in yet.");
  assert.match(copy.vi.forecastDisclaimer, /không phải cảnh báo chính thức/);
  assert.match(copy.en.forecastDisclaimer, /not an official warning/i);
  assert.match(copy.vi.infoFwi, /không phải dự báo cháy rừng chính thức/);
  assert.match(copy.vi.infoFwi, /Cấp I/);
  assert.match(copy.en.infoFwi, /not Vietnam's official forest-fire forecast/);
  assert.match(copy.en.infoFwi, /still an estimate/);
  assert.equal(copy.vi.fwiLow, "Nhóm 1");
  assert.equal(copy.en.fwiExtreme, "Band 5");
  assert.doesNotMatch(`${copy.vi.fwiLow} ${copy.vi.fwiExtreme}`, /Cấp/);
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

import {peak72,type FwiDay} from "./forecast.ts";
test("72h uses the next three Vietnamese noons across year end and peaks per shared cell",()=>{
 const days:FwiDay[]=["2026-12-31","2027-01-01","2027-01-02"].map((day,i)=>({
   day,available:true,source:"ecmwf_ifs",spinUp:i===1,
   cells:[{lon:108,lat:14,fwi:[4,18,9][i],level:i===1?"very_high":"low"}]
 }));
 days[0].cells.push({lon:109,lat:14,fwi:30,level:"extreme"});
 const t=Date.parse("2026-12-31T04:59:59Z");
 assert.deepEqual(peak72(days,t).cells,[days[1].cells[0]]);
 assert.equal(peak72(days,t).spinUp,true);
 assert.deepEqual(peak72(days,t+1000).dates,["2027-01-01","2027-01-02","2027-01-03"]);
 assert.equal(peak72(days,t+1000).cells.length,0);
 days[1].source="era5";
 assert.equal(peak72(days,t).cells.length,0);
});
