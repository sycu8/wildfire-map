import { describe, expect, it } from "vitest";
import { CRON_FIRMS, CRON_FWI } from "../src/config.ts";
import { readFixture } from "./helpers.ts";

describe("wrangler config", () => {
  it("declares the public Worker, crons, D1, R2, and static assets", () => {
    const text = readFixture("wrangler.jsonc");
    expect(text).toContain(`"${CRON_FIRMS}"`);
    expect(text).toContain(`"${CRON_FWI}"`);
    expect(text).toContain('"binding": "DB"');
    expect(text).toContain('"database_name": "vn_wildfire"');
    expect(text).toContain('"database_id": "347ebc72-fd60-4ae8-b782-5ba604f5d4d3"');
    expect(text).toContain('"account_id": "4c15704ef706b9c8954cd6f9feb678d8"');
    expect(text).toContain('"name": "vn-wildfire"');
    expect(text).toContain('"pattern": "chayrung.orangecloud.vn"');
    expect(text).toContain('"custom_domain": true');
    expect(text).toContain('"directory": "../web/dist"');
    expect(text).toContain('"binding": "WEB"');
    expect(text).toContain('"/tiles/*"');
    expect(text).toContain('"binding": "ASSETS"');
    expect(text).toContain('"bucket_name": "vn-wildfire-assets"');
    expect(text).toContain('"compatibility_date": "2026-10-18"');
    expect(text).toContain('"OPEN_METEO_ENABLED": "false"');
    expect(text).toContain('"FIRMS_INCLUDE_NOAA": "true"');
    expect(text).not.toMatch(/MAP_KEY"\s*:\s*"[^"]+/);
    expect(text).not.toContain("sk-");
  });
});
