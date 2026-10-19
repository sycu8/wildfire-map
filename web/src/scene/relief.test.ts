import assert from "node:assert/strict";
import test from "node:test";
import type { DemGrid } from "./dem.ts";
import { bakeRelief, rankWeights, splatHeat } from "./relief.ts";

function ridgeGrid(): DemGrid {
  const width = 21;
  const height = 21;
  const meters = new Int16Array(width * height);
  for (let r = 0; r < height; r += 1) {
    for (let c = 0; c < width; c += 1) {
      // Land on the west half, a north-south ridge at column 6, sea to the east.
      meters[r * width + c] = c < 11 ? Math.round(400 + 1200 * Math.exp(-((c - 6) ** 2) / 4)) : 0;
    }
  }
  return { width, height, west: 100, east: 102, south: 10, north: 12, meters };
}

test("relief bake lights the north-west slope and masks land", () => {
  const grid = ridgeGrid();
  const bake = bakeRelief(grid, 2);
  assert.equal(bake.width, 41);
  assert.equal(bake.height, 41);
  const at = (c: number, r: number, ch: number) => bake.data[(r * bake.width + c) * 4 + ch] ?? 0;
  const row = 20;
  assert.ok(at(9, row, 0) > at(15, row, 0), "west face of the ridge is brighter than the east face");
  assert.ok(at(12, row, 1) > 128, "ridge crest reads as local high ground");
  assert.equal(at(4, row, 3), 255);
  assert.equal(at(38, row, 3), 0);
  assert.ok(at(24, row, 2) > at(38, row, 2), "coast channel falls off away from land");
});

test("heat splats roll off instead of saturating into a slab", () => {
  const bounds = { west: 100, east: 102, south: 10, north: 12 };
  const one = splatHeat([{ lon: 101, lat: 11, weight: 0.5, radiusM: 20_000 }], bounds, 32, 32);
  const many = splatHeat(
    Array.from({ length: 20 }, () => ({ lon: 101, lat: 11, weight: 0.5, radiusM: 20_000 })),
    bounds,
    32,
    32,
  );
  const centre = 16 * 32 + 16;
  assert.ok((one[centre] ?? 0) > 80);
  assert.ok((many[centre] ?? 0) > (one[centre] ?? 0));
  assert.ok((many[centre] ?? 0) <= 255);
  assert.equal(one[0], 0);
  assert.deepEqual(splatHeat([{ lon: 101, lat: 11, weight: 0, radiusM: 20_000 }], bounds, 8, 8), new Uint8Array(64));
});

test("rank weights are percentiles and ties share a rank", () => {
  assert.deepEqual(rankWeights([5]), [1]);
  assert.deepEqual(rankWeights([10, 30, 20]), [0, 1, 0.5]);
  assert.deepEqual(rankWeights([7, 7, 7]), [0.5, 0.5, 0.5]);
});
