import { describe, expect, it } from "vitest";
import { CRON_FIRMS, CRON_FWI } from "../src/config.ts";
import { readFixture } from "./helpers.ts";

describe("wrangler config", () => {
  it("declares the cron, D1, and R2 bindings with a placeholder database id", () => {
    const text = readFixture("wrangler.jsonc");
    expect(text).toContain(`"${CRON_FIRMS}"`);
    expect(text).toContain(`"${CRON_FWI}"`);
    expect(text).toContain('"binding": "DB"');
    expect(text).toContain('"database_name": "vn_wildfire"');
    expect(text).toContain('"database_id": "00000000-0000-0000-0000-000000000000"');
    expect(text).toContain('"binding": "ASSETS"');
    expect(text).toContain('"bucket_name": "vn-wildfire-assets"');
    expect(text).toContain('"compatibility_date": "2026-10-18"');
    expect(text).toContain('"OPEN_METEO_ENABLED": "false"');
    expect(text).toContain('"FIRMS_INCLUDE_NOAA": "true"');
    expect(text).not.toMatch(/MAP_KEY"\s*:\s*"[^"]+/);
    expect(text).not.toContain("sk-");
  });
});
