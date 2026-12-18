import { mockShell } from "./mock-shell";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { GIBS_ACKNOWLEDGEMENT } from "../src/attribution.ts";
import { copy } from "../src/i18n.ts";
import { mapWindow, rangeFor } from "../src/parse.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures/api");

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8"));
}

const detectionsFixture = loadFixture("detections.json");
const heatFixture = loadFixture("heat.json");
const statsFixture = loadFixture("stats.json");
const metaFixture = loadFixture("meta.json");
const fwiFixture = loadFixture("fwi.json");

let detectionUrl = "";
let heatUrl = "";
let statsUrl = "";

test.beforeEach(async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  if (info.title.includes("guided tour")) return;
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

const cols = ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"];

function mockApi(page: Page): Promise<void[]> {
  return Promise.all([
    page.route("**/api/detections**", (route) => {
      detectionUrl = route.request().url();
      return route.fulfill({ json: detectionsFixture });
    }),
    page.route("**/api/heat**", (route) => {
      heatUrl = route.request().url();
      return route.fulfill({ json: heatFixture });
    }),
    page.route("**/api/provinces", (route) =>
      route.fulfill({
        json: {
          type: "FeatureCollection",
          features: [
            place("48", "Đà Nẵng", "Da Nang", null, "city", 16.07, 108.22, 0.2),
            place("hoang-sa", "Đặc khu Hoàng Sa (TP Đà Nẵng)", "Hoang Sa Special Zone (Da Nang)", "48", "archipelago", 16.45, 111.61, 0.08),
            place("56", "Khánh Hòa", "Khanh Hoa", null, "province", 12.25, 109.19, 0.2),
            place("truong-sa", "Đặc khu Trường Sa (tỉnh Khánh Hòa)", "Truong Sa Special Zone (Khanh Hoa)", "56", "archipelago", 9.9, 114.35, 0.1),
          ],
        },
      }),
    ),
    page.route("**/api/stats**", (route) => {
      statsUrl = route.request().url();
      return route.fulfill({ json: statsFixture });
    }),
    page.route("**/api/meta", (route) => route.fulfill({ json: metaFixture })),
    page.route("**/api/fwi**", (route) => route.fulfill({ json: fwiFixture })),
  ]);
}

function place(
  code: string,
  nameVi: string,
  nameEn: string,
  parentId: string | null,
  kind: string,
  lat: number,
  lon: number,
  size: number,
) {
  return {
    type: "Feature",
    properties: { id: code, code, province_code: code, name_vi: nameVi, name_en: nameEn, parent_id: parentId, kind },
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
  // Keep relative freshness deterministic while the FIRMS sync and public hotspot dates differ.
  await page.clock.setFixedTime(new Date("2026-12-09T08:00:00Z"));
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("landcover-note")).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.locator("link[rel='alternate'][hreflang='en']")).toHaveAttribute("href", "https://chayrung.vn/");
  await expect(page.locator("meta[name='description'][lang='vi']")).toHaveAttribute("content", copy.vi.pageDescription);
  await expect(page.locator("meta[name='description'][lang='en']")).toHaveAttribute("content", copy.en.pageDescription);
  expect(await page.locator("footer.site-footer").textContent()).toContain("Orange Cloud");
  await expect(page.locator("footer.site-footer a[href='https://www.linkedin.com/in/sycule/']")).toHaveText("Lê Sỹ Cường");
  await expect(page.locator("footer.site-footer")).toContainText("Dự án phi lợi nhuận");
  await expect(page.locator("footer.site-footer a")).toHaveCount(7);
  await expect(page.locator("footer.site-footer a[href='/mcp']")).toHaveText("MCP · Hợp tác và tài trợ");
  await expect(page.locator("footer.site-footer a[href='https://orangecloud.vn/']")).toHaveCount(1);
  expect(await page.getByTestId("plain-answer").textContent()).toContain("chưa phải đám cháy đã có người kiểm tra");
  expect(await page.getByTestId("plain-answer").textContent()).toContain("not a fire someone has checked");
  await expect(page.getByTestId("firms")).toHaveText(copy.vi.firms);
  await expect(page.getByTestId("forecast-disclaimer")).toHaveText(copy.vi.forecastDisclaimer);
  await expect(page.getByTestId("forecast")).toContainText("Chỉ số mô hình FWI");
  await expect(page.getByTestId("forecast-status")).toHaveText("");
  await expect(page.getByTestId("forecast-toggle")).toBeEnabled();
  await expect(page.getByTestId("forecast-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("fwi-legend").locator("li")).toHaveCount(5);
  await expect(page.locator(".fresh")).toContainText(copy.vi.updated);
  await expect(page.locator(".slider-label")).toContainText(copy.vi.until);
  await expect(page.locator(".fresh")).toContainText(copy.vi.updated);
  const creditBox = await page.getByTestId("credit-toggle").boundingBox();
  expect(creditBox && creditBox.width).toBeLessThan(80);
  await expect(page.getByTestId("credit-body")).toBeHidden();
  await page.getByTestId("credit-toggle").click();
  await expect(page.getByTestId("credit-body")).toContainText(copy.vi.gibsLead);
  await expect(page.getByTestId("credit-body")).toContainText(GIBS_ACKNOWLEDGEMENT);
  await expect(page.getByTestId("credit-body")).toContainText(copy.vi.terrainLead);
  await expect(page.getByTestId("credit-body")).toContainText("U.S. Geological Survey");
  await expect(page.getByTestId("flat")).toBeEnabled();
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("flat")).toHaveText(copy.vi.flatAction);
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-label", copy.vi.reliefPressed);
  await page.getByText(copy.vi.sources, { exact: true }).click();
  await expect(page.getByTestId("sources")).toContainText(copy.vi.gibsLead);
  await expect(page.getByTestId("sources")).toContainText(GIBS_ACKNOWLEDGEMENT);
  await expect(page.getByTestId("sources")).toContainText(copy.vi.terrainLead);
  await expect(page.getByTestId("sources")).toContainText("U.S. Geological Survey");
  await expect(page.getByTestId("sources")).not.toContainText(copy.vi.reliefOff);
  await expect(page.getByTestId("sources")).not.toContainText("Copernicus DEM");
  await expect(page.getByTestId("sources")).toContainText("Điểm nhiệt từ NASA FIRMS.");
  await expect(page.getByTestId("sources")).toContainText(
    "We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS)",
  );
  await expect(page.getByTestId("sources")).toContainText("Dữ liệu mở của NASA Earthdata");
  await expect(page.getByTestId("sources")).not.toContainText("NASA Earthdata open data");
  await expect(page.getByTestId("sources")).not.toContainText("Published Forestry Canada");
  await expect(page.getByTestId("sources")).toContainText("ESA WorldCover");
  await expect(page.getByTestId("sources")).toContainText("Nguyễn Ngọc Thạch");
  await expect(page.getByTestId("sources").locator("a[href='https://doi.org/10.25073/2588-1094/vnuees.4088']")).toBeVisible();
  await expect(page.getByTestId("sources")).not.toContainText("ECMWF");
  await expect(page.getByTestId("sources")).toContainText("Ranh giới tỉnh Việt Nam");
  await expect(page.getByTestId("sources")).toContainText("ODbL-1.0");
  await expect(page.getByTestId("sources")).toContainText("/data/provinces.geojson");
  await expect(page.getByTestId("sources")).toContainText("/data/provinces_with_fires.geojson");
  await expect(page.getByTestId("total-heat")).toContainText("Vừa");
  await expect(page.getByTestId("total-heat")).not.toContainText("FRP");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("updated")).toHaveText("7 tuần trước");
  await expect(page.getByTestId("updated")).toHaveAttribute("datetime", "2026-10-18T00:05:00.000Z");
  await expect(page.getByTestId("updated")).toHaveAttribute("title", /18.*2026/);
  await expect(page.getByTestId("updated")).toHaveAttribute("title", /UTC\+7/);
  await expect(page.locator("main")).toHaveCount(1);
  await expect(page.getByTestId("truncation")).toHaveText(copy.vi.showingColumns.replaceAll("{total}", "17764"));
  await expect(page.getByTestId("cursor")).toBeDisabled();
  await expect(page.getByTestId("cursor-note")).toHaveText(copy.vi.cursorOff);
  await expect(page.getByTestId("empty")).toBeHidden();
  await expect(page.getByTestId("total")).toHaveText("4");
  await expect(page.getByTestId("lang-vi")).toHaveAttribute("aria-label", copy.vi.langVi);
  expect(copy.vi.langVi).toContain("VI");
  expect(copy.vi.langEn).toContain("EN");
  expect(detectionUrl).toContain("limit=5000");
  expect(heatUrl).toContain("cell=0.25");
  await expect.poll(() => page.locator("#map").getAttribute("data-view-max-zoom")).toBe("10");
  await expect.poll(async () => Number(await page.locator("#map").getAttribute("data-north"))).toBeGreaterThanOrEqual(22);
  await expect.poll(async () => Number(await page.locator("#map").getAttribute("data-pitch"))).toBeGreaterThan(50);
  await expect(page.locator("[data-testid='province-list'] [data-code='48']")).toContainText("Đà Nẵng");
  const names = await page.getByTestId("island-buttons").locator(".chart-label").allTextContents();
  expect(names).toEqual(["Đặc khu Hoàng Sa (TP Đà Nẵng)", "Đặc khu Trường Sa (tỉnh Khánh Hòa)"]);
  const body = (await page.locator("body").innerText()).toLowerCase();
  expect(body).not.toContain(["eo", "xcloudless"].join(""));
  expect(body).not.toContain(["eo", "x.at"].join(""));
  await page.getByTestId("flat").click();
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("flat")).toHaveText(copy.vi.reliefAction);
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-label", copy.vi.flatPressed);
  await expect(page.getByTestId("sources")).toContainText(copy.vi.terrainFlat);
  await expect(page.getByTestId("sources")).not.toContainText("U.S. Geological Survey");
  await expect(page.getByTestId("credit-body")).not.toContainText("U.S. Geological Survey");
});

