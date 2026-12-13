import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures/api");
const DISCLAIMER = "Điểm nhiệt không phải đám cháy đã xác nhận / A hotspot is not a confirmed fire";

function loadFixture(name: string): unknown {
  return JSON.parse(readFileSync(join(fixtureDir, name), "utf8"));
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

async function mockHome(page: Page): Promise<void> {
  await page.route("**/api/detections**", (route) => route.fulfill({ json: loadFixture("detections.json") }));
  await page.route("**/api/heat**", (route) => route.fulfill({ json: loadFixture("heat.json") }));
  await page.route("**/api/stats**", (route) => route.fulfill({ json: loadFixture("stats.json") }));
  await page.route("**/api/meta", (route) => route.fulfill({ json: loadFixture("meta.json") }));
  await page.route("**/api/provinces", (route) =>
    route.fulfill({
      json: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              id: "48",
              code: "48",
              province_code: "48",
              name_vi: "Đà Nẵng",
              name_en: "Da Nang",
              parent_id: null,
              kind: "city",
              slug: "da-nang",
            },
            geometry: {
              type: "Polygon",
              coordinates: [[[108, 16.2], [108.4, 16.2], [108.4, 15.9], [108, 15.9], [108, 16.2]]],
            },
          },
        ],
      },
    }),
  );
}

const daNangPage = {
  slug: "da-nang",
  code: "48",
  name_vi: "Đà Nẵng",
  name_en: "Da Nang",
  full_name_vi: "Thành phố Đà Nẵng",
  full_name_en: "Da Nang City",
  parent_province: null,
  note_vi: null,
  note_en: null,
  center: [108.2, 16.05],
  zoom: 8,
  bbox: [108, 15.9, 108.4, 16.2],
  geometry: {
    type: "Polygon",
    coordinates: [[[108, 16.2], [108.4, 16.2], [108.4, 15.9], [108, 15.9], [108, 16.2]]],
  },
  disclaimer: {
    vi: "Điểm nhiệt không phải đám cháy đã xác nhận",
    en: "A hotspot is not a confirmed fire",
  },
  front_matter: {
    slug: "da-nang",
    title_vi: "Đà Nẵng: điểm nhiệt vệ tinh",
    title_en: "Da Nang: satellite hotspots",
    description_vi: "Điểm nhiệt vệ tinh tại Đà Nẵng.",
    description_en: "Satellite hotspots in Da Nang.",
    updated: "2026-10-18T00:00:00Z",
  },
  stats: {
    days_7: { from: "2026-10-12", to: "2026-10-18", count: 2, frp_sum: 3, frp_max: 2 },
    days_30: { from: "2026-09-19", to: "2026-10-18", count: 5, frp_sum: 9, frp_max: 4 },
  },
  hotspots: [
    {
      lat: 16.05,
      lon: 108.2,
      frp: 1.5,
      confidence: "nominal",
      satellite: "VIIRS",
      acq_datetime_utc: "2026-10-17T03:00:00Z",
    },
  ],
  notices: [],
  coverage: { api_features: 36, parent_province: { "hoang-sa": "da-nang", "truong-sa": "khanh-hoa" } },
};

test("province page shows hotspots, windows, and the 114 card", async ({ page }) => {
  // The Worker renders this page with embedded D1 data ahead of the client fetch.
  await page.route("**/tinh/da-nang", async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /(<script[^>]+id="province-data"[^>]*>)[\s\S]*?(<\/script>)/,
      (_, start, end) => start + JSON.stringify(daNangPage) + end,
    );
    await route.fulfill({ response, body });
  });
  await page.goto("/tinh/da-nang");
  await expect(page.getByTestId("disclaimer").locator("[data-province-lang=vi]")).toBeVisible();
  await expect(page.getByTestId("disclaimer").locator("[data-province-lang=en]")).toBeHidden();
  await expect(page.getByTestId("province-name")).toHaveText("Đà Nẵng");
  await expect(page.getByTestId("stat-7")).toHaveText("2");
  await expect(page.getByTestId("stat-30")).toHaveText("5");
  await expect(page.getByTestId("stat-7-window")).toContainText("2026");
  await expect(page.getByTestId("stat-7-window")).not.toContainText("2026-10-12");
  const closed = await page.getByTestId("hotspot-list").innerText();
  expect(closed).toContain("Khá chắc");
  expect(closed).not.toContain("VIIRS");
  expect(closed).not.toContain("FRP");
  await expect(page.getByTestId("hotspot-list").locator("summary")).toHaveCount(0);
  await expect(page.getByTestId("notice-section")).toBeHidden();
  await expect(page.getByTestId("call-114")).toHaveAttribute("href", "tel:114");
  await expect(page.getByTestId("checklist-link")).toHaveAttribute("href", "/lam-gi");
  await page.getByTestId("info-hotspot").click();
  await expect(page.getByTestId("popover-body")).toContainText("chỗ vệ tinh thấy nhiệt");
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("province-name")).toHaveText("Da Nang");
  await expect(page.getByTestId("disclaimer").locator("[data-province-lang=en]")).toBeVisible();
  await expect(page.getByTestId("disclaimer").locator("[data-province-lang=vi]")).toBeHidden();
  await expect(page.getByTestId("popover-body")).toContainText("satellite saw heat");
});

