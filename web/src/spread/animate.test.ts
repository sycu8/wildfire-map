import assert from "node:assert/strict";
import test from "node:test";
import { spreadFronts } from "./animate.ts";
import { publishSpread, type SpreadSnapshot } from "./state.ts";

const hour = 3_600_000;

function snapshot(overrides: Partial<SpreadSnapshot> = {}): SpreadSnapshot {
  return {
    enabled: true,
    lang: "vi",
    horizonHours: 12,
    cursor: 1,
    fromMs: 0,
    toMs: 24 * hour,
    selected: null,
    cells: [],
    live: false,
    run: null,
    label: "mô phỏng · ước tính từ mô hình",
    fires: [
      { lon: 108.2, lat: 16.05, time: 6 * hour, frp: 40, provinceCode: "DN" },
      { lon: 105, lat: 21, time: 20 * hour, frp: 8, provinceCode: "HN" },
    ],
    ...overrides,
  };
}

test("scrubbing forward grows the front and pausing the cut holds it", () => {
  const early = spreadFronts(snapshot({ cursor: 6.5 / 24 }));
  const later = spreadFronts(snapshot({ cursor: 12 / 24 }));
  assert.equal(early.length, 1);
  assert.ok(early[0].shownHours < 1);
  assert.ok(later[0].shownHours > early[0].shownHours);
  assert.ok(later[0].headKm > early[0].headKm);
  assert.equal(later[0].simulated, true);
});

test("a cached cell replaces the simulation for a nearby fire", () => {
  const fronts = spreadFronts(
    snapshot({
      cursor: 1,
      live: true,
      cells: [
        {
          id: "c16.00_108.00",
          lat: 16,
          lon: 108.25,
          tempC: 33,
          rhPct: 30,
          windKmh: 28,
          windFromDeg: 0,
          modelIndex: 70,
        },
      ],
    }),
  );
  const daNang = fronts.find((front) => front.provinceCode === "DN");
  const hanoi = fronts.find((front) => front.provinceCode === "HN");
  assert.equal(daNang?.simulated, false);
  assert.equal(daNang?.modelIndex, 70);
  assert.equal(daNang?.weather.windFromDeg, 0);
  assert.equal(hanoi?.simulated, true);
});

test("the layer switch clears every front", () => {
  publishSpread(snapshot());
  assert.equal(spreadFronts(snapshot({ enabled: false })).length, 0);
});

test("the horizon caps an old detection", () => {
  const fronts = spreadFronts(snapshot({ cursor: 1, horizonHours: 6 }));
  const daNang = fronts.find((front) => front.provinceCode === "DN");
  assert.ok(daNang);
  assert.ok(daNang.shownHours <= 6.01);
});