test("english toggle, artistic credit, focus, and tap size", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  const english = page.getByTestId("lang-en");
  const box = await english.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("skip")).toHaveText(copy.vi.skip);
  await expect(page.getByTestId("skip")).toBeFocused();
  const outline = await page.getByTestId("skip").evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).not.toBe("none");
  await english.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByText(copy.en.sources, { exact: true }).click();
  await expect(page.getByTestId("sources")).toContainText("Hotspots in forest from NASA FIRMS.");
  await expect(page.getByTestId("sources")).toContainText("NASA Earthdata open data");
  await expect(page.getByTestId("sources")).not.toContainText("Published Forestry Canada");
  await expect(page.getByTestId("firms")).toHaveText(copy.en.firms);
  await expect(page.locator("[data-code='hoang-sa']")).toContainText("Hoang Sa Special Zone (Da Nang)");
  await expect(page.locator("[data-code='hoang-sa']")).toContainText("1 point");
  await expect(page.locator(".pill[data-province='hoang-sa']")).toContainText("Hoang Sa Special Zone (Da Nang)");
  await expect(page.locator(".pill[data-province='hoang-sa']")).toHaveText(/^Hoang Sa Special Zone \(Da Nang\) · [\d,]+ hotspots?$/);
  await page.getByTestId("mode-artistic").click();
  await page.getByTestId("credit-toggle").click();
  await expect(page.getByTestId("credit-body")).toContainText(copy.en.artisticLead);
  await expect(page.getByTestId("credit-body")).toContainText(GIBS_ACKNOWLEDGEMENT);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("credit-body")).toBeHidden();
  await page.getByTestId("mode-satellite").click();
  await page.getByTestId("credit-toggle").click();
  await expect(page.getByTestId("credit-body")).toContainText(copy.en.gibsLead);
  await expect(page.getByTestId("credit-body")).toContainText(GIBS_ACKNOWLEDGEMENT);
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator("#map canvas").first().getAttribute("aria-label")).toBe(copy.en.mapLabel);
  await page.getByTestId("lang-vi").click();
  await expect.poll(() => page.locator("#map canvas").first().getAttribute("aria-label")).toBe(copy.vi.mapLabel);
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("forecast-status")).toHaveText("");
  const province = page.locator("[data-testid='province-list'] [data-code='48']");
  const provinceBox = await province.boundingBox();
  expect(provinceBox?.height).toBeGreaterThanOrEqual(44);
  await province.click();
  await expect(page.getByTestId("detail")).toContainText("Da Nang");
  const sheet = await page.getByTestId("sheet").boundingBox();
  expect(sheet && sheet.x).toBeGreaterThan(700);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("detail")).toBeHidden();
});

async function visibleMapShare(page: Page): Promise<number> {
  return page.evaluate(() => {
    const map = document.querySelector("#map");
    const sheet = document.querySelector("[data-testid='sheet']");
    if (!(map instanceof HTMLElement) || !(sheet instanceof HTMLElement)) return 0;
    const mapBox = map.getBoundingClientRect();
    const sheetBox = sheet.getBoundingClientRect();
    return (sheetBox.y - mapBox.y) / window.innerHeight;
  });
}

test("mobile map keeps most of the screen in both languages", async ({ page }) => {
  await mockApi(page);
  const sizes = [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.goto("/?legacy3d=1");
    await expect(page.locator("[data-testid='province-list'] [data-code='48']")).toContainText("Đà Nẵng");
    expect(await visibleMapShare(page)).toBeGreaterThanOrEqual(0.6);
    expect(await documentFits(page)).toBe(true);
    for (const id of ["lang-vi", "lang-en", "about-link", "help"]) {
      expect(await headerControlFits(page, id)).toBe(true);
    }
    await expect(page.getByTestId("lang-vi")).toHaveText("VI");
    await expect(page.getByTestId("lang-en")).toHaveText("EN");
    await expect(page.getByTestId("about-link")).toHaveText(copy.vi.aboutLink);
    expect(await wordmarkFits(page)).toBe(true);
    expect(await boxesOverlap(page, "fire-tour", "playhead-label")).toBe(false);
    await page.getByTestId("lang-en").click();
    await expect(page.locator("[data-testid='province-list'] [data-code='48']")).toContainText("Da Nang");
    expect(await visibleMapShare(page)).toBeGreaterThanOrEqual(0.6);
    expect(await documentFits(page)).toBe(true);
    for (const id of ["lang-vi", "lang-en", "about-link", "help"]) {
      expect(await headerControlFits(page, id)).toBe(true);
    }
    await expect(page.getByTestId("about-link")).toHaveText(copy.en.aboutLink);
    expect(await wordmarkFits(page)).toBe(true);
    expect(await boxesOverlap(page, "fire-tour", "playhead-label")).toBe(false);
    await page.getByTestId("lang-vi").click();
  }
});

async function wordmarkFits(page: Page): Promise<boolean> {
  return page.locator(".wordmark").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.width >= 70 && rect.left >= -0.5 && rect.right <= window.innerWidth + 0.5 && rect.bottom <= window.innerHeight + 0.5;
  });
}

async function boxesOverlap(page: Page, a: string, b: string): Promise<boolean> {
  const first = await page.getByTestId(a).boundingBox();
  const second = await page.getByTestId(b).boundingBox();
  if (!first || !second || first.width < 1 || second.width < 1) return false;
  return first.x < second.x + second.width - 1 && first.x + first.width > second.x + 1 && first.y < second.y + second.height - 1 && first.y + first.height > second.y + 1;
}

async function documentFits(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

async function headerControlFits(page: Page, testId: string): Promise<boolean> {
  return page.getByTestId(testId).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const fullyInside =
      rect.width >= 44 &&
      rect.height >= 44 &&
      rect.left >= -0.5 &&
      rect.top >= -0.5 &&
      rect.right <= window.innerWidth + 0.5 &&
      rect.bottom <= window.innerHeight + 0.5 &&
      element.scrollWidth <= element.clientWidth + 1;
    return fullyInside;
  });
}

function box(code: string, nameVi: string, nameEn: string, lat: number, lon: number, size: number) {
  return place(code, nameVi, nameEn, null, "province", lat, lon, size);
}

test("truncated fixture says showing X of Y and requests a heat cell", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  const notice = page.getByTestId("truncation");
  await expect(notice).toHaveText(copy.vi.showingColumns.replaceAll("{total}", "17764"));
  expect(detectionUrl).toContain("limit=5000");
  expect(heatUrl).toContain("cell=0.25");
  expect(heatUrl).not.toMatch(/cell=(?!0\.1|0\.25|0\.5)/);
  await page.locator("[data-preset='30d']").click();
  await expect(notice).toHaveText(copy.vi.showingColumns.replaceAll("{total}", "17764"));
  expect(heatUrl).toContain("cell=0.25");
  await expect(page.getByTestId("cursor")).toBeDisabled();
  await page.getByTestId("lang-en").click();
  await expect(notice).toHaveText(copy.en.showingColumns.replaceAll("{total}", "17764"));
});

