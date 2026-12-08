import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { DIVE_COPY } from "../src/deepdive/copy.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures/deepdive");
const STAMP = /"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})"/g;

// Fixture times are absolute; move them so the fire is as fresh as when the fixture was generated.
function shiftedFixture(name: string): string {
  const text = readFileSync(join(fixtureDir, name), "utf8");
  const delta = Date.now() - Date.parse((JSON.parse(text) as { generated_at: string }).generated_at);
  return text.replace(STAMP, (_match, stamp: string, zone: string) => {
    const ms = Date.parse(stamp + zone) + delta;
    if (zone === "Z") return `"${new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z")}"`;
    return `"${new Date(ms + 7 * 3600_000).toISOString().slice(0, 19)}${zone}"`;
  });
}

async function mockDive(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
  // Keep the run hermetic: the scene falls back to its land-cover underlay without GIBS tiles.
  await page.route("https://gibs.earthdata.nasa.gov/**", (route) => route.abort());
  await page.route("**/api/verified-fires/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    if (!/^demo-(nghe-an|lao-cai)$/.test(id)) return route.fulfill({ status: 404, json: { error: "not_found" } });
    return route.fulfill({ contentType: "application/json", body: shiftedFixture(`${id}.json`) });
  });
  await page.route("**/api/verified-fires/*/scene", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2) ?? "";
    return route.fulfill({ contentType: "application/json", body: readFileSync(join(fixtureDir, `${id}.scene.json`), "utf8") });
  });
}

async function waitForScene(page: Page): Promise<void> {
  await page.getByTestId("scene-stage").scrollIntoViewIfNeeded();
  await expect(page.locator("#app")).toHaveAttribute("data-scene", /ready|failed/, { timeout: 60_000 });
  await expect(page.locator("#app")).toHaveAttribute("data-scene", "ready");
}

