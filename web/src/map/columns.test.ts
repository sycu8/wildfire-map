import assert from "node:assert/strict";
import test from "node:test";
import { FIRE_COLUMN_CAP } from "../config.ts";
import { COLUMN_CAP_M, columnHeightMeters, columnIntensity, withinColumnCap } from "./columns.ts";

const OLD_FLOOR_M = 28_000;
const OLD_METERS_PER_MW = 2_200;

test("a year of 0.25 degree bins stays within a few tens of kilometres", () => {
  const bins = yearBins();
  assert.ok(bins.length >= 400);
  const heights = bins.map((bin) =>
    columnHeightMeters(columnIntensity({ frp: bin.frpSum, frpMax: bin.frpMax, count: bin.count })),
  );
  const tallest = Math.max(...heights);
  assert.ok(tallest <= COLUMN_CAP_M);
  assert.ok(tallest <= 40_000);

  const monster = bins[0];
  const oldMeters = Math.max(OLD_FLOOR_M, monster.frpSum * OLD_METERS_PER_MW);
  assert.ok(oldMeters > 12_000_000);
  assert.ok(columnHeightMeters(monster.frpSum) <= COLUMN_CAP_M);
  const intensity = columnIntensity({ frp: monster.frpSum, frpMax: monster.frpMax, count: monster.count });
  assert.equal(intensity, monster.frpMax);
  assert.ok(columnHeightMeters(intensity) < columnHeightMeters(monster.frpSum));

  const common = bins.filter((bin) => (bin.frpMax ?? 0) < 13);
  assert.ok(common.length / bins.length > 0.8);
  const commonHeights = new Set(common.map((bin) => Math.round(columnHeightMeters(bin.frpMax))));
  assert.ok(commonHeights.size > 8);
  const oldCommon = new Set(common.map((bin) => Math.max(OLD_FLOOR_M, (bin.frpMax ?? 0) * OLD_METERS_PER_MW)));
  assert.equal(oldCommon.size, 1);
});

test("column count uses the same 1200 cap as the MapLibre scene", () => {
  assert.equal(FIRE_COLUMN_CAP, 1200);
  assert.equal(withinColumnCap(1), true);
  assert.equal(withinColumnCap(1200), true);
  assert.equal(withinColumnCap(1201), false);
  assert.equal(withinColumnCap(0), false);
});

test("small FRP values are not pinned to one column height", () => {
  const samples = [1, 2, 4, 8, 12];
  const heights = samples.map((frp) => columnHeightMeters(frp));
  for (let i = 1; i < heights.length; i += 1) assert.ok(heights[i] > heights[i - 1]);
  assert.ok(heights[heights.length - 1] - heights[0] > 3_000);
  assert.ok(heights.every((height) => height < OLD_FLOOR_M));
  assert.ok(columnHeightMeters(20_000) <= COLUMN_CAP_M);
});

/** One year of 0.25° cells over Vietnam. The first cell is a real-sized hot bin. */
function yearBins(): { lon: number; lat: number; count: number; frpSum: number; frpMax: number }[] {
  const bins = [];
  for (let i = 0; i < 420; i += 1) {
    const lon = Math.round((102.125 + (i % 21) * 0.25) * 1000) / 1000;
    const lat = Math.round((8.125 + Math.floor(i / 21) * 0.25) * 1000) / 1000;
    if (i === 0) {
      bins.push({ lon, lat, count: 860, frpSum: 5576, frpMax: 42 });
      continue;
    }
    const frpMax = 0.4 + (i % 15) * 0.8;
    const count = 1 + (i % 24);
    bins.push({ lon, lat, count, frpSum: Math.round(frpMax * count * 10) / 10, frpMax });
  }
  return bins;
}
