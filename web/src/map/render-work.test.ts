import test from "node:test";
import assert from "node:assert/strict";
import { byProvince, oncePerFrame } from "./render-work.ts";

test("province grouping preserves order and drops filtered points on the next render", () => {
  const fires = ["52", "01", "52", ""].map((provinceCode, i) => ({ provinceCode, i }));
  assert.deepEqual(byProvince(fires).get("52"), [fires[0], fires[2]]);
  assert.deepEqual(byProvince(fires.slice(1)).get("52"), [fires[2]]);
  assert.equal(byProvince([]).size, 0);
});

test("a burst of layer and selection updates draws the latest state once per frame", () => {
  const frames: FrameRequestCallback[] = [];
  const seen: number[] = [];
  let value = 0;
  const push = oncePerFrame(() => seen.push(value), fn => frames.push(fn));
  for (let i = 1; i <= 100; i++) { value = i; push(); }
  assert.equal(frames.length, 1);
  frames.shift()!(0);
  value = 101;
  push();
  frames.shift()!(16);
  assert.deepEqual(seen, [100, 101]);
});