test("mobile bottom sheet and smaller demo banner", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/?demo=1&legacy3d=1");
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
  await page.route("**/api/detections**", (route) =>
    route.fulfill({ json: { total: 0, truncated: false, cols, rows: [] } }),
  );
  await page.route("**/api/provinces", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features: [] } }),
  );
  await page.route("**/api/stats**", (route) =>
    route.fulfill({ json: { last_updated: "2026-10-18T03:00:00Z", provinces: [] } }),
  );
  await page.route("**/api/meta", (route) => route.fulfill({ json: { sources: [] } }));
  await page.route("**/api/fwi**", (route) => route.fulfill({ json: fwiFixture }));
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("island-pair")).toBeHidden();
});

test("a rejected range does not say to check the network", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 400, json: { error: "invalid_range", param: "to" } }));
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("status")).toHaveText(copy.vi.errorRange);
  await expect(page.getByTestId("status")).not.toContainText("mạng");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("status")).toHaveText(copy.en.errorRange);
});

test("failed api does not fall back to demo data", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, body: "down" }));
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("status")).toHaveText(copy.vi.error);
  await expect(page.getByTestId("forecast-status")).toHaveText(copy.vi.forecastError);
});

test("forecast shows a short loading line, then the missing line", async ({ page }) => {
  await mockApi(page);
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/fwi**", async (route) => {
    await gate;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        status: "unavailable",
        reason: "weather_grids_missing",
        cell_cols: ["lon", "lat", "fwi", "class"],
        days: [{ day: "2026-10-18", available: false, spin_up: false, source: null, cells: [] }],
      }),
    });
  });
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("forecast-status")).toHaveText(copy.vi.forecastLoading);
  release();
  await expect(page.getByTestId("forecast-status")).toHaveText(copy.vi.forecastMissing);
  await expect(page.getByTestId("forecast-toggle")).toBeDisabled();
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("forecast")).toContainText("FWI model index");
  await expect(page.getByTestId("forecast-status")).toHaveText(copy.en.forecastMissing);
});

test("hides heat when it is missing or zero", async ({ page }) => {
  await page.route("**/api/detections**", (route) =>
    route.fulfill({
      json: {
        total: 1,
        truncated: false,
        cols,
        rows: [[21.03, 105.85, 0, "n", "N", new Date().toISOString(), "TT"]],
      },
    }),
  );
  await page.route("**/api/provinces", (route) =>
    route.fulfill({
      json: { type: "FeatureCollection", features: [box("TT", "Tỉnh Thử", "Test Province", 21.03, 105.85, 0.2)] },
    }),
  );
  await page.route("**/api/stats**", (route) =>
    route.fulfill({
      json: {
        last_updated: "2026-10-18T03:00:00Z",
        total: 1,
        provinces: [{ province_code: "TT", count: 1, frp_sum: 0 }],
      },
    }),
  );
  await page.route("**/api/meta", (route) => route.fulfill({ json: { sources: [] } }));
  await page.route("**/api/fwi**", (route) => route.fulfill({ json: fwiFixture }));
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("total-heat")).toBeHidden();
  const row = await page.getByRole("button", { name: "Tỉnh Thử" }).innerText();
  expect(row).not.toContain("0");
  expect(row).not.toContain(copy.vi.heat);
  await page.getByRole("button", { name: "Tỉnh Thử" }).click();
  const detail = await page.getByTestId("detail").innerText();
  expect(detail).not.toContain(copy.vi.heat);
  expect(detail).not.toContain("FRP");
  expect(detail).not.toContain("Suomi NPP");
  expect(detail).toContain("Khá chắc");
  expect(detail).not.toContain("bình thường");
  expect(detail).not.toContain(`${copy.vi.confidence} n`);
});

test("info popovers explain terms in both languages", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  const pop = page.getByTestId("popover");
  await page.getByTestId("info-frp").click();
  await expect(pop).toBeVisible();
  await expect(pop).toContainText(copy.vi.infoFrp);
  await expect(page.getByTestId("info-frp")).toHaveAttribute("aria-label", copy.vi.infoFrpLabel);
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();
  await page.getByTestId("info-detection").click();
  await page.locator("h1").click();
  await expect(pop).toBeHidden();
  await page.getByTestId("info-confidence").click();
  await page.getByTestId("popover-close").click();
  await expect(pop).toBeHidden();
  await page.getByTestId("lang-en").click();
  const ids = [
    "info-frp",
    "info-detection",
    "info-window",
    "info-mode",
    "info-islands",
    "info-fresh",
    "info-confidence",
    "info-timeline",
    "info-builtup",
  ] as const;
  const keys = [
    "infoFrp",
    "infoDetection",
    "infoWindow",
    "infoMode",
    "infoIslands",
    "infoFresh",
    "infoConfidence",
    "infoTimeline",
    "infoBuiltup",
  ] as const;
  for (let index = 0; index < ids.length; index += 1) {
    await page.getByTestId(ids[index]).click();
    await expect(pop).toContainText(copy.en[keys[index]].replaceAll("{km}", "5"));
    await expect(page.getByTestId(ids[index])).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(pop).toBeHidden();
  }
});

test("info popover stays on a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  await page.getByTestId("info-window").click();
  const pop = page.getByTestId("popover");
  await expect(pop).toBeVisible();
  await expect(pop).toContainText(copy.vi.infoWindow);
  const box = await pop.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  expect(box!.y + box!.height).toBeLessThanOrEqual(845);
  await page.getByTestId("popover-close").click();
  await expect(pop).toBeHidden();
});

test("guided tour walks the vietnamese steps once", async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    if (sessionStorage.getItem("keep-tour") === "1") return;
    localStorage.removeItem("firetrace-tour");
  });
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  const tour = page.getByTestId("tour");
  await expect(tour).toBeVisible();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourModeTitle);
  await expect(page.getByTestId("tour-body")).toHaveText(copy.vi.tourModeBody);
  await expect(page.getByTestId("tour-back")).toBeDisabled();
  await expect(page.getByTestId("tour-step")).toHaveText("Bước 1/9");
  for (let step = 1; step < 9; step += 1) {
    await page.getByTestId("tour-next").click();
    await expect(page.getByTestId("tour-step")).toHaveText(`Bước ${step + 1}/9`);
  }
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourRiskTitle);
  await expect(page.getByTestId("tour-next")).toHaveText(copy.vi.tourDone);
  await page.getByTestId("tour-back").click();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourForecastTitle);
  await page.getByTestId("tour-next").click();
  await page.getByTestId("tour-next").click();
  await expect(tour).toBeHidden();
  await page.evaluate(() => sessionStorage.setItem("keep-tour", "1"));
  await page.reload();
  await expect(tour).toBeHidden();
  await page.getByTestId("lang-en").click();
  await page.getByTestId("help").click();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.en.tourModeTitle);
  await expect(page.getByTestId("tour-next")).toHaveText(copy.en.tourNext);
  const skip = page.getByTestId("tour-skip");
  await expect(skip).toBeVisible();
  await skip.scrollIntoViewIfNeeded();
  await skip.click();
  await expect(tour).toBeHidden();
});

test("five year preset loads the full calendar period and the disclaimer is on the map", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("disclaimer")).toHaveText(copy.vi.disclaimer);
  await expect(page.getByTestId("about-link")).toHaveText(copy.vi.aboutLink);
  const history = rangeFor("5y");
  const newest = mapWindow("5y", 1);
  const oldest = mapWindow("5y", 0);
  await page.getByTestId("preset-5y").click();
  await expect.poll(() => statsUrl).toContain(`from=${history.from}`);
  await expect.poll(() => statsUrl).toContain(`to=${history.to}`);
  await expect.poll(() => detectionUrl).toContain(`from=${newest.from}`);
  await expect.poll(() => detectionUrl).toContain(`to=${newest.to}`);
  await expect(page.getByTestId("cursor-note")).toHaveText(copy.vi.cursorOff);
  await expect(page.getByTestId("cursor")).toBeDisabled();
  await expect(page.getByTestId("play")).toBeDisabled();
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("disclaimer")).toHaveText(copy.en.disclaimer);
});

