import assert from "node:assert/strict";
import test from "node:test";
import { flattenTerrariumSea } from "./sea-level.ts";

test("ocean pixels flatten to sea level and land pixels stay", () => {
  const pixels = new Uint8ClampedArray([
    127, 0, 0, 255,
    128, 0, 0, 255,
    128, 12, 0, 255,
    130, 4, 0, 255,
  ]);
  flattenTerrariumSea(pixels);
  assert.deepEqual(Array.from(pixels.slice(0, 4)), [128, 0, 0, 255]);
  assert.deepEqual(Array.from(pixels.slice(4, 8)), [128, 0, 0, 255]);
  assert.deepEqual(Array.from(pixels.slice(8, 12)), [128, 12, 0, 255]);
  assert.deepEqual(Array.from(pixels.slice(12, 16)), [130, 4, 0, 255]);
});
