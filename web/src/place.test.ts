import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { communeLabel } from "./place.ts";

describe("commune label", () => {
  it("uses the English name when commune_en is set", () => {
    assert.equal(communeLabel("en", "Xã Chiềng Công", "Chieng Cong commune"), "Chieng Cong commune");
  });

  it("falls back to the Vietnamese commune when commune_en is empty", () => {
    assert.equal(communeLabel("en", "Xã Chiềng Công", null), "xã Chiềng Công");
    assert.equal(communeLabel("en", "Phường Cẩm Lệ", ""), "phường Cẩm Lệ");
    assert.equal(communeLabel("en", "Xã Chiềng Công", "   "), "xã Chiềng Công");
  });

  it("keeps the Vietnamese popup in Vietnamese", () => {
    assert.equal(communeLabel("vi", "Xã Chiềng Công", "Chieng Cong commune"), "xã Chiềng Công");
  });
});
