import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { copy } from "../src/i18n.ts";

const shots = "/opt/cursor/artifacts/screenshots";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

test("history views at 390 show forest heat and the confirmed mark", async ({ page }) => {
  test.setTimeout(90_000);
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  // Exercise the empty baseline locally, not a mutable production deployment.
  await page.clock.setFixedTime(new Date("2026-10-18T18:26:00Z"));
  await historyRoutes(page, true);
  await page.goto("/?legacy3d=1");
  await dismissTour(page);
  await page.getByRole("button", { name: "1 năm" }).click();
  await expect(page.getByTestId("total")).toHaveText("0");
  await page.screenshot({ path: `${shots}/history-1y-before-390.png` });
  await page.getByTestId("preset-5y").click();
  await expect(page.getByTestId("total")).toHaveText("0");
  await page.screenshot({ path: `${shots}/history-5y-before-390.png` });

  await page.unrouteAll({ behavior: "wait" });
  await historyRoutes(page);
  await page.goto("/?legacy3d=1");
  await dismissTour(page);
  await page.getByRole("button", { name: "1 năm" }).click();
  await expect(page.getByTestId("empty")).toBeHidden();
  await expect(page.getByTestId("legend-verified")).toBeVisible();
  await expect(page.getByTestId("total")).toHaveText("17930");
  await expect.poll(async () => Number(await page.locator("#map").getAttribute("data-flames"))).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/history-1y-after-390.png` });
  await page.getByTestId("preset-5y").click();
  await expect(page.getByTestId("empty")).toBeHidden();
  await expect(page.getByTestId("legend-verified")).toBeVisible();
  await expect(page.getByTestId("total")).toHaveText("95841");
  await expect(page.getByTestId("stats-fallback")).toHaveText(copy.vi.fallbackTotals);
  await expect.poll(async () => Number(await page.locator("#map").getAttribute("data-flames"))).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/history-5y-after-390.png` });
});

async function dismissTour(page: Page): Promise<void> {
  const skip = page.getByTestId("tour-skip");
  if (await skip.isVisible().catch(() => false)) await skip.click();
}

async function historyRoutes(page: Page, empty = false): Promise<void> {
  const time = "2026-06-01T02:00:00Z";
  await page.route("**/api/detections**", (route) => {
    const from = new URL(route.request().url()).searchParams.get("from") ?? "";
    const total = empty ? 0 : from.startsWith("2021") ? 95841 : 17930;
    return route.fulfill({
      json: {
        cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code", "id", "label", "verified"],
        rows: empty ? [] : [[21.3, 103.9, 8, "n", "N", time, "14", "old", "heat", 0]],
        verified: empty ? [] : [[21.5, 104.18, 20, "n", "N", time, "14", "yes", "likely_fire", 1]],
        total,
        truncated: !empty,
        limit: 5000,
      },
    });
  });
  await page.route("**/api/heat**", (route) =>
    route.fulfill({
      json: {
        bins: empty ? [] : [
          { lon: 104, lat: 21.25, count: 40, frp_sum: 80, frp_max: 12 },
          { lon: 107.5, lat: 16, count: 22, frp_sum: 30, frp_max: 9 },
          { lon: 108.5, lat: 12.25, count: 11, frp_sum: 14, frp_max: 6 },
        ],
      },
    }),
  );
  await page.route("**/api/stats**", (route) => {
    const from = new URL(route.request().url()).searchParams.get("from") ?? "";
    const total = empty ? 0 : from.startsWith("2021") ? 95841 : 17930;
    return route.fulfill({
      json: {
        last_updated: time,
        total,
        total_frp: total,
        totals_from: "detections",
        provinces: empty ? [] : [{ province_code: "14", count: total, frp_sum: total, frp_max: 20 }],
      },
    });
  });
  await page.route("**/api/meta", (route) =>
    route.fulfill({ json: { sources: [], freshness: { latest_detection_utc: time, backfill: null, crons: [] } } }),
  );
  await page.route("**/api/provinces", (route) =>
    route.fulfill({
      json: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { code: "14", name_vi: "Sơn La", name_en: "Son La" },
            geometry: { type: "Polygon", coordinates: [[[103.5, 22], [105, 22], [105, 20.5], [103.5, 20.5], [103.5, 22]]] },
          },
        ],
      },
    }),
  );
}