test("Hoàng Sa links to Đà Nẵng and says it is part of Vietnam", async ({ page }) => {
  await page.route("**/api/tinh/hoang-sa", (route) =>
    route.fulfill({
      json: {
        ...daNangPage,
        slug: "hoang-sa",
        code: "hoang-sa",
        name_vi: "Hoàng Sa",
        name_en: "Hoàng Sa",
        full_name_vi: "Đặc khu Hoàng Sa (TP Đà Nẵng)",
        full_name_en: "Hoang Sa Special Zone (Da Nang)",
        parent_province: "da-nang",
        parent_label_vi: "TP. Đà Nẵng",
        parent_label_en: "Da Nang",
        note_vi: "Đặc khu Hoàng Sa là một phần của Việt Nam. Đặc khu Hoàng Sa thuộc TP. Đà Nẵng.",
        note_en: "Hoang Sa Special Zone (Da Nang) is part of Vietnam. Hoang Sa Special Zone (Da Nang) belongs to Da Nang.",
        hotspots: [],
        stats: {
          days_7: { from: "2026-10-12", to: "2026-10-18", count: 0, frp_sum: 0, frp_max: null },
          days_30: { from: "2026-09-19", to: "2026-10-18", count: 0, frp_sum: 0, frp_max: null },
        },
      },
    }),
  );
  await page.goto("/tinh/hoang-sa");
  await expect(page.getByTestId("province-name")).toHaveText("Đặc khu Hoàng Sa (TP Đà Nẵng)");
  await expect(page.getByTestId("province-note")).toHaveText("Đặc khu Hoàng Sa là một phần của Việt Nam. Đặc khu Hoàng Sa thuộc TP. Đà Nẵng.");
  await expect(page.getByTestId("parent-province")).toHaveAttribute("href", "/tinh/da-nang");
  await expect(page.getByTestId("parent-province")).toHaveText("TP. Đà Nẵng");
  await expect(page.getByTestId("hotspot-section")).toBeHidden();
  await expect(page.getByTestId("notice-section")).toBeHidden();
  await expect(page.getByTestId("stat-7")).toHaveText("0");
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("province-name")).toHaveText("Hoang Sa Special Zone (Da Nang)");
  await expect(page.getByTestId("province-note")).toHaveText(
    "Hoang Sa Special Zone (Da Nang) is part of Vietnam. Hoang Sa Special Zone (Da Nang) belongs to Da Nang.",
  );
  await expect(page.getByTestId("parent-province")).toHaveText("Da Nang");
});

test("unknown province slug is a real 404", async ({ page }) => {
  const response = await page.goto("/tinh/nope");
  expect(response?.status()).toBe(404);
  await expect(page.locator("h1")).toContainText("Không tìm thấy trang");
  await expect(page.locator("body")).toContainText(DISCLAIMER);
});

test("fire panel links to 114 and the province page", async ({ page }) => {
  await mockHome(page);
  await page.goto("/?legacy3d=1");
  await expect(page.getByTestId("call-114")).toHaveAttribute("href", "tel:114");
  await expect(page.getByTestId("checklist-link")).toHaveAttribute("href", "/lam-gi");
  await page.getByRole("button", { name: "Đà Nẵng" }).click();
  await expect(page.getByTestId("province-page")).toHaveAttribute("href", "/tinh/da-nang");
  await expect(page.getByTestId("province-page")).toHaveText("Giới thiệu về thành phố");
});

test("provincial profile shows sourced history and weather in both languages", async ({page})=>{
  await page.route("**/api/tinh/lang-son", route=>route.fulfill({json:{...daNangPage,slug:"lang-son",code:"20",name_vi:"Lạng Sơn",name_en:"Lang Son"}}));
  await page.route("**/api/tinh/lang-son/weather", route=>route.fulfill({json:{time:"2026-12-09T01:00:00Z",temperature:21,humidity:71,wind:12,direction:45}}));
  await page.goto("/tinh/lang-son");
  await expect(page.getByTestId("profile-intro")).toContainText("Quảng Tây");
  await expect(page.getByTestId("fire-history")).toContainText("30");
  await expect(page.getByTestId("province-weather")).toContainText("21 °C");
  await expect(page.getByTestId("province-weather")).toContainText("30 phút");
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("fire-history")).toContainText("Forest fire history");
  await expect(page.getByTestId("province-weather")).toContainText("30 minutes");
});

test("province language switch localizes the whole visible page on mobile and persists", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.route("**/api/tinh/da-nang", route => route.fulfill({json:daNangPage}));
  await page.goto("/tinh/da-nang");
  await expect(page.getByTestId("province-name")).toHaveText("Đà Nẵng");
  await expect(page.locator("html")).toHaveAttribute("lang","vi");
  await expect(page.getByRole("link",{name:/^(Bản đồ|Về bản đồ)$/})).toBeVisible();
  await expect(page.getByRole("link",{name:/^(Map|Back to the map)$/})).toHaveCount(0);
  await expect(page.getByTestId("call-114")).toContainText("Gọi cứu hỏa");
  await expect(page.getByTestId("hotspot-section").locator("h2")).toHaveText("Điểm nhiệt 7 ngày gần đây");
  await page.getByTestId("lang-en").click();
  await expect(page.locator("html")).toHaveAttribute("lang","en");
  await expect(page.getByRole("link",{name:/^(Map|Back to the map)$/})).toBeVisible();
  await expect(page.getByRole("link",{name:/^(Bản đồ|Về bản đồ)$/})).toHaveCount(0);
  await expect(page.getByTestId("call-114")).toContainText("Call fire and rescue");
  await expect(page.getByTestId("hotspot-section").locator("h2")).toHaveText("Hotspots in the last 7 days");
  await expect(page.getByTestId("stat-7-window")).not.toContainText("thg");
  await expect(page.getByTestId("stats")).not.toContainText("Cao");
  await expect(page.getByTestId("checklist-link")).toHaveText("What to do near a forest fire");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang","en");
  await expect(page.getByTestId("lang-en")).toHaveAttribute("aria-pressed","true");
  await page.getByTestId("lang-vi").click();
  await expect(page.locator("html")).toHaveAttribute("lang","vi");
});