test("about is the worker page in one language at a time", async ({ page }) => {
  await page.goto("/about");
  await expect(page.locator("#app")).toHaveAttribute("data-hydrate", "page");
  await expect(page.locator("#app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.getByTestId("about")).toBeVisible();
  await expect(page.getByTestId("about")).toContainText("Đây không phải dịch vụ cảnh báo chính thức");
  await expect(page.getByTestId("about")).not.toContainText("This is not an official warning service");
  await expect(page.getByTestId("about-sources")).toContainText(GIBS_ACKNOWLEDGEMENT);
  await expect(page.getByTestId("about-sources")).toContainText("© OpenStreetMap contributors © OpenMapTiles © OpenFreeMap");
  await expect(page.getByTestId("about-contact")).toContainText("114 (cứu hỏa)");
  await expect(page.getByTestId("about-contact")).not.toContainText(" / fire");
  await expect(page.getByTestId("about")).toContainText("DỰ ÁN PHI LỢI NHUẬN");
  await expect(page.getByTestId("about-donate-vi")).toBeVisible();
  await expect(page.getByTestId("about-donate-vi")).toHaveAttribute("href", "https://buymeacoffee.com/sycule");
  await expect(page.getByTestId("about-email-vi")).toHaveAttribute("href", "mailto:info@orangecloud.vn");
  await expect(page.getByTestId("about-donate-en")).toBeHidden();
  await expect(page.getByTestId("home-link")).toHaveAttribute("href", "/");
  await page.getByTestId("about-lang").click();
  const english = page.locator("div[data-lang='en']");
  await expect(english).toBeVisible();
  await expect(english).toContainText("This is not an official warning service");
  await expect(english).toContainText("call 114 (fire)");
  await expect(english).toContainText("NONPROFIT PROJECT");
  await expect(page.getByTestId("about-donate-en")).toBeVisible();
  await expect(page.getByTestId("about-donate-en")).toHaveAttribute("href", "https://buymeacoffee.com/sycule");
  await expect(page.getByTestId("about-email-en")).toHaveAttribute("href", "mailto:info@orangecloud.vn");
  await expect(page.getByTestId("about-donate-vi")).toBeHidden();
  await expect(page.getByTestId("about")).toBeHidden();
});

test("a special zone links to its zone page", async ({ page }) => {
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  await page.getByTestId("island-buttons").locator("[data-code='hoang-sa']").click();
  await expect(page.getByTestId("province-page")).toHaveText(copy.vi.zonePage);
  await expect(page.getByTestId("province-page")).not.toContainText("trang tỉnh");
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("province-page")).toHaveText(copy.en.zonePage);
  await expect(page.getByTestId("province-page")).not.toContainText("province page");
});

test("a stats or meta failure shows updating, then recovers without a reload", async ({ page }) => {
  test.setTimeout(30_000);
  let statsHits = 0;
  let metaHits = 0;
  await mockApi(page);
  // Use a complete four-observation sample matching the recovering statistics.
  const sample=detectionsFixture as {rows:unknown[][]};
  const rows=[...sample.rows,[16.1,108.2,4.5,"n","N","2024-02-02T00:00:00Z","48"],[16.2,108.3,1,"n","N","2024-02-03T00:00:00Z",null]];
  await page.route("**/api/detections**",r=>r.fulfill({json:{...sample,rows,total:rows.length,truncated:false}}));
  await page.route("**/api/stats**", (route) => {
    statsHits += 1;
    if (statsHits >= 3) return route.fulfill({ json: statsFixture });
    return route.fulfill({ status: 503, headers: { "Retry-After": "30" }, body: "busy" });
  });
  await page.route("**/api/meta**", (route) => {
    metaHits += 1;
    if (metaHits >= 3) return route.fulfill({ json: metaFixture });
    return route.fulfill({ status: 503, headers: { "Retry-After": "30" }, body: "busy" });
  });
  await page.goto("/?legacy3d=1");
  await expect(page.locator("[data-testid='province-list'] [data-code='48']")).toContainText("Đà Nẵng");
  await expect(page.getByTestId("status")).toHaveText(copy.vi.updating);
  await expect(page.getByTestId("status")).not.toHaveText(copy.vi.error);
  // A complete observation response is already usable during a stats outage.
  await expect(page.getByTestId("total")).toHaveText("4");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect.poll(()=>Math.min(statsHits,metaHits),{timeout:20_000}).toBeGreaterThanOrEqual(3);
  await expect(page.getByTestId("total")).toHaveText("4");
  await expect(page.getByTestId("status")).not.toHaveText(copy.vi.updating);
  await expect(page.getByTestId("status")).not.toHaveText(copy.vi.error);
  expect(statsHits).toBeGreaterThanOrEqual(3);
  expect(metaHits).toBeGreaterThanOrEqual(3);
});

test("a detection fallback labels the five year total", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/stats**", (route) => {
    const stats = structuredClone(statsFixture) as { totals_from?: string };
    stats.totals_from = "detections";
    return route.fulfill({ json: stats });
  });
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("stats-fallback")).toBeHidden();
  await page.getByTestId("preset-5y").click();
  await expect(page.getByTestId("stats-fallback")).toHaveText(copy.vi.fallbackTotals);
  await page.setViewportSize({ width: 390, height: 844 });
  const box = await page.getByTestId("stats-fallback").boundingBox();
  expect(box).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  const clipped = await page.getByTestId("stats-fallback").evaluate((element) => element.scrollWidth > element.clientWidth + 1);
  expect(clipped).toBe(false);
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("stats-fallback")).toHaveText(copy.en.fallbackTotals);
});

