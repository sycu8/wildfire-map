import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { GIBS_ACKNOWLEDGEMENT } from "../src/attribution.ts";
import { copy } from "../src/i18n.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures/api");

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8"));
}

const detectionsFixture = loadFixture("detections.json");
const heatFixture = loadFixture("heat.json");
const statsFixture = loadFixture("stats.json");
const metaFixture = loadFixture("meta.json");

let detectionUrl = "";
let heatUrl = "";
let statsUrl = "";

test.beforeEach(async ({ page }, info) => {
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
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByTestId("firms")).toHaveText(copy.vi.firms);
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
  await expect(page.getByTestId("sources")).not.toContainText("ESA WorldCover");
  await expect(page.getByTestId("sources")).not.toContainText("ECMWF");
  await expect(page.getByTestId("sources")).toContainText("Ranh giới tỉnh Việt Nam");
  await expect(page.getByTestId("sources")).toContainText("ODbL-1.0");
  await expect(page.getByTestId("sources")).toContainText("/data/provinces.geojson");
  await expect(page.getByTestId("sources")).toContainText("/data/provinces_with_fires.geojson");
  await expect(page.getByTestId("total-heat")).toContainText("17");
  await expect(page.getByTestId("total-heat")).not.toContainText("FRP");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("updated")).toContainText("2024");
  await expect(page.getByTestId("updated")).toContainText("UTC+7");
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
  await page.goto("/");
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
  await expect(page.getByTestId("sources")).toContainText("Heat detections from NASA FIRMS.");
  await expect(page.getByTestId("sources")).toContainText("NASA Earthdata open data");
  await expect(page.getByTestId("sources")).not.toContainText("Published Forestry Canada");
  await expect(page.getByTestId("firms")).toHaveText(copy.en.firms);
  await expect(page.locator("[data-code='hoang-sa']")).toContainText("Hoang Sa Special Zone (Da Nang)");
  await expect(page.locator("[data-code='hoang-sa']")).toContainText("1 point");
  await expect(page.locator(".pill[data-province='hoang-sa']")).toHaveText("Hoang Sa Special Zone (Da Nang)");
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
    await page.goto("/");
    await expect(page.locator("[data-testid='province-list'] [data-code='48']")).toContainText("Đà Nẵng");
    expect(await visibleMapShare(page)).toBeGreaterThanOrEqual(0.6);
    await page.getByTestId("lang-en").click();
    await expect(page.locator("[data-testid='province-list'] [data-code='48']")).toContainText("Da Nang");
    expect(await visibleMapShare(page)).toBeGreaterThanOrEqual(0.6);
    await page.getByTestId("lang-vi").click();
  }
});

function box(code: string, nameVi: string, nameEn: string, lat: number, lon: number, size: number) {
  return place(code, nameVi, nameEn, null, "province", lat, lon, size);
}

test("truncated fixture says showing X of Y and requests a heat cell", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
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
  await page.goto("/");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("empty")).toBeVisible();
  await expect(page.getByTestId("island-pair")).toBeHidden();
});

test("a rejected range does not say to check the network", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 400, json: { error: "invalid_range", param: "to" } }));
  await page.goto("/");
  await expect(page.getByTestId("status")).toHaveText(copy.vi.errorRange);
  await expect(page.getByTestId("status")).not.toContainText("mạng");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
});

test("failed api does not fall back to demo data", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 503, body: "down" }));
  await page.goto("/");
  await expect(page.getByTestId("demo-banner")).toBeHidden();
  await expect(page.getByTestId("status")).toHaveText(copy.vi.error);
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
  await page.goto("/");
  await expect(page.getByTestId("total-heat")).toBeHidden();
  const row = await page.getByRole("button", { name: "Tỉnh Thử" }).innerText();
  expect(row).not.toContain("0");
  expect(row).not.toContain("Độ nóng");
  await page.getByRole("button", { name: "Tỉnh Thử" }).click();
  const detail = await page.getByTestId("detail").innerText();
  expect(detail).not.toContain("Độ nóng");
  expect(detail).not.toContain("FRP");
  expect(detail).toContain("Suomi NPP");
  expect(detail).toContain("thường");
  expect(detail).not.toContain("Độ chắc n");
});

test("info popovers explain terms in both languages", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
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
  ] as const;
  for (let index = 0; index < ids.length; index += 1) {
    await page.getByTestId(ids[index]).click();
    await expect(pop).toContainText(copy.en[keys[index]]);
    await expect(page.getByTestId(ids[index])).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(pop).toBeHidden();
  }
});

test("info popover stays on a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/");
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
  await page.goto("/");
  const tour = page.getByTestId("tour");
  await expect(tour).toBeVisible();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourModeTitle);
  await expect(page.getByTestId("tour-body")).toHaveText(copy.vi.tourModeBody);
  await expect(page.getByTestId("tour-back")).toBeDisabled();
  await expect(page.getByTestId("tour-step")).toHaveText("Bước 1/7");
  for (let step = 1; step < 7; step += 1) {
    await page.getByTestId("tour-next").click();
    await expect(page.getByTestId("tour-step")).toHaveText(`Bước ${step + 1}/7`);
  }
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourInfoTitle);
  await expect(page.getByTestId("tour-next")).toHaveText(copy.vi.tourDone);
  await page.getByTestId("tour-back").click();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourListTitle);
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
  await page.getByTestId("tour-skip").click();
  await expect(tour).toBeHidden();
});

