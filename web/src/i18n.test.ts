import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { copy, type CopyKey } from "./i18n.ts";

test("empty map says no news-confirmed forest fire", () => {
  assert.equal(copy.vi.empty, "Chưa có vụ cháy rừng nào được báo chí xác nhận trong khoảng này.");
  assert.equal(copy.en.empty, "No forest fire has been confirmed by the news in this period.");
  assert.equal(
    copy.vi.infoVerified,
    "30 ngày chỉ hiện vụ cháy rừng báo chí đã xác nhận. 1 năm và 5 năm hiện mọi điểm nhiệt trong rừng cách khu xây dựng ít nhất 5 km. Điểm nhấp nháy là điểm báo chí đã xác nhận.",
  );
  assert.equal(
    copy.en.infoVerified,
    "The 30-day map shows only a forest fire the news has confirmed. One year and five years show every forest detection at least 5 km from built-up land. A pulsing mark is one the news confirmed.",
  );
  assert.equal(copy.vi.confirmed, "Đã xác nhận");
  assert.equal(copy.en.confirmed, "Confirmed");
});

test("the 5 km bubble is one sentence and takes the distance from the API", () => {
  assert.equal(copy.vi.infoBuiltup, "Điểm trong rừng chỉ hiện khi cách khu dân cư, khu công nghiệp hoặc nhà máy ít nhất {km} km.");
  assert.equal(
    copy.en.infoBuiltup,
    "A forest point is shown only when it is at least {km} km from housing, an industrial area, or a factory.",
  );
  const vi = copy.vi.infoBuiltup.replaceAll("{km}", "3");
  const en = copy.en.infoBuiltup.replaceAll("{km}", "3");
  assert.equal(vi, "Điểm trong rừng chỉ hiện khi cách khu dân cư, khu công nghiệp hoặc nhà máy ít nhất 3 km.");
  assert.equal(en, "A forest point is shown only when it is at least 3 km from housing, an industrial area, or a factory.");
  assert.equal(vi.split(".").filter((part) => part.trim()).length, 1);
  assert.equal(en.split(".").filter((part) => part.trim()).length, 1);
});

test("forest cover note is the pending-fill sentence", () => {
  assert.equal(copy.vi.landcoverPending, "Đang cập nhật lớp phủ rừng. Điểm chưa phân loại được ẩn.");
  assert.equal(copy.en.landcoverPending, "Updating forest cover. Unclassified hotspots are hidden.");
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
