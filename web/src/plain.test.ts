import assert from "node:assert/strict";
import test from "node:test";
import { heatLevel, publicHeatColor, plainDay, rawNumber, relativeText, sureLevel, trendOf, trendOfTimes } from "./plain.ts";

const now = Date.parse("2026-10-19T06:00:00Z");

test("heat levels use three colours and hide a zero", () => {
  assert.equal(heatLevel(null), null);
  assert.equal(heatLevel(0), null);
  assert.equal(heatLevel(-3), null);
  assert.equal(heatLevel(7.9), "low");
  assert.equal(heatLevel(8), "medium");
  assert.equal(heatLevel(19.9), "medium");
  assert.equal(heatLevel(20), "high");
  assert.equal(heatLevel(50), "high");
});

test("public map colour encodes intensity rather than verification", () => {
  assert.equal(publicHeatColor(null), "#8c8c8c");
  assert.equal(publicHeatColor(7.9), "#fec44f");
  assert.equal(publicHeatColor(8), "#fe9929");
  assert.equal(publicHeatColor(19.9), "#fe9929");
  assert.equal(publicHeatColor(20), "#c22326");
  assert.equal(publicHeatColor(50), "#c22326");
});

test("certainty words only cover the known scales", () => {
  assert.equal(sureLevel("n"), "fair");
  assert.equal(sureLevel("nominal"), "fair");
  assert.equal(sureLevel("l"), "low");
  assert.equal(sureLevel("low"), "low");
  assert.equal(sureLevel("h"), "high");
  assert.equal(sureLevel("HIGH"), "high");
  assert.equal(sureLevel("29"), "low");
  assert.equal(sureLevel("30"), "fair");
  assert.equal(sureLevel("70%"), "fair");
  assert.equal(sureLevel("80"), "high");
  assert.equal(sureLevel(""), null);
  assert.equal(sureLevel("xyz"), null);
  assert.equal(sureLevel("n/a"), null);
});

test("relative time stays short and keeps a future stamp unset", () => {
  assert.equal(relativeText(new Date(now - 20_000).toISOString(), "vi", now), "vừa xong");
  assert.equal(relativeText(new Date(now - 3 * 3600_000).toISOString(), "vi", now), "3 giờ trước");
  assert.equal(relativeText(new Date(now - 3 * 3600_000).toISOString(), "en", now), "3 hours ago");
  assert.equal(relativeText(new Date(now - 3600_000).toISOString(), "en", now), "1 hour ago");
  assert.equal(relativeText(new Date(now - 2 * 86400_000).toISOString(), "vi", now), "2 ngày trước");
  assert.equal(relativeText("2024-02-21T07:25:00Z", "vi", now), "2 năm trước");
  assert.equal(relativeText(new Date(now + 5 * 60_000).toISOString(), "en", now), null);
});

test("a trend compares the two halves of the window", () => {
  const from = now - 7 * 86400_000;
  const to = now;
  assert.equal(trendOf([now - 86400_000, now - 3600_000], from, to), "up");
  assert.equal(trendOf([from + 3600_000, from + 7200_000], from, to), "down");
  assert.equal(trendOf([from + 86400_000, to - 86400_000], from, to), "flat");
  assert.equal(trendOf([], from, to), null);
  assert.equal(trendOf([now], from, to), null);
  assert.equal(trendOf([now], from, from), null);
});

test("a set's own times can fall, and one point stays hidden", () => {
  const early = now - 5 * 86400_000;
  const late = now - 86400_000;
  assert.equal(trendOfTimes([early, early, late]), "down");
  assert.equal(trendOfTimes([early, late, late]), "up");
  assert.equal(trendOfTimes([early, late]), "flat");
  assert.equal(trendOfTimes([late]), null);
  assert.equal(trendOfTimes([late, late]), null);
});

test("a calendar day does not slip into the previous day", () => {
  assert.match(plainDay("2026-10-12", "vi"), /12/);
  assert.match(plainDay("2026-10-12", "vi"), /2026/);
  assert.equal(plainDay("2026-10-12", "vi").includes("2026-10-12"), false);
  assert.equal(rawNumber(12.4), "12.4");
  assert.equal(rawNumber(8), "8");
  assert.equal(rawNumber(null), null);
});