test("five year preset starts in 2021 and the disclaimer is on the map", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByTestId("disclaimer")).toHaveText(copy.vi.disclaimer);
  await expect(page.getByTestId("about-link")).toHaveText(copy.vi.aboutLink);
  const year = new Date().getUTCFullYear();
  await page.getByTestId("preset-5y").click();
  await expect.poll(() => statsUrl).toContain("from=2021-01-01");
  await expect.poll(() => detectionUrl).toContain(`from=${year}-01-01`);
  await expect.poll(() => detectionUrl).not.toContain("from=2021-01-01");
  await expect(page.getByTestId("cursor-note")).toContainText(String(year));
  await page.getByTestId("cursor").evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = "0";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect.poll(() => detectionUrl).toContain("from=2021-01-01");
  await expect.poll(() => detectionUrl).toContain("to=2021-12-31");
  await expect(page.getByTestId("cursor-note")).toContainText("2021");
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("disclaimer")).toHaveText(copy.en.disclaimer);
});

test("about is the worker page with the artistic credit and 114", async ({ page }) => {
  await page.goto("/about");
  await expect(page.locator("h1")).toHaveText("Giới thiệu / About");
  await expect(page.locator("body")).toContainText("© OpenStreetMap contributors © OpenMapTiles © OpenFreeMap");
  await expect(page.locator("body")).toContainText("114 (cứu hỏa / fire)");
  await expect(page.locator("body")).toContainText("Đây không phải dịch vụ cảnh báo chính thức");
  await expect(page.locator("body")).toContainText("This is not an official warning service");
  await expect(page.locator("body")).toContainText(GIBS_ACKNOWLEDGEMENT);
  await expect(page.locator("#app")).toHaveAttribute("data-hydrate", "page");
  await expect(page.locator("#app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.getByTestId("about")).toHaveCount(0);
});

test("island inset keeps the full zone name at desktop and phone widths", async ({ page }) => {
  await mockApi(page);
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByTestId("lang-vi").click();
    await expectInsetLabels(page, [
      "Đặc khu Hoàng Sa (TP Đà Nẵng)",
      "Đặc khu Trường Sa (tỉnh Khánh Hòa)",
    ]);
    const box = await page.getByTestId("island-inset").boundingBox();
    expect(box && box.x).toBeGreaterThanOrEqual(0);
    expect(box && box.x + box.width).toBeLessThanOrEqual(viewport.width);
    await page.getByTestId("island-buttons").locator("[data-code='hoang-sa']").click();
    await expect(page.getByTestId("province-page")).toHaveText(copy.vi.zonePage);
    await expect(page.getByTestId("province-page")).not.toContainText("trang tỉnh");
    await page.getByTestId("lang-en").click();
    await expectInsetLabels(page, [
      "Hoang Sa Special Zone (Da Nang)",
      "Truong Sa Special Zone (Khanh Hoa)",
    ]);
    await expect(page.getByTestId("province-page")).toHaveText(copy.en.zonePage);
    await expect(page.getByTestId("province-page")).not.toContainText("province page");
  }
});

async function expectInsetLabels(page: Page, expected: string[]): Promise<void> {
  const inset = page.getByTestId("island-inset");
  await expect(inset).toBeVisible();
  await expect.poll(async () => inset.getAttribute("data-inset-layout")).toContain(expected[0]);
  const layout = JSON.parse((await inset.getAttribute("data-inset-layout")) ?? "{}") as {
    width: number;
    height: number;
    labels: { text: string; x: number; width: number; baseline: number; lineHeight: number; lines: string[] }[];
  };
  expect(layout.labels.map((label) => label.text)).toEqual(expected);
  for (const label of layout.labels) {
    expect(label.lines.join(" ")).toContain(label.text.replace(/ \(/, " ("));
    expect(label.lines).toHaveLength(2);
    expect(label.lines[1]?.startsWith("(")).toBe(true);
    expect(label.x).toBeGreaterThanOrEqual(4);
    expect(label.x + label.width).toBeLessThanOrEqual(layout.width - 4);
    expect(label.baseline + (label.lines.length - 1) * label.lineHeight).toBeLessThan(layout.height);
  }
  const inkOnEdge = await inset.locator("canvas").evaluate((canvas) => {
    const bitmap = canvas as HTMLCanvasElement;
    const ctx = bitmap.getContext("2d");
    if (!ctx) return -1;
    const { width, height } = bitmap;
    const pixels = ctx.getImageData(0, 0, width, height).data;
    const ink = (x: number, y: number) => {
      const index = (y * width + x) * 4;
      return pixels[index] > 180 && pixels[index + 1] > 180 && pixels[index + 2] > 180;
    };
    let edge = 0;
    for (let y = 0; y < height; y += 1) {
      if (ink(0, y) || ink(width - 1, y)) edge += 1;
      if (ink(1, y) || ink(width - 2, y)) edge += 1;
    }
    for (let x = 0; x < width; x += 1) {
      if (ink(x, 0) || ink(x, height - 1)) edge += 1;
    }
    return edge;
  });
  expect(inkOnEdge).toBe(0);
}

test("reduced motion disables the glow and uses a jump", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockApi(page);
  await page.goto("/");
  const animation = await page.getByTestId("glow").evaluate((element) => getComputedStyle(element).animationName);
  expect(animation).toBe("none");
  await page.locator("[data-testid='province-list'] [data-code='48']").click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.camera)).toBe("jump");
});
