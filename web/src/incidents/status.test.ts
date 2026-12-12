import { test } from "node:test";
import assert from "node:assert/strict";
import { pointStatus } from "./status.ts";
test("sensor confidence, likely-fire filter and news do not imply human verification", () => {
  const status = pointStatus({confidence:"100", verified:true, label:"likely_fire"});
  assert.equal(status.state,"hotspot"); assert.equal(status.symbol,"○");
  assert.equal(status.news,"Có tin báo liên quan");
});
test("verified fire requires separate forest classification", () => {
  assert.equal(pointStatus({incidentState:"confirmed"}).label, "Đã xác minh có cháy — chưa rõ loại");
  assert.equal(pointStatus({incidentState:"confirmed",fireKind:"forest"}).label,"Cháy rừng đã xác minh");
  assert.equal(pointStatus({incidentState:"suspected"}).symbol,"?");
});
