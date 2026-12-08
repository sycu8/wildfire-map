import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { copy } from "../src/i18n.ts";

const shots = "/opt/cursor/artifacts/screenshots";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

test("empty period explains that no news-confirmed fire is in range", async ({ page }) => {
  mkdirSync(shots, { recursive: true });
  await emptyRoutes(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("empty")).toHaveText(copy.vi.empty);
  await page.getByTestId("info-verified").click();
  await expect(page.getByTestId("popover-body")).toHaveText(copy.vi.infoVerified);
  await page.getByTestId("popover-close").click();
  await page.screenshot({ path: `${shots}/verified-empty-1366.png` });
  for (const size of [
    { width: 390, height: 844, shot: "verified-empty-390.png" },
    { width: 412, height: 915, shot: "verified-empty-412.png" },
  ]) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto("/?legacy3d=1");
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
    const empty = page.getByTestId("empty");
    await expect(empty).toBeInViewport();
    await expect(empty).toHaveText(copy.vi.empty);
    const box = await empty.boundingBox();
    expect(box).toBeTruthy();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
    await page.screenshot({ path: `${shots}/${size.shot}` });
  }
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("empty")).toHaveText(copy.en.empty);
});

test("a confirmed fire shows the outlet, the title, and a new-tab link", async ({ page }) => {
  mkdirSync(shots, { recursive: true });
  const seen = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const timeUtc = seen.toISOString();
  await page.route("**/api/detections**", (route) =>
    route.fulfill({
      json: {
        cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code", "id", "label"],
        rows: [[21.5, 104.18, 12.4, "n", "N", timeUtc, "14", "det-muong-la", "likely_fire"]],
        total: 1,
        truncated: false,
        limit: 5000,
      },
    }),
  );
  await page.route("**/api/heat**", (route) => route.fulfill({ json: { bins: [] } }));
  await page.route("**/api/stats**", (route) =>
    route.fulfill({
      json: {
        last_updated: timeUtc,
        total: 1,
        total_frp: 12.4,
        totals_from: "detections",
        provinces: [{ province_code: "14", count: 1, frp_sum: 12.4, frp_max: 12.4 }],
      },
    }),
  );
  await page.route("**/api/meta", (route) =>
    route.fulfill({ json: { sources: [], freshness: { latest_detection_utc: timeUtc, backfill: null, crons: [] } } }),
  );
  await page.route("**/api/provinces", (route) =>
    route.fulfill({
      json: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { id: "14", code: "14", province_code: "14", name_vi: "Sơn La", name_en: "Son La", parent_id: null, kind: "province" },
            geometry: {
              type: "Polygon",
              coordinates: [[[103.8, 21.9], [104.6, 21.9], [104.6, 21.1], [103.8, 21.1], [103.8, 21.9]]],
            },
          },
        ],
      },
    }),
  );
  await page.route("**/api/fire/det-muong-la", (route) =>
    route.fulfill({
      json: {
        id: "det-muong-la",
        time_utc: timeUtc,
        time_utc7: timeUtc,
        sensor: "VIIRS · Suomi NPP",
        confidence: "n",
        frp: 12.4,
        display_lat: 21.5,
        display_lon: 104.18,
        province_name_vi: "Sơn La",
        province_name_en: "Son La",
        district: "Huyện Mường La",
        forest_type_vi: "rừng cây",
        forest_type_en: "tree cover",
        label_vi: "điểm nhiệt trong vùng rừng",
        label_en: "hotspot in forest",
        burned_area_ha: null,
        news: [
          {
            url: "https://vnexpress.net/chay-rung-muong-la",
            summary: "Cháy rừng tại huyện Mường La",
            source_name: "VnExpress",
            published_at: timeUtc,
          },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/?legacy3d=1");
  await page.getByRole("button", { name: "Sơn La" }).click();
  await page.getByTestId("fire-link").click();
  const news = page.getByTestId("fire-news");
  await expect(news).toContainText("Nguồn tin");
  await expect(news).toContainText("Cháy rừng tại huyện Mường La · VnExpress");
  await expect(news).toContainText("ngày trước");
  const link = news.getByRole("link", { name: "Cháy rừng tại huyện Mường La" });
  await expect(link).toHaveAttribute("href", "https://vnexpress.net/chay-rung-muong-la");
  await expect(link).toHaveAttribute("target", "_blank");
  await news.getByRole("button", { name: copy.vi.infoVerifiedLabel }).click();
  await expect(page.getByTestId("popover-body")).toHaveText(copy.vi.infoVerified);
  await page.getByTestId("popover-close").click();
  await page.getByTestId("fire-tech").locator("summary").click();
  await expect(page.getByTestId("fire-tech")).toContainText("Chi tiết kỹ thuật");
  await expect(page.getByTestId("fire-heat")).toContainText("12.4");
  await page.screenshot({ path: `${shots}/verified-news-1366.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(news).toBeVisible();
  await page.screenshot({ path: `${shots}/verified-news-390.png` });
  await page.getByTestId("lang-en").click();
  await expect(news).toContainText("News source");
  await expect(news).toContainText("days ago");
});

async function emptyRoutes(page: Page): Promise<void> {
  await page.route("**/api/detections**", (route) => route.fulfill({ json: { total: 0, truncated: false, cols: [], rows: [] } }));
  await page.route("**/api/heat**", (route) => route.fulfill({ json: { bins: [] } }));
  await page.route("**/api/provinces", (route) => route.fulfill({ json: { type: "FeatureCollection", features: [] } }));
  await page.route("**/api/stats**", (route) =>
    route.fulfill({ json: { last_updated: "2026-10-18T03:00:00Z", total: 0, provinces: [] } }),
  );
  await page.route("**/api/meta", (route) => route.fulfill({ json: { sources: [] } }));
}
