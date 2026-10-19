import assert from "node:assert/strict";
import test from "node:test";
import { pageSlug, slugFromPath } from "./slug.ts";

test("page slug prefers the API slug", () => {
  assert.equal(pageSlug({ code: "48", nameEn: "Da Nang", slug: "da-nang" }), "da-nang");
  assert.equal(pageSlug({ code: "hoang-sa", nameEn: "Hoang Sa" }), "hoang-sa");
  assert.equal(pageSlug({ code: "01", nameEn: "Ha Noi" }), "ha-noi");
});

test("province path keeps only the slug segment", () => {
  assert.equal(slugFromPath("/tinh/da-nang"), "da-nang");
  assert.equal(slugFromPath("/tinh/hoang-sa"), "hoang-sa");
  assert.equal(slugFromPath("/"), null);
  assert.equal(slugFromPath("/tinh/01"), "01");
  assert.equal(slugFromPath("/tinh/da-nang/extra"), null);
});