test("fire detail view explains the estimate in Vietnamese and English", async ({ page }) => {
  await mockDive(page);
  await page.route("**/api/verified-fires/*/scene", (route) => route.abort());
  await page.goto("/fire/demo-nghe-an?legacy3d=1");
  await expect(page.locator("#app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.getByTestId("dive-title")).toContainText("Cháy rừng ở");
  await expect(page.getByTestId("dive-title")).toContainText("Nghệ An");
  await expect(page.getByTestId("dive-demo")).toBeVisible();
  await expect(page.getByTestId("dive-state")).toHaveText(DIVE_COPY.vi.stateActive);
  await expect(page.getByTestId("dive-intensity")).toContainText(DIVE_COPY.vi.levelHigh);
  await expect(page.getByTestId("dive-chips")).toContainText(DIVE_COPY.vi.estimateTag);
  await expect(page.getByTestId("dive-summary-text")).toContainText("530 ha");
  await expect(page.getByTestId("dive-origin-coords")).toContainText("19.08");
  await expect(page.getByTestId("dive-wind-dir")).toBeVisible();
  await expect(page.getByTestId("dive-rh")).toContainText("92");
  await expect(page.getByTestId("dive-temp")).toContainText("22");
  await expect(page.getByTestId("dive-weather")).toContainText("NOAA GFS");
  await expect(page.getByTestId("dive-weather")).not.toContainText(/open-meteo/i);
  await expect(page.getByTestId("dive-communes")).toContainText("Châu Khê");
  await expect(page.getByTestId("dive-article-list").locator("a").first()).toHaveAttribute("href", /^https?:\/\//);
  await expect(page.getByTestId("disclaimer")).toContainText("114");
  await expect(page.getByTestId("dive-credits")).toContainText("OpenStreetMap");
  await expect(page.getByTestId("dive-credits")).toContainText("NASA GIBS");

  await page.getByTestId("info-infoWeather").click();
  await expect(page.getByTestId("popover")).toBeVisible();
  await expect(page.getByTestId("popover-body")).toHaveText(DIVE_COPY.vi.infoWeather);
  await expect(page.getByTestId("info-infoWeather")).toHaveAttribute("aria-expanded", "true");
  await page.getByTestId("popover-close").click();
  await expect(page.getByTestId("popover")).toBeHidden();

  await expect(page.getByTestId("dive-tech")).not.toHaveAttribute("open");
  await page.getByTestId("dive-tech").locator("summary").click();
  await expect(page.getByTestId("dive-tech-body")).toContainText("20261019T06Z");
  await expect(page.getByTestId("dive-points").locator("tbody tr")).toHaveCount(18);

  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("lang-en")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("dive-title")).toContainText("Forest fire in");
  await expect(page.getByTestId("dive-state")).toHaveText(DIVE_COPY.en.stateActive);
  await expect(page.getByTestId("dive-summary-text")).toContainText("530 ha at risk");
  await page.getByTestId("info-infoSpread").click();
  await expect(page.getByTestId("popover-body")).toHaveText(DIVE_COPY.en.infoSpread);
});

test("without a NOAA GFS cache the page says so and the timeline stops at now", async ({ page }) => {
  test.setTimeout(120_000);
  await mockDive(page);
  await page.route("**/api/verified-fires/demo-nghe-an", (route) => {
    const body = JSON.parse(shiftedFixture("demo-nghe-an.json")) as Record<string, unknown>;
    Object.assign(body, {
      weather: null,
      ecmwf: null,
      projection: null,
      summary_vi: "Ước tính: chưa có số liệu gió NOAA GFS cho vùng này nên chưa dự đoán hướng lan; đám cháy gần xã Châu Khê.",
      summary_en: "Estimate: there is no NOAA GFS wind for this area yet, so no spread direction is projected; the fire is near Châu Khê commune.",
    });
    return route.fulfill({ json: body });
  });
  await page.goto("/fire/demo-nghe-an?quality=low");
  await expect(page.locator("#app")).toHaveAttribute("data-hydrated", "true");
  await expect(page.getByTestId("dive-weather")).toBeHidden();
  await expect(page.getByTestId("dive-spread-none")).toHaveCount(0);
  await expect(page.getByTestId("dive-tech")).toBeHidden();
  await expect(page.getByTestId("dive-articles")).toBeHidden();
  await expect(page.getByTestId("dive-wind-dir")).toHaveCount(0);
  await expect(page.getByTestId("dive-summary-text")).toContainText("chưa có số liệu gió NOAA GFS");
  await expect(page.getByTestId("dive-state")).toHaveText(DIVE_COPY.vi.stateActive);
  await waitForScene(page);
  await expect(page.getByTestId("scene-timeline")).toHaveAttribute("max", "550");
  await expect(page.getByTestId("scene-ticks")).toHaveClass(/no-future/);
  await page.getByTestId("scene-timeline").fill("550");
  await expect(page.getByTestId("scene-when")).toContainText("UTC+7");
  await expect(page.getByTestId("scene-when")).not.toContainText(DIVE_COPY.vi.estimateTag.toLowerCase());
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("dive-weather")).toBeHidden();
});

test("an unknown fire id shows a plain not-found message", async ({ page }) => {
  await mockDive(page);
  await page.goto("/fire/not-a-real-fire");
  await expect(page.locator("#app")).toHaveAttribute("data-hydrated", "missing");
  await expect(page.getByText(DIVE_COPY.vi.missing)).toBeVisible();
  await expect(page.getByTestId("back-map")).toHaveAttribute("href", "/");
});

test("local 3D scene stays within its draw-call and particle caps and scrubs the timeline", async ({ page }) => {
  test.setTimeout(120_000);
  await mockDive(page);
  await page.goto("/fire/demo-nghe-an?quality=low&legacy3d=1");
  await waitForScene(page);
  const stage = page.getByTestId("scene-stage");
  await expect(stage).toHaveAttribute("data-ready", "true");
  await expect(stage).toHaveAttribute("data-tier", "low");
  const caps = await stage.evaluate((element) => ({
    drawCalls: Number(element.dataset.drawCalls),
    drawCap: Number(element.dataset.drawCap),
    particles: Number(element.dataset.particles),
    particleCap: Number(element.dataset.particleCap),
  }));
  expect(caps.drawCalls).toBeGreaterThan(0);
  expect(caps.drawCalls).toBeLessThanOrEqual(caps.drawCap);
  expect(caps.particles).toBeGreaterThan(0);
  expect(caps.particles).toBeLessThanOrEqual(caps.particleCap);
  await expect(page.getByTestId("dive-credits")).toContainText("Copernicus WorldDEM-30");
  await expect(page.getByTestId("dive-credits")).toContainText("ESA WorldCover");
  await expect(page.getByTestId("scene-controls")).toBeVisible();
  await page.getByTestId("scene-timeline").fill("1000");
  await expect(page.getByTestId("scene-when")).toHaveText(`+24 giờ (${DIVE_COPY.vi.estimateTag.toLowerCase()})`);
  await page.getByTestId("scene-play").click();
  await expect(page.getByTestId("scene-play")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("scene-play").click();
  await expect(page.getByTestId("scene-play")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("scene-reset").click();

  await page.getByTestId("dive-tech").locator("summary").click();
  await page.getByTestId("scene-bench").click();
  await expect(stage).toHaveAttribute("data-bench", /"frames":[1-9]/, { timeout: 30_000 });
  await expect(page.getByTestId("bench-result")).toContainText("ms");
});

test("reduced motion keeps the scene still until asked to play", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockDive(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/fire/demo-lao-cai?quality=low");
  await waitForScene(page);
  await expect(page.getByTestId("scene-play")).toHaveAttribute("aria-pressed", "false");
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(fits).toBe(true);
});
