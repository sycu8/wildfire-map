import assert from "node:assert/strict";
import test from "node:test";
import { nextSoftDelay } from "./api.ts";

test("stats retries wait 2, 4, 8, 16 seconds, then 60 or Retry-After", () => {
  assert.equal(nextSoftDelay(0, 30_000), 2_000);
  assert.equal(nextSoftDelay(1, 30_000), 4_000);
  assert.equal(nextSoftDelay(2, 30_000), 8_000);
  assert.equal(nextSoftDelay(3, 30_000), 16_000);
  assert.equal(nextSoftDelay(4, null), 60_000);
  assert.equal(nextSoftDelay(4, 0), 60_000);
  assert.equal(nextSoftDelay(5, 30_000), 30_000);
  assert.equal(nextSoftDelay(5, 120_000), 120_000);
});
