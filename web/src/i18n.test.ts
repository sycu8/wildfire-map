import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copy, type CopyKey } from "./i18n.ts";

test("forest cover note is the pending-fill sentence", () => {
  assert.equal(copy.vi.landcoverPending, "Đang cập nhật lớp phủ rừng");
  assert.equal(copy.en.landcoverPending, "Updating forest cover");
});

test("every locale has the same non-empty keys", () => {
  const viKeys = Object.keys(copy.vi).sort();
  const enKeys = Object.keys(copy.en).sort();
  assert.deepEqual(enKeys, viKeys);
  for (const key of viKeys) {
    const vi = copy.vi[key as CopyKey];
    const en = copy.en[key as CopyKey];
    assert.equal(typeof vi, "string", key);
    assert.equal(typeof en, "string", key);
    assert.ok(vi.trim().length > 0, `vi.${key} is empty`);
    assert.ok(en.trim().length > 0, `en.${key} is empty`);
  }
});

test("shell labels point at locale keys", () => {
  const source = readFileSync(new URL("./app.ts", import.meta.url), "utf8");
  const keys = [
    ...source.matchAll(/data-i18n="([^"]+)"/g),
    ...source.matchAll(/data-i18n-aria="([^"]+)"/g),
  ].map((match) => match[1]).filter((key) => !key.includes("$"));
  assert.ok(keys.length > 20);
  for (const key of keys) {
    assert.equal(typeof copy.vi[key as CopyKey], "string", key);
    assert.equal(typeof copy.en[key as CopyKey], "string", key);
  }
});
