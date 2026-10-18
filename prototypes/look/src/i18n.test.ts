import assert from "node:assert/strict";
import { test } from "node:test";
import { STRINGS } from "./i18n.ts";

test("Vietnamese and English expose the same UI strings", () => {
  const vi = Object.keys(STRINGS.vi).sort();
  const en = Object.keys(STRINGS.en).sort();
  assert.deepEqual(vi, en);
  for (const key of vi) {
    const viValue = STRINGS.vi[key as keyof typeof STRINGS.vi];
    const enValue = STRINGS.en[key as keyof typeof STRINGS.en];
    assert.ok(viValue.trim().length > 0, key);
    assert.ok(enValue.trim().length > 0, key);
  }
});
