import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CRON_FIRMS, CRON_FWI } from "../src/config.ts";
import { fixturePath, readFixture } from "./helpers.ts";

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

  it("serves the Vietnamese coming-soon page until web/ exists, and does not rewrite the FIRMS secret", () => {
    const page = readFixture("public/coming-soon.html");
    expect(page).toContain('lang="vi"');
    expect(page).toContain("Sắp ra mắt");
    const repo = join(fixturePath("."), "..");
    const deploy = readFileSync(join(repo, ".github/workflows/deploy.yml"), "utf8");
    const ci = readFileSync(join(repo, ".github/workflows/ci.yml"), "utf8");
    const backfill = readFileSync(join(repo, ".github/workflows/backfill.yml"), "utf8");
    expect(deploy).not.toContain("secret put");
    expect(deploy).toContain("pipeline/public/coming-soon.html");
    expect(ci).toContain("pipeline/public/coming-soon.html");
    expect(backfill).toContain("workflow_dispatch");
    expect(backfill).not.toContain("pull_request:");
    expect(backfill).toContain("github.ref == 'refs/heads/main'");
    expect(backfill).toContain("npm run backfill:remote -- --remote");
    const loader = readFixture("scripts/load-remote-backfill.ts");
    expect(loader).toContain('"d1"');
    expect(loader).toContain('"execute"');
    expect(loader).toContain('"vn_wildfire"');
    expect(loader).toContain('"--remote"');
    expect(loader).toContain("`--file=");
  });
});
