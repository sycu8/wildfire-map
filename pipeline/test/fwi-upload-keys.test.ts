import { describe, expect, it } from "vitest";
import { r2Keys } from "../src/export/keys.ts";

describe("FWI R2 upload keys", () => {
  it("allows noon weather and forecast grids only", () => {
    expect(r2Keys.isFwiUploadKey("weather/noon/2026-10-18.json")).toBe(true);
    expect(r2Keys.isFwiUploadKey("fwi/grids/2026-10-18.json")).toBe(true);
    expect(r2Keys.isFwiUploadKey("fwi/forecast/2026-10-18/2026-10-20.json")).toBe(true);
    expect(r2Keys.isFwiUploadKey("sql/fwi_daily_0001.sql")).toBe(false);
    expect(r2Keys.isFwiUploadKey("weather/noon/../secrets.json")).toBe(false);
    expect(r2Keys.isFwiUploadKey("fires/manifest.json")).toBe(false);
    expect(r2Keys.isFwiUploadKey(r2Keys.weatherNoon("2026-10-18"))).toBe(true);
  });
});