import assert from "node:assert/strict";
import test from "node:test";
import { beaconToken } from "./beacon.ts";

test("an empty analytics token is omitted", () => {
  assert.equal(beaconToken(""), null);
  assert.equal(beaconToken("   "), null);
  assert.equal(beaconToken(undefined), null);
  assert.equal(beaconToken(null), null);
});

test("a non-empty analytics token is trimmed", () => {
  assert.equal(beaconToken(" example "), "example");
});
