import assert from "node:assert/strict";
import test from "node:test";
import { spreadFronts, windUsable } from "./animate.ts";
import { publishSpread, type SpreadSnapshot } from "./state.ts";

const hour = 3_600_000;

function snapshot(overrides: Partial<SpreadSnapshot> = {}): SpreadSnapshot {
  return {
    enabled: true,
    demo: true,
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

test("an empty newest fire does not take a top slot", () => {
  const fires = [
    { lon: 108.2, lat: 16.05, time: 24 * hour, frp: 500, provinceCode: "NEW" },
    ...Array.from({ length: 8 }, (_, index) => ({
      lon: 103 + index * 0.4,
      lat: 10 + index * 0.4,
      time: 2 * hour,
      frp: 10 + index,
      provinceCode: `P${index}`,
    })),
  ];
  const fronts = spreadFronts(snapshot({ cursor: 1, fires, fromMs: 0, toMs: 24 * hour }));
  assert.equal(fronts.length, 8);
  assert.equal(fronts.some((front) => front.provinceCode === "NEW"), false);
  assert.ok(fronts.every((front) => front.ring.length > 3));
});

test("a fire with no usable wind draws no cone", () => {
  assert.equal(windUsable({ tempC: 30, rhPct: 40, windKmh: Number.NaN, windFromDeg: 20 }), false);
  const fronts = spreadFronts(
    snapshot({
      cursor: 1,
      live: true,
      cells: [
        {
          id: "bad",
          lat: 16,
          lon: 108.2,
          tempC: 30,
          rhPct: 40,
          windKmh: Number.NaN,
          windFromDeg: 10,
          modelIndex: 10,
        },
      ],
    }),
  );
  assert.equal(fronts.find((front) => front.provinceCode === "DN"), undefined);
  assert.ok(fronts.every((front) => front.ring.length > 3 && front.headKm > 0));
});

test("the horizon caps an old detection", () => {
  const fronts = spreadFronts(snapshot({ cursor: 1, horizonHours: 6 }));
  const daNang = fronts.find((front) => front.provinceCode === "DN");
  assert.ok(daNang);
  assert.ok(daNang.shownHours <= 6.01);
});

test("real detections need a nearby weather cell from the detection period", () => {
  const weather = { id: "local", lat: 16, lon: 108.25, tempC: 33, rhPct: 30, windKmh: 28, windFromDeg: 0, modelIndex: 70 };
  const real = snapshot({ demo: false, live: true, cells: [weather], run: "19700101T06Z" });
  assert.deepEqual(spreadFronts(real).map((front) => front.provinceCode), ["DN"]);
  assert.deepEqual(spreadFronts({ ...real, live: false }), []);
  assert.deepEqual(spreadFronts({ ...real, run: "20261209T06Z" }), []);
  assert.deepEqual(spreadFronts({ ...real, run: null }), []);
});