test("a detection opens the Sơn La record and leaves burned area empty", async ({ page }) => {
  const seen = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const timeUtc = seen.toISOString();
  const shifted = new Date(seen.getTime() + 7 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  const timeUtc7 = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}+07:00`;
  await mockApi(page);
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
  const meta = structuredClone(loadFixture("meta.json")) as { freshness: { latest_detection_utc: string } };
  meta.freshness.latest_detection_utc = timeUtc;
  await page.route("**/api/meta", (route) => route.fulfill({ json: meta }));
  await page.route("**/api/provinces", (route) =>
    route.fulfill({
      json: {
        type: "FeatureCollection",
        features: [place("14", "Sơn La", "Son La", null, "province", 21.5, 104.18, 0.4)],
      },
    }),
  );
  await page.route("**/api/fire/det-muong-la", (route) =>
    route.fulfill({
      json: {
        id: "det-muong-la",
        time_utc: timeUtc,
        time_utc7: timeUtc7,
        sensor: "VIIRS · Suomi NPP",
        confidence: "n",
        frp: 12.4,
        display_lat: 21.5,
        display_lon: 104.18,
        province_name_vi: "Sơn La",
        province_name_en: "Son La",
        district: "Huyện Mường La",
        commune_vi: "Xã Chiềng Công",
        commune_en: "Chieng Cong commune",
        forest_type_vi: "rừng cây",
        forest_type_en: "tree cover",
        label_vi: "điểm nhiệt trong vùng rừng",
        label_en: "hotspot in forest",
        weather: { temp_c: 29, rh_pct: 41, wind_ms: 6, precip_mm: 0, attribution: "NASA POWER" },
        imagery: {
          before: {
            source: "sentinel-2",
            date: "2023-04-02",
            url: "https://example.com/before.jpg",
            thumbnail_url: "https://example.com/before.jpg",
          },
          after: {
            source: "gibs",
            date: "2023-04-13",
            url: "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?TIME=2023-04-13",
            thumbnail_url: "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?TIME=2023-04-13",
          },
        },
        burned_area_ha: null,
        news: [{ url: "https://kiemlam.org.vn/muong-la", summary: "Báo cáo ngắn", source_name: "Kiểm lâm" }],
        attribution: { gibs: "NASA GIBS", power: "NASA POWER" },
        verified_fire_id: "demo-nghe-an",
      },
    }),
  );
  await page.goto("/?legacy3d=1");
  await page.getByRole("button", { name: "Sơn La" }).click();
  await expect(page.getByTestId("historical-note")).toContainText("Ghi nhận lịch sử");
  await expect(page.getByTestId("historical-note")).toContainText("Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017)");
  await expect(page.getByTestId("historical-note")).toContainText("mức dễ cháy");
  await expect(page.getByTestId("historical-note")).not.toContainText("327");
  await expect(page.getByTestId("historical-note")).not.toContainText("1.005,9");
  await expect(page.getByTestId("historical-note")).not.toContainText("Bắc Yên");
  await expect(page.getByTestId("historical-note").locator("a")).toHaveAttribute("href", "https://doi.org/10.25073/2588-1094/vnuees.4088");
  await page.getByTestId("fire-link").click();
  await expect(page.getByTestId("fire-card")).toBeVisible();
  await expect(page.getByTestId("fire-label")).toHaveText("○ Điểm nhiệt — chưa xác minh · điểm nhiệt trong vùng rừng");
  await expect(page.getByTestId("fire-place")).toContainText("Sơn La");
  await expect(page.getByTestId("fire-place")).toContainText("xã Chiềng Công");
  await expect(page.getByTestId("fire-place")).toContainText("Huyện Mường La");
  await expect(page.getByTestId("fire-time")).toContainText("ngày trước");
  await expect(page.getByTestId("fire-time")).toHaveAttribute("title", /UTC\+7/);
  await expect(page.getByTestId("fire-deep-dive")).toBeVisible();
  await expect(page.getByTestId("fire-deep-dive")).toHaveText(copy.vi.fireDeepDive);
  await expect(page.getByTestId("fire-deep-dive")).toHaveAttribute("href", "/fire/demo-nghe-an");
  await expect(page.getByTestId("fire-confidence")).toHaveText("Khá chắc");
  await expect(page.getByTestId("fire-heat-level")).toContainText("Vừa");
  await expect(page.getByTestId("fire-tech")).not.toHaveAttribute("open");
  await page.getByTestId("fire-tech").locator("summary").click();
  await expect(page.getByTestId("fire-time-local")).toContainText(timeUtc7);
  await expect(page.getByTestId("fire-sensor")).toContainText("VIIRS · Suomi NPP");
  await expect(page.getByTestId("fire-heat")).toContainText("12.4");
  await expect(page.getByTestId("fire-confidence-raw")).toHaveText("n");
  await expect(page.getByTestId("fire-forest")).toHaveText("rừng cây");
  await expect(page.getByTestId("fire-susceptibility")).toHaveText(copy.vi.noData);
  await page.getByTestId("fire-fields").getByRole("button", { name: copy.vi.infoSusceptibilityLabel }).click();
  await expect(page.getByTestId("popover-body")).toContainText("IIIa");
  await expect(page.getByTestId("popover-body")).toContainText("nương rẫy");
  await expect(page.getByTestId("popover-body")).not.toContainText("1 là thấp nhất");
  await expect(page.getByTestId("popover-body")).not.toContainText("5 là cao nhất");
  await page.getByTestId("popover-close").click();
  await expect(page.getByTestId("fire-weather")).toContainText("29°C");
  await expect(page.getByTestId("fire-area")).toHaveText(copy.vi.noData);
  await expect(page.getByTestId("fire-card").locator("img")).toHaveCount(0);
  await expect(page.getByTestId("fire-observation")).toContainText("Nguồn quan sát điểm nhiệt: NASA FIRMS · VIIRS · Suomi NPP");
  await expect(page.getByTestId("fire-observation")).toContainText("Điểm nhiệt không tự xác nhận cháy rừng.");
  await expect(page.getByTestId("fire-observation").getByRole("link")).toHaveAttribute("href", "https://earthdata.nasa.gov/firms");
  await expect(page.getByTestId("fire-credit")).not.toContainText("NASA GIBS");
  await expect(page.getByTestId("fire-news")).toContainText("Báo cáo ngắn");
  await expect(page.getByTestId("fire-credit")).toContainText("NASA POWER");
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("fire-label")).toHaveText("○ Hotspot — unverified · hotspot in forest");
  await expect(page.getByTestId("fire-observation")).toContainText("Hotspot observation source: NASA FIRMS");
  await expect(page.getByTestId("fire-observation")).toContainText("A hotspot alone does not confirm a forest fire.");
  await expect(page.getByTestId("fire-card").locator("img")).toHaveCount(0);
  await expect(page.getByTestId("fire-area")).toHaveText("no data");
  await expect(page.getByTestId("fire-forest")).toHaveText("tree cover");
  await expect(page.getByTestId("fire-susceptibility")).toHaveText("no data");
  await page.getByTestId("fire-fields").getByRole("button", { name: copy.en.infoSusceptibilityLabel }).click();
  await expect(page.getByTestId("popover-body")).toContainText("IIIa");
  await expect(page.getByTestId("popover-body")).toContainText("swidden field");
  await expect(page.getByTestId("popover-body")).not.toContainText("1 is lowest");
  await expect(page.getByTestId("popover-body")).not.toContainText("5 is highest");
  await page.getByTestId("popover-close").click();
  await expect(page.getByTestId("historical-note")).toContainText("Historical record");
  await expect(page.getByTestId("historical-note")).toContainText("fire susceptibility");
  await expect(page.getByTestId("historical-note")).not.toContainText("1,005.9");
  await expect(page.getByTestId("historical-note")).not.toContainText("327");
  await expect(page.getByTestId("historical-note")).not.toContainText("21.5");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("sheet")).toHaveClass(/fire-open/);
  const sheet = await page.getByTestId("sheet").boundingBox();
  expect(sheet && sheet.y).toBeLessThan(844 * 0.5);
});

test("Sơn La cropland does not use an agricultural-burning label", async ({ page }) => {
  const seen = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const timeUtc = seen.toISOString();
  await mockApi(page);
  await page.route("**/api/detections**", (route) =>
    route.fulfill({
      json: {
        cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code", "id", "label"],
        rows: [[21.32, 103.91, 4.2, "h", "N", timeUtc, "14", "det-swidden", "agricultural_burning"]],
        total: 1,
        truncated: false,
        limit: 5000,
      },
    }),
  );
  const meta = structuredClone(loadFixture("meta.json")) as { freshness: { latest_detection_utc: string } };
  meta.freshness.latest_detection_utc = timeUtc;
  await page.route("**/api/meta", (route) => route.fulfill({ json: meta }));
  await page.route("**/api/provinces", (route) =>
    route.fulfill({
      json: {
        type: "FeatureCollection",
        features: [place("14", "Sơn La", "Son La", null, "province", 21.32, 103.91, 0.4)],
      },
    }),
  );
  await page.route("**/api/fire/det-swidden", (route) =>
    route.fulfill({
      json: {
        id: "det-swidden",
        label_vi: "Đốt nương rẫy",
        label_en: "Agricultural burning",
        label: "agricultural_burning",
        forest_type_vi: "đất trồng",
        forest_type_en: "cropland",
        forest_susceptibility: {
          type_vi: "nương rẫy",
          type_en: "swidden field",
          doi: "https://doi.org/10.25073/2588-1094/vnuees.4088",
        },
        burned_area_ha: null,
      },
    }),
  );
  await page.goto("/?legacy3d=1");
  await page.getByRole("button", { name: "Sơn La" }).click();
  await page.getByTestId("fire-link").click();
  await expect(page.getByTestId("fire-label")).toHaveText("○ Điểm nhiệt — chưa xác minh");
  await expect(page.getByTestId("fire-label")).not.toHaveText("Đốt nương rẫy");
  await expect(page.getByTestId("fire-susceptibility")).toHaveText("nương rẫy");
  await expect(page.getByTestId("fire-deep-dive")).toBeHidden();
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("fire-label")).toHaveText("○ Hotspot — unverified");
  await expect(page.getByTestId("fire-label")).not.toHaveText("Agricultural burning");
  await expect(page.getByTestId("fire-susceptibility")).toHaveText("swidden field");
});

test("shows the forest cover note while landcover is pending", async ({ page }) => {
  await mockApi(page);
  const detections = { ...(detectionsFixture as Record<string, unknown>), landcoverPending: true };
  const stats = { ...(statsFixture as Record<string, unknown>), landcoverPending: true };
  await page.route("**/api/detections**", (route) => route.fulfill({ json: detections }));
  await page.route("**/api/stats**", (route) => route.fulfill({ json: stats }));
  await page.goto("/?legacy3d=1");
  const note = page.getByTestId("landcover-note");
  await expect(note).toBeVisible();
  await expect(note).toHaveText(copy.vi.landcoverPending);
  await page.getByTestId("lang-en").click();
  await expect(note).toHaveText(copy.en.landcoverPending);
});

test("about editorial layout works on a narrow mobile screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/about");
  await expect(page.locator("main.about-page")).toBeVisible();
  await expect(page.getByTestId("about").locator(".about-hero")).toBeVisible();
  await expect(page.getByTestId("about").locator(".about-features li")).toHaveCount(3);
  const gallery = page.getByTestId("about").locator(".story-image");
  await expect(gallery).toHaveCount(8);
  await gallery.first().click();
  const viewer = page.locator("dialog.story-zoom");
  await expect(viewer).toBeVisible();
  await expect.poll(() => viewer.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(2700);
  await viewer.getByRole("button", { name: "Phóng to" }).click();
  await expect(viewer.locator("[aria-pressed]")).toHaveAttribute("aria-pressed", "true");
  await viewer.getByRole("button", { name: /Đóng/ }).click();
  await expect(viewer).toBeHidden();
  await expect(page.getByTestId("about-donate-vi")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByTestId("about-lang").click();
  await expect(page.getByTestId("about-donate-en")).toBeVisible();
  await expect(page.getByTestId("about-donate-vi")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("about methodology cites the paper and the holdout result", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByTestId("about")).toBeVisible();
  await expect(page.getByTestId("about").getByRole("heading", { name: "Phương pháp" })).toHaveText(copy.vi.aboutMethodTitle);
  await expect(page.getByTestId("about-citation")).toHaveText(copy.vi.aboutMethodCite);
  await expect(page.getByTestId("about-result")).toHaveText(copy.vi.aboutMethodResult);
  await page.getByTestId("about-lang").click();
  const english = page.locator("div[data-lang='en']");
  await expect(english).toBeVisible();
  await expect(english.getByRole("heading", { name: "Methodology" })).toHaveText(copy.en.aboutMethodTitle);
  await expect(page.getByTestId("about-result-en")).toHaveText(copy.en.aboutMethodResult);
  await mockApi(page);
  await page.getByTestId("home-link").click();
  await expect(page.getByTestId("forecast")).toContainText("FWI model index");
  await expect(page.getByTestId("ahp")).toHaveCount(0);
});

test("reduced motion disables the glow and uses a jump", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockApi(page);
  await page.goto("/?legacy3d=1");
  const animation = await page.getByTestId("glow").evaluate((element) => getComputedStyle(element).animationName);
  expect(animation).toBe("none");
  await page.locator("[data-testid='province-list'] [data-code='48']").click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.camera)).toBe("jump");
});

test("year presets only request suspects and public cases and restore short-period filters", async ({ page }) => {
  await mockApi(page);
  await page.route("**/api/incidents?**", route => route.fulfill({json:{items:[]}}));
  // Historical requests must use real points, even when a preview is truncated.
  await page.route("**/api/heat**", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("period")) return route.fallback();
    return route.fulfill({json:{points:[[108.22,16.07,12,"test-"+params.get("from"),"48"]]}});
  });
  const reads: URL[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (/^\/api\/(stats|detections|heat)$/.test(url.pathname) && !url.searchParams.has("period")) reads.push(url);
  });
  await page.goto("/");
  const scope = page.getByTestId("forest-scope");
  const all = scope.locator('input[value="all"]');
  const suspected = scope.locator('input[value="suspected"]');
  const verified = scope.locator('input[value="verified"]');
  await expect(all).toBeChecked();
  for (const period of ["1y","3y","5y"] as const) {
    const since = reads.length;
    await page.locator('[data-preset="'+period+'"]').click();
    await expect(scope.getByRole("checkbox")).toHaveCount(3);
    await expect(scope.locator('[value="source"]')).toBeChecked();
    await expect(all).toBeHidden();
    await expect(suspected).toBeChecked();
    await expect(verified).toBeChecked();
    await expect.poll(()=>reads.some(url => url.pathname === "/api/detections" &&
      url.searchParams.get("from") === rangeFor(period).from)).toBe(true);
    await expect.poll(()=>reads.slice(since).some(url => url.pathname === "/api/heat" &&
      url.searchParams.get("from") === rangeFor(period).from)).toBe(true);
    expect(reads.filter(url=>url.pathname==="/api/heat").every(url=>
      url.searchParams.get("format")==="points" && !url.searchParams.has("cell"))).toBe(true);
  }
  await suspected.uncheck();
  await expect(verified).toBeEnabled();
  await scope.locator('[value="source"]').uncheck();
  await expect(verified).toBeDisabled();
  await page.getByTestId("preset-3y").click();
  await expect(page.getByTestId("case-summary")).toHaveText(copy.vi.noVerified);
  await expect(suspected).not.toBeChecked();
  await expect(verified).toBeChecked();
  await suspected.check();
  await verified.uncheck();
  await expect(suspected).toBeDisabled();
  await page.locator('[data-preset="30d"]').click();
  await expect(all).toBeVisible();
  await expect(all).toBeChecked();
  await expect(suspected).toBeEnabled();
  await expect(verified).toBeEnabled();
  await verified.check();
  await page.getByTestId("preset-3y").click();
  await expect(verified).toBeChecked();
  await suspected.check();
  await page.locator('[data-preset="24h"]').click();
  await expect(verified).toBeChecked();
  await expect(suspected).not.toBeChecked();
  expect(reads.every(url=>url.searchParams.get("filter")==="selected")).toBe(true);
});

test("forest filters show suspects and verified forest cases together or separately", async ({ page }) => {
  await mockApi(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const summary = page.getByTestId("case-summary");
  const makeCase = (id: string, evidence_state: string, fire_kind = "unknown") => ({
    id, evidence_state, fire_kind, field_verified:fire_kind==="forest"?1:0, title: id, province_code: "48", lat: 16.07, lon: 108.22,
    observed_from: new Date().toISOString(), observed_to: new Date().toISOString(),
  });
  let failed = false, none = false;
  await page.route("**/api/incidents?**", route => {
    const params = new URL(route.request().url()).searchParams;
    if (failed) return route.fulfill({status:503,json:{error:"unavailable"}});
    if (none) return route.fulfill({json:{items:[]}});
    return route.fulfill({json:params.has("cursor") ? {items:[makeCase("forest","confirmed","forest")]} : {
      items:[makeCase("check","suspected"),makeCase("other","confirmed","other"),
        makeCase("unknown","confirmed"),makeCase("false","not_fire"),makeCase("unsure","insufficient")],
      next_cursor:"next"
    }});
  });
  await page.goto("/");
  const filters = page.getByTestId("forest-scope");
  const all = filters.getByLabel("Tất cả điểm nhiệt");
  const suspects = filters.getByLabel("Nghi vấn cháy rừng");
  const verified = filters.getByLabel("Cháy rừng đã xác minh");
  await expect(all).toBeChecked();
  await expect(page.getByTestId("total")).toHaveText(/^[0-9]+$/);
  expect(errors).toEqual([]);
  await verified.check();
  await expect(all).not.toBeChecked();
  await expect(summary).toHaveText("✓ Cháy rừng đã xác minh thực địa · 1");
  await expect(page.getByTestId("total")).toBeHidden();
  await page.locator('button[data-code="48"]').first().click();
  await expect(page.locator(".case-link")).toHaveCount(1);
  await expect(page.locator(".case-link")).toHaveAttribute("href","/vu-viec/forest");
  await suspects.check();
  await expect(verified).toBeChecked();
  await expect(summary).toContainText("? Hồ sơ nghi vấn · 1 · ✓ Cháy rừng đã xác minh thực địa · 1");
  await expect(page.locator(".case-link")).toHaveCount(2);
  await expect.poll(()=>detectionUrl).toContain("filter=selected");
  await verified.uncheck();
  await expect(summary).toContainText("? Hồ sơ nghi vấn · 1");
  await expect(page.locator(".case-link")).toHaveAttribute("href","/vu-viec/check");
  await suspects.uncheck();
  await expect(all).toBeChecked();
  await expect(summary).toBeHidden();
  none = true;
  await verified.check();
  await expect(summary).toContainText(copy.vi.noVerified);
  failed = true;
  await suspects.check();
  await expect(summary).toHaveText(copy.vi.casesFailed);
  await all.check();
  await expect(suspects).not.toBeChecked();
  await expect(verified).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("homepage opens the field report form", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  const report = page.getByRole("link", { name: "Ghi nhận vụ việc", exact: true });
  await expect(report).toBeInViewport();
  await expect(report).toHaveAttribute("href", "/ghi-nhan");
  await page.setViewportSize({ width: 360, height: 800 });
  await expect(report).toBeInViewport();
  await report.click();
  await expect(page).toHaveURL(/\/ghi-nhan$/);
  await expect(page.getByRole("heading", { name: "Gửi ghi nhận hiện trường" })).toBeVisible();
});

test("editorial home keeps map first and provides mobile province navigation", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockApi(page);
  await page.goto("/");
  await expect(page.locator(".home-editorial")).toBeVisible();
  await expect(page.locator("#home-hero-title")).toHaveText(copy.vi.homeMission);
  await expect(page.locator(".home-article-grid a")).toHaveCount(3);
  const credits = page.locator(".home-footer");
  await expect(credits).toBeVisible();
  await expect(credits.getByRole("link", { name: "Orange Cloud" })).toHaveAttribute("href", "https://orangecloud.vn/");
  await expect(credits.getByRole("link", { name: "Lê Sỹ Cường" })).toHaveAttribute("href", "https://www.linkedin.com/in/sycule/");
  await expect(credits).toContainText("Dự án phi lợi nhuận");
  await expect(page.locator(".home-mobile-nav")).toBeVisible();
  await page.getByTestId("home-provinces").click();
  await expect(page.getByTestId("home-province-search")).toBeFocused();
});

test("compact homepage keeps the map clear until filters or provinces are requested", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const panel = page.getByTestId("sheet");
  const map = page.locator("#map");
  for (const [width, height] of [[390,844], [320,568], [768,1024], [1024,768]]) {
    await page.setViewportSize({ width, height });
    await expect(panel).toBeHidden();
    await expect(map).toBeVisible();
    const box = (await map.boundingBox())!;
    expect(box.width).toBe(width);
    expect(box.height).toBeGreaterThan(height * 0.65);
    expect(await page.locator(".home-mobile-nav").evaluate(nav => nav.scrollWidth <= nav.clientWidth)).toBeTruthy();
    await page.getByTestId("home-filters").click();
    await expect(page.getByTestId("forest-scope")).toBeInViewport();
    const open = (await panel.boundingBox())!;
    const available = (await map.boundingBox())!;
    if (width <= 760) expect(available.y + available.height).toBeLessThanOrEqual(open.y + 1);
    else expect(available.x + available.width).toBeLessThanOrEqual(open.x + 1);
    await page.getByTestId("panel-close").click();
    await expect(panel).toBeHidden();
    await page.getByTestId("home-provinces").click();
    await expect(page.getByTestId("home-province-search")).toBeFocused();
    await page.locator(".province").first().click();
    await expect(page.getByTestId("detail").getByRole("heading").first()).toBeInViewport();
    await page.getByTestId("home-map").click();
    await expect(panel).toBeHidden();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(panel).toBeVisible();
  await expect(page.locator(".home-mobile-nav")).toBeHidden();
});

test("switches the regional base when a desktop window narrows", async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1350, height: 850 });
  const desktop = page.waitForResponse("**/region-v1.webp", { timeout: 5000 });
  await page.goto("/");
  expect((await desktop).ok()).toBeTruthy();
  const phone = page.waitForResponse("**/region-wide.webp", { timeout: 5000 });
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await phone).ok()).toBeTruthy();
  await expect(page.getByTestId("sheet")).toBeHidden();
});

for (const colorScheme of ["light", "dark"] as const) {
  test("advanced map panels keep readable contrast in " + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const mobile = colorScheme === "light";
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto(mobile ? "/" : "/?legacy3d=1");
    if (mobile) {
      await page.getByTestId("home-filters").click();
      await page.getByTestId("sheet-toggle").click();
      await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "full");
      const covered = await page.locator(".layers-toggle").evaluate(button => {
        const box = button.getBoundingClientRect();
        return !!document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest(".panel");
      });
      expect(covered).toBe(true);
    }
    await page.locator(".advanced-tools > summary").click();
    await expect(page.getByTestId("fwi-legend").locator("li")).toHaveCount(5);
    const failures = await page.evaluate(() => {
      const brightness = (rgb: string) => {
        const values = (rgb.match(/\d+/g) ?? []).slice(0, 3).map(x => {
          const c = Number(x) / 255;
          return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
        });
        return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
      };
      const problems: string[] = [];
      for (const panel of document.querySelectorAll(".forecast, .dock, .compare, .map-layer-panel, .map-news-popup, .disclaimer")) {
        const bg = getComputedStyle(panel).backgroundColor;
        if (matchMedia("(prefers-color-scheme: dark)").matches && brightness(bg) > .3) problems.push(panel.className);
        for (const node of [panel, ...panel.querySelectorAll("h2, .notice, .status, .forecast-credit, .fwi-legend li, .chip")]) {
          const style = getComputedStyle(node);
          const a = brightness(style.color);
          const surface = style.backgroundColor === "rgba(0, 0, 0, 0)" ? bg : style.backgroundColor;
          // Collapsed map controls have a transparent wrapper and an opaque button.
          if (surface === "rgba(0, 0, 0, 0)") continue;
          const b = brightness(surface);
          if ((Math.max(a,b)+.05)/(Math.min(a,b)+.05) < 4.5) problems.push(node.className + " " + style.color + " over " + bg);
        }
      }
      return problems;
    });
    expect(failures).toEqual([]);
  });
}

test("p0p1 map icons, independently toggled sources and mobile layout",async({page})=>{
 await mockApi(page);
 await page.route("**/api/detections**",route=>route.fulfill({json:{...(detectionsFixture as object),truncated:false,total:undefined}}));
 await page.route("**/api/pcccr/**",route=>{
   const day=route.request().url().split("/").pop()!;
   return route.fulfill({json:{day,points:[],fetched:new Date().toISOString(),total:0,forest:0}});
 });
 await page.setViewportSize({width:320,height:568});await page.goto("/");
 await page.locator('[data-preset="7d"]').click();
 const handle=page.getByTestId("dock-handle");
 await handle.locator("svg").click();
 await expect(handle).toHaveAttribute("aria-expanded","true");
 await page.getByTestId("dock-toggle").click();
 await page.getByTestId("home-filters").click();
 await expect.poll(async()=> (await page.locator("#map").boundingBox())!.height).toBeGreaterThan(170);
 await page.getByTestId("panel-close").click();
 await page.setViewportSize({width:844,height:390});
 const layers=page.locator(".layers-toggle");
 await layers.click();
 const firms=page.locator(".pc-controls").getByLabel(/FIRMS/);
 await firms.uncheck();
 await expect(page.locator(".pc-controls input").nth(1)).toBeChecked();
 await layers.click();
 await expect(page.locator(".map-layer-panel")).toBeHidden();
});

test("p0p1 monthly scopes isolate provinces and avoid duplicating confirmed cases",async({page})=>{
 await page.setViewportSize({width:320,height:568});
 await page.route("**/api/incidents**",route=>{
   const path=new URL(route.request().url()).pathname;
   return route.fulfill({json:path.endsWith("options")?{provinces:[{name:"Gia Lai",code:"52"}]}:path.endsWith("yearly")?
   {until:"2026-12-13",items:[{month:"01",province:"52",hotspots:20,pending:3,sourced:2,verified:1},{month:"02",province:"48",hotspots:51,pending:1,verified:2}]}:{items:[]}});
 });
 await page.goto("/vu-viec");
 await page.locator("summary").filter({hasText:"Thống kê theo tỉnh"}).click();
 const total=page.locator(".trend-table tr").nth(1).locator("td");
 await expect(total).toHaveText(["71","4","2","3"]);
 await page.getByLabel("Tỉnh, thành thống kê").selectOption("52");
 await expect(total).toHaveText(["20","3","2","1"]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
test("p0p1 field team sees ranked evidence but no admin metrics",async({page})=>{
 const shell=await page.request.get("/vu-viec");
 await page.route("**/kiem-lam",r=>r.fulfill({response:shell}));
 const now=new Date().toISOString();
 await page.route("**/api/**",route=>{
   const path=new URL(route.request().url()).pathname;
   return route.fulfill({json:path.endsWith("/me")?{email:"tester@example.test",memberships:[{province_code:"52",role:"reviewer",unit:"test"}]}:
     path.endsWith("/options")?{provinces:[{name:"Gia Lai",code:"52"}]}:
     path.endsWith("/review")?{items:[{id:"e",start:now,stories:[],detection_count:3,rank:21,recent:true,signals:{reports:2,passes:3,forest:1,urban:0,time:now,lat:14,lon:108}}]}:
     {total:0,items:[]}});
 });
 await mockShell(page, "/kiem-lam");
  await page.goto("/kiem-lam");
 await expect(page.getByText(/2 ghi nhận.*3 lượt vệ tinh/)).toBeVisible();
 await expect(page.getByText(/Lượt sử dụng ẩn danh/)).toHaveCount(0);
});
test("p0p1 local card uses national requests only and disappears on stop",async({page,context,browserName})=>{
 test.skip(browserName!=="chromium","Chromium geolocation fixture");
 await context.grantPermissions(["geolocation"]);
 await context.setGeolocation({latitude:14.11111,longitude:108.34567,accuracy:10});
 await mockApi(page);
 const hits:string[]=[];
 const now=Date.now(),time=new Date(now-10*60000).toISOString();
 let mode="empty";
 await page.route("**/api/meta",r=>r.fulfill({json:{freshness:{latest_detection_utc:time}}}));
 await page.route("**/api/detections**",r=>{
   const item={lat:14.15,lon:108.34567,time,satellite:"N20",province:"52",key:19,match:"shared"};
   const cols=["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code","id","label","verified"];
   const rows=mode==="merged"?[[item.lat,item.lon,20,"h","N20",time,"52","shared","likely_fire",0]]:[];
   const pcccr=mode==="merged"?[item,{...item,key:21,match:null,lat:14.17},{...item,key:22,match:null,time:new Date(now-26*3600000).toISOString()}]:[];
   return r.fulfill({json:{cols,rows,total:rows.length,pcccr,landcoverPending:mode==="partial"}});
 });
 page.on("request",req=>{if(req.url().includes("/api/"))hits.push(req.url())});
 await page.route("**/api/incidents?**",route=>route.fulfill({json:{items:[]}}));
 await page.setViewportSize({width:390,height:844});
 await page.goto("/");
 const card=page.getByTestId("location-status");
 await expect(card).toBeVisible();
 await expect(card).toHaveText("Quanh tôi · 5 km · 24 giờ 0 điểm nhiệt");
 await expect(page.locator(".local-card,.open-local")).toHaveCount(0);
 expect(await card.evaluate(el=>el.clientHeight)).toBeLessThanOrEqual(40);
 expect(hits.some(u=>u.includes("/api/incidents?"))).toBe(false);
 mode="merged";
 await page.reload();
 await expect(card).toHaveText("Quanh tôi · 5 km · 24 giờ 1 điểm nhiệt");
 await page.getByTestId("lang-en").click();
 await expect(card).toHaveText("Near me · 5 km · 24 h 1 hotspot");
 await page.getByTestId("lang-vi").click();
 await page.getByTestId("nearby-alert").getByRole("button",{name:"Đóng",exact:true}).click();
 await page.getByTestId("preset-5y").click();
 await card.locator(".near-focus").click();
 await expect(card.locator(".near-focus")).toHaveAttribute("aria-pressed","true");
 await expect(page.locator('[data-preset="24h"]')).toHaveAttribute("aria-pressed","true");
 await expect(page.getByTestId("total")).toHaveText("1");
 await card.locator(".near-exit").click();
 await expect(page.getByTestId("total")).toHaveText("2");
 await expect(page.getByTestId("locate-me")).toHaveAttribute("aria-pressed","true");
 mode="partial";
 await page.reload();
 await expect(card.locator("strong")).toHaveText("Chưa đủ dữ liệu");
 expect(hits.some(u=>u.includes("14.11111")||u.includes("108.34567"))).toBe(false);
 await page.getByTestId("locate-me").click();
 await expect(card).toBeHidden();
});

test("p0p1 reviewed historical record distinguishes the satellite time from the reported date",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/incidents/history-test",r=>r.fulfill({json:{id:"history-test",title:"Phù Mỹ Đông",source_day:"2026-07-20",observed_from:"2026-07-21T05:55:00Z",observed_to:"2026-07-21T05:55:00Z",evidence_state:"suspected",fire_kind:"unknown",lat:14.24,lon:109.18,observation_count:1,observations:[],history:[],links:[],evidence:[{title:"Nguồn tin",url:"https://vov.vn/"}]}}));
 await mockShell(page, "/vu-viec/history-test");
  await page.goto("/vu-viec/history-test");
 await expect(page.getByText(/Đã duyệt theo nguồn.*Điểm tham khảo.*Chưa xác minh thực địa/)).toBeVisible();
 await expect(page.getByText(/Ngày bắt đầu theo nguồn · 20\/07\/2026/)).toBeVisible();
 await expect(page.getByRole("link",{name:"Nguồn tin"})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("source map keeps distinct nearby cases, rejects duplicates and replaces source after field review",async({page})=>{
 await mockApi(page);
 const record={id:"ref-a",province_code:"52",title:"A",lat:14.24,lon:109.18,source_day:"2026-07-20",observed_from:"2026-07-21T05:55:00Z",evidence_state:"suspected",fire_kind:"unknown"};
 const b={...record,id:"ref-b",title:"B",lon:109.19};
 const field={...record,evidence_state:"confirmed",fire_kind:"forest",field_verified:1};
 let verified=false;
 await page.route("**/api/incidents?**",r=>r.fulfill({json:{items:[verified?field:record,b,b,{...b,id:"unreviewed",source_day:null}]}}));
 await page.goto("/?view=sources");
 const pins=page.locator(".case-pin");
 await expect(pins).toHaveCount(2);
 const pos=await pins.evaluateAll(a=>a.map(e=>e.getBoundingClientRect()));
 expect(Math.hypot(pos[0].x-pos[1].x,pos[0].y-pos[1].y)).toBeGreaterThan(34);
 await expect(page.locator('[data-count="source"]')).toHaveText("2");
 verified=true;
 await page.locator('[data-testid="forest-scope"] [value="verified"]').check();
 await expect(page.locator('.case-pin[data-layer="verified"]')).toHaveCount(1);
 await expect(page.locator('.case-pin[data-layer="source"]')).toHaveCount(1);
 await expect(page.locator('[data-count="source"]')).toHaveText("1");
 await page.locator('[data-testid="forest-scope"] [value="source"]').uncheck();
 await expect(pins).toHaveCount(1);
 await expect(pins).toHaveAttribute("data-case-id","ref-a");
});

test("p2 comparison switches paired sensors and displays uncertainty on a phone",async({page})=>{
  await page.setViewportSize({width:320,height:568});
  const shell=await page.request.get("/vu-viec");
  await page.route("**/vu-viec/test-imagery",r=>r.fulfill({response:shell}));
  const id="test-imagery",item={id,title:"Gia Lai",evidence_state:"suspected",source_day:"2026-07-20",lat:14,lon:109,observed_from:"2026-07-20T01:00:00Z",observed_to:"2026-07-21T01:00:00Z",observations:[],history:[],links:[],evidence:[],observation_count:0};
  const image="UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA";
  const snap={scene:"scene",image,url:"https://example.com/test"};
  let empty=false;
  await page.route("**/api/incidents/test-imagery**",r=>r.fulfill({json:r.request().url().endsWith("/comparison")?{products:empty?[]:["Sentinel-2","Landsat 8/9"].map((sensor,i)=>({sensor,resolution:i?30:20,valid:95,tree:115,decline:2.3,before:{...snap,date:"2026-07-12",green:42},after:{...snap,date:"2026-07-28",green:i?40:39},change:image}))}:item}));
  await mockShell(page, "/vu-viec/"+id);
  await page.goto("/vu-viec/"+id);
  await expect(page.locator(".eo")).toContainText("giảm 3 ha");
  await page.getByRole("button",{name:"Landsat 8/9"}).click();
  await expect(page.locator(".eo")).toContainText("giảm 2 ha");
  await expect(page.locator(".eo")).toContainText("30 m/pixel");
  await expect(page.locator(".eo img")).toHaveCount(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  empty=true;await page.reload();
  await expect(page.locator(".eo")).toContainText("Chưa có cặp ảnh");
  await expect(page.locator(".eo img")).toHaveCount(0);
});
