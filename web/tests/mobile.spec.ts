import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { copy } from "../src/i18n.ts";

test.beforeEach(async ({ page }, info) => {
  if (info.title.includes("compact hint")) return;
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

async function shot(page: Page, name: string): Promise<void> {
  const dir = "test-results/mobile-ux";
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/${name}.png`;
  await page.screenshot({ path: file });
  if (existsSync("/opt/cursor/artifacts")) {
    mkdirSync("/opt/cursor/artifacts/mobile-ux", { recursive: true });
    copyFileSync(file, `/opt/cursor/artifacts/mobile-ux/${name}.png`);
  }
}

async function boxAtLeast(page: Page, selector: string, size = 44): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).toBeTruthy();
  expect(box!.width, selector).toBeGreaterThanOrEqual(size);
  expect(box!.height, selector).toBeGreaterThanOrEqual(size);
}

test("mobile tap targets, free map, and no overflow", async ({ page }) => {
  test.setTimeout(60_000);
  const sizes = [
    { width: 390, height: 844, name: "iphone-390x844" },
    { width: 360, height: 740, name: "android-360x740" },
  ];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.goto("/?demo=1");
    await expect(page.getByTestId("play")).toBeVisible();
    await expect(page.locator("#map")).toHaveAttribute("data-gestures", "map", { timeout: 20_000 });
    const touch = await page.locator("#map canvas").first().evaluate((element) => getComputedStyle(element).touchAction);
    expect(touch).toBe("none");
    const viewport = await page.locator("meta[name='viewport']").getAttribute("content");
    expect(viewport).toContain("viewport-fit=cover");
    await expect(page.getByTestId("compare")).toBeHidden();
    await expect(page.locator("[data-testid='island-inset']")).toBeHidden();
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
    const free = await freeMapShare(page);
    expect(free).toBeGreaterThanOrEqual(0.6);
    await expectNoOverflow(page);
    await boxAtLeast(page, "[data-testid='play']");
    await boxAtLeast(page, "[data-testid='dock-handle']");
    await boxAtLeast(page, "[data-testid='view-toggle']");
    await boxAtLeast(page, "[data-testid='inset-toggle']");
    await boxAtLeast(page, "[data-testid='compare-toggle']");
    await boxAtLeast(page, "[data-testid='sheet-toggle']");
    await shot(page, size.name);
    await page.getByTestId("sheet-toggle").click();
    await page.getByTestId("sheet-toggle").click();
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "full");
    await expect(page.getByTestId("layers")).toBeVisible();
    await expect(page.getByTestId("detail")).toBeHidden();
    const layers = page.locator(".layer");
    expect(await layers.count()).toBeGreaterThan(3);
    for (const layer of await layers.all()) {
      await layer.scrollIntoViewIfNeeded();
      const box = await layer.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      const input = await layer.locator("input").boundingBox();
      expect(input?.width).toBeGreaterThanOrEqual(44);
      expect(input?.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Hà Nội" }).click();
    await expect(page.getByTestId("detail")).toContainText("Hà Nội");
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "half");
    const sheet = await page.getByTestId("sheet").boundingBox();
    expect(sheet!.y).toBeGreaterThan(size.height * 0.3);
    expect(sheet!.y + sheet!.height).toBeGreaterThan(size.height - 8);
    const pills = page.locator(".pill:not([hidden])");
    if ((await pills.count()) > 0) await boxAtLeast(page, ".pill:not([hidden])");
    await shot(page, `${size.name}-detail`);
    await page.getByTestId("lang-en").click();
    await expect(page.getByTestId("inset-toggle")).toHaveText(copy.en.insetShow);
    await expect(page.getByTestId("compare-toggle")).toHaveText(copy.en.compareShow);
    await expect(page.getByTestId("view-toggle")).toHaveText(copy.en.view2d);
    await expect(page.getByTestId("sheet-label")).toHaveText(copy.en.sheetHalf);
    await expectNoOverflow(page);
    await page.getByTestId("lang-vi").click();
    await expect(page.getByTestId("inset-toggle")).toHaveText(copy.vi.insetShow);
    await page.getByTestId("inset-toggle").click();
    await expect(page.locator("[data-testid='island-inset']")).toBeVisible();
    await page.getByTestId("compare-toggle").click();
    await expect(page.getByTestId("compare")).toBeVisible();
    await expectNoOverflow(page);
  }
});

test("desktop screenshot keeps the side sheet", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?demo=1");
  await expect(page.locator("#map")).toHaveAttribute("data-engine", "three", { timeout: 20_000 });
  await expect(page.getByTestId("compare")).toBeVisible();
  await expect(page.locator("[data-testid='island-inset']")).toBeVisible();
  const sheet = await page.getByTestId("sheet").boundingBox();
  expect(sheet!.x).toBeGreaterThan(700);
  await expectNoOverflow(page);
  await shot(page, "desktop-1280x800");
});

test("mobile tour is a compact hint and stays dismissed", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("keep-tour") === "1") return;
    localStorage.removeItem("firetrace-tour");
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1");
  const tour = page.getByTestId("tour");
  await expect(tour).toBeVisible();
  await expect(tour).toHaveAttribute("aria-modal", "false");
  await expect(page.getByTestId("tour-ring")).toBeHidden();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourModeTitle);
  const box = await tour.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.height).toBeLessThan(844 * 0.34);
  expect(box!.width).toBeLessThan(390 * 0.85);
  const canvas = await page.locator("#map canvas").first().boundingBox();
  expect(canvas!.width).toBeGreaterThan(300);
  await shot(page, "iphone-tour");
  await page.getByTestId("tour-skip").click();
  await expect(tour).toBeHidden();
  await page.evaluate(() => sessionStorage.setItem("keep-tour", "1"));
  await page.reload();
  await expect(tour).toBeHidden();
  await page.getByTestId("lang-en").click();
  await page.getByTestId("help").click();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.en.tourModeTitle);
  await expect(page.getByTestId("tour-skip")).toHaveText(copy.en.tourSkip);
  await page.getByTestId("tour-skip").click();
  await expect(tour).toBeHidden();
});

test("sheet drag snaps between peek, half, and full", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1");
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
  await dragHandle(page, -260);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "half");
  await dragHandle(page, -360);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "full");
  await expect(page.getByTestId("layers")).toBeVisible();
  await dragHandle(page, 520);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
});

async function dragHandle(page: Page, deltaY: number): Promise<void> {
  const start = await page.getByTestId("sheet-toggle").boundingBox();
  expect(start).toBeTruthy();
  const x = start!.x + start!.width / 2;
  const y = start!.y + Math.min(18, start!.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + deltaY, { steps: 12 });
  await page.mouse.up();
}

test("pinch keeps the camera still on the opening sample", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-gestures", "map", { timeout: 20_000 });
  const canvas = await page.locator("#map canvas").first().boundingBox();
  expect(canvas).toBeTruthy();
  const cx = canvas!.x + canvas!.width / 2;
  const cy = canvas!.y + canvas!.height / 2;
  const before = Number(await map.getAttribute("data-zoom"));
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: cx - 40, y: cy, id: 0 },
      { x: cx + 40, y: cy, id: 1 },
    ],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: cx - 40, y: cy, id: 0 },
      { x: cx + 40, y: cy, id: 1 },
    ],
  });
  await expect.poll(async () => Number(await map.getAttribute("data-zoom"))).toBeCloseTo(before, 1);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: cx - 90, y: cy, id: 0 },
      { x: cx + 90, y: cy, id: 1 },
    ],
  });
  await expect.poll(async () => Number(await map.getAttribute("data-zoom"))).toBeGreaterThan(before + 0.05);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
});

async function freeMapShare(page: Page): Promise<number> {
  return page.evaluate(() => {
    const map = document.querySelector("#map");
    const dock = document.querySelector("[data-testid='timeline-dock']");
    const sheet = document.querySelector("[data-testid='sheet']");
    if (!(map instanceof HTMLElement) || !(dock instanceof HTMLElement) || !(sheet instanceof HTMLElement)) return 0;
    const block = Math.min(dock.getBoundingClientRect().top, sheet.getBoundingClientRect().top);
    return (block - map.getBoundingClientRect().top) / window.innerHeight;
  });
}

async function expectNoOverflow(page: Page): Promise<void> {
  const extra = await page.evaluate(() => {
    const root = document.documentElement;
    return Math.max(root.scrollWidth - root.clientWidth, document.body.scrollWidth - document.body.clientWidth);
  });
  expect(extra).toBeLessThanOrEqual(1);
}
