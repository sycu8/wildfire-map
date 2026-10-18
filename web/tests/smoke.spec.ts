import { expect, test, type Page } from "@playwright/test";
import { sentinelAttribution } from "../src/attribution.ts";
import { copy } from "../src/i18n.ts";

const cols = ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"];

function mockApi(page: Page): Promise<void[]> {
  const now = Date.now();
  return Promise.all([
    page.route("**/api/fires**", (route) =>
      route.fulfill({
        json: {
          cols,
          rows: [
            [21.03, 105.85, 11, "nominal", "VIIRS", new Date(now - 3_600_000).toISOString(), "TT"],
            [16.5, 112.0, 22, "high", "MODIS", new Date(now - 7_200_000).toISOString(), "HS"],
            [9.9, 114.3, 8, "nominal", "VIIRS", new Date(now - 5_400_000).toISOString(), "TS"],
          ],
        },
      }),
    ),
    page.route("**/api/provinces", (route) =>
      route.fulfill({
        json: {
          type: "FeatureCollection",
          features: [
            box("TT", "Tỉnh Thử", "Test Province", 21.03, 105.85, 0.2),
            box("HS", "Hoàng Sa", "Hoàng Sa", 16.5, 112.05, 0.3),
            box("TS", "Trường Sa", "Trường Sa", 9.9, 114.35, 0.4),
          ],
        },
      }),
    ),
    page.route("**/api/stats**", (route) =>
      route.fulfill({
        json: {
          last_updated: "2026-10-18T03:00:00Z",
          total_count: 3,
          total_frp: 41,
          provinces: [
            { province_code: "TT", count: 1, frp: 11 },
            { province_code: "HS", count: 1, frp: 22 },
            { province_code: "TS", count: 1, frp: 8 },
          ],
        },
      }),
    ),
    page.route("**/api/meta", (route) =>
      route.fulfill({
        json: { sources: [{ name: "NASA FIRMS", licence: "NASA", attribution: "NASA FIRMS" }] },
      }),
    ),
  ]);
}

function box(code: string, nameVi: string, nameEn: string, lat: number, lon: number, size: number) {
  return {
    type: "Feature",
    properties: { code, name_vi: nameVi, name_en: nameEn },
    geometry: {
      type: "Polygon",
      coordinates: [[
        [lon - size, lat + size],
        [lon + size, lat + size],
        [lon + size, lat - size],
        [lon - size, lat - size],
        [lon - size, lat + size],
      ]],
    },
  };
}

test("production api renders vietnamese satellite shell", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByTestId("firms")).toHaveText(copy.vi.firms);
  await expect(page.getByTestId("credit")).toHaveText(sentinelAttribution());
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("updated")).toContainText("2026");
  await expect(page.getByRole("button", { name: "Tỉnh Thử" })).toBeVisible();
  const names = await page.getByTestId("island-buttons").locator(".chart-label").allTextContents();
  expect(names).toEqual(["Hoàng Sa", "Trường Sa"]);
  const body = (await page.locator("body").innerText()).toLowerCase();
  expect(body).not.toContain(["eo", "xcloudless"].join(""));
  expect(body).not.toContain(["eo", "x.at"].join(""));
});

test("english toggle, artistic credit, focus, and tap size", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  const english = page.getByTestId("lang-en");
  const box = await english.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("skip")).toBeFocused();
  const outline = await page.getByTestId("skip").evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).not.toBe("none");
  await english.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("firms")).toHaveText(copy.en.firms);
  await page.getByTestId("mode-artistic").click();
  await expect(page.getByTestId("credit")).toHaveText("© OpenStreetMap © OpenMapTiles © OpenFreeMap");
  await page.getByTestId("mode-satellite").click();
  await expect(page.getByTestId("credit")).toHaveText(sentinelAttribution());
  const province = page.getByRole("button", { name: "Test Province" });
  const provinceBox = await province.boundingBox();
  expect(provinceBox?.height).toBeGreaterThanOrEqual(44);
  await province.click();
  await expect(page.getByTestId("detail")).toContainText("Test Province");
  const sheet = await page.getByTestId("sheet").boundingBox();
  expect(sheet && sheet.x).toBeGreaterThan(700);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("detail")).toBeHidden();
});

test("mobile bottom sheet and smaller demo banner", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/?demo=1");
  await expect(page.getByTestId("demo-banner")).toBeVisible();
  await expect(page.getByTestId("demo-banner").locator(".demo-short")).toBeVisible();
  await expect(page.getByTestId("demo-banner").locator(".demo-long")).toBeHidden();
  await expect(page.getByRole("button", { name: "Tỉnh Thử" })).toHaveCount(0);
  await page.getByRole("button", { name: "Hà Nội" }).click();
  const sheet = await page.getByTestId("sheet").boundingBox();
  const viewport = page.viewportSize();
  expect(sheet && viewport).toBeTruthy();
  expect(sheet!.y).toBeGreaterThan((viewport?.height ?? 0) * 0.3);
  expect(sheet!.y + sheet!.height).toBeGreaterThan((viewport?.height ?? 0) - 8);
  await expect(page.getByTestId("detail")).toContainText("Hà Nội");
});

test("empty api is an empty state, not sample data", async ({ page }) => {
  await page.route("**/api/fires**", (route) => route.fulfill({ json: { cols, rows: [] } }));
  await page.route("**/api/provinces", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features: [] } }),
  );
  await page.route("**/api/stats**", (route) =>
    route.fulfill({ json: { last_updated: "2026-10-18T03:00:00Z", provinces: [] } }),
  );
  await page.route("**/api/meta", (route) => route.fulfill({ json: { sources: [] } }));
  await page.goto("/");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("island-pair")).toContainText("Trường Sa");
});

test("failed api does not fall back to demo data", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, body: "down" }));
  await page.goto("/");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("status")).toHaveText(copy.vi.error);
});

test("reduced motion disables the glow and uses a jump", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockApi(page);
  await page.goto("/");
  const animation = await page.getByTestId("glow").evaluate((element) => getComputedStyle(element).animationName);
  expect(animation).toBe("none");
  await page.getByRole("button", { name: "Tỉnh Thử" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.camera)).toBe("jump");
});
