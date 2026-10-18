import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("checklist cache is versioned and API reads are not stored", () => {
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(source, /firetrace-checklist-v\d+/);
  assert.match(source, /cache:\s*"no-store"/);
  assert.match(source, /\/api/);
  assert.equal(source.includes("cache.put"), false);
  assert.match(source, /"\/lam-gi"/);
  assert.equal(source.includes("lam-gi.html"), false);
});
