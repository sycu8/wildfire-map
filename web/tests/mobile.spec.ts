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
    { width: 412, height: 915, name: "android-412x915" },
  ];
  for (const size of sizes) {
    await page.setViewportSize(size);
    await page.goto("/?demo=1&legacy3d=1");
    await expect(page.getByTestId("play")).toBeVisible();
    await expect(page.locator("#map")).toHaveAttribute("data-gestures", "map", { timeout: 20_000 });
    const touch = await page.locator("#map canvas").first().evaluate((element) => getComputedStyle(element).touchAction);
    expect(touch).toBe("none");
    const viewport = await page.locator("meta[name='viewport']").getAttribute("content");
    expect(viewport).toContain("viewport-fit=cover");
    await expect(page.locator(".compare-body")).toBeHidden();
    await expect(page.getByTestId("compare-toggle")).toBeVisible();
    await expect(page.getByTestId("island-inset")).toHaveCount(0);
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
    const free = await freeMapShare(page);
    expect(free).toBeGreaterThanOrEqual(0.6);
    await expectNoOverflow(page);
    await boxAtLeast(page, "[data-testid='play']");
    await boxAtLeast(page, "[data-testid='dock-handle']");
    await boxAtLeast(page, "[data-testid='view-toggle']");
    await boxAtLeast(page, "[data-testid='compare-toggle']");
    await boxAtLeast(page, "[data-testid='sheet-toggle']");
    await shot(page, size.name);
    await page.getByTestId("sheet-toggle").click();
    await page.getByTestId("sheet-toggle").click();
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "full");
    await page.locator(".advanced-tools > summary").click();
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
    await expect(page.getByTestId("compare-toggle")).toHaveText(copy.en.compareChip);
    await expect(page.getByTestId("view-toggle")).toHaveText(copy.en.view3d);
    await expect(page.getByTestId("sheet-label")).toHaveText(copy.en.sheetHalf);
    await expectNoOverflow(page);
    await page.getByTestId("lang-vi").click();
    await expect(page.getByTestId("compare-toggle")).toHaveText(copy.vi.compareChip);
    await page.getByTestId("compare-toggle").click();
    await expect(page.locator(".compare-body")).toBeVisible();
    await expectNoOverflow(page);
  }
});

test("desktop screenshot keeps the side sheet", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?demo=1&legacy3d=1");
  await expect(page.locator("#map")).toHaveAttribute("data-engine", "three", { timeout: 20_000 });
  await expect(page.getByTestId("compare")).toBeVisible();
  await expect(page.locator(".compare-title")).toBeVisible();
  await expect(page.getByTestId("compare-toggle")).toBeHidden();
  await expect(page.getByTestId("island-inset")).toHaveCount(0);
  await expect(page.getByTestId("view-toggle")).toBeHidden();
  const sheet = await page.getByTestId("sheet").boundingBox();
  expect(sheet!.x).toBeGreaterThan(700);
  await expectNoOverflow(page);
  await shot(page, "desktop-1280x800");
});

test("desktop checkboxes and pills stay the original size", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1&legacy3d=1");
  await expect(page.locator("#map")).toHaveAttribute("data-engine", "three", { timeout: 20_000 });
  await expect(page.getByTestId("view-toggle")).toBeHidden();
  await page.locator(".advanced-tools > summary").click();
  const input = await page.getByTestId("layer-imagery").boundingBox();
  expect(input).toBeTruthy();
  expect(input!.width).toBeLessThanOrEqual(20);
  expect(input!.height).toBeLessThanOrEqual(20);
  await expect.poll(async () => page.locator(".pill:not([hidden])").count()).toBeGreaterThan(0);
  const pill = page.locator(".pill:not([hidden])").first();
  await expect.poll(async () => (await pill.boundingBox())?.height ?? 0).toBeGreaterThan(12);
  const box = await pill.boundingBox();
  expect(box!.height).toBeLessThan(36);
  const font = await pill.evaluate((element) => getComputedStyle(element).fontSize);
  expect(font).toBe("12px");
  const play = await page.getByTestId("play").boundingBox();
  const dockChip = await page.getByTestId("dock-toggle").boundingBox();
  expect(play!.height).toBeLessThanOrEqual(40);
  expect(dockChip!.height).toBeLessThanOrEqual(40);
  await page.setViewportSize({ width: 1366, height: 480 });
  await expect(page.getByTestId("view-toggle")).toBeHidden();
  await expect(page.getByTestId("compare")).toBeVisible();
  const side = await page.getByTestId("sheet").boundingBox();
  expect(side!.x).toBeGreaterThan(700);
});

test("mobile tour is a compact hint and stays dismissed", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("keep-tour") === "1") return;
    localStorage.removeItem("firetrace-tour");
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1&legacy3d=1");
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
  await expectTourButtons(page, box!);
  await shot(page, "iphone-tour");
  await page.getByTestId("tour-next").click();
  await expect(page.getByTestId("tour-title")).toHaveText(copy.vi.tourReliefPhoneTitle);
  await expect(page.getByTestId("tour-body")).toHaveText(copy.vi.tourReliefPhoneBody);
  await expect(page.getByTestId("tour-body")).not.toContainText("Xem phẳng");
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
  await page.goto("/?demo=1&legacy3d=1");
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
  await dragHandle(page, -260);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "half");
  await dragHandle(page, -360);
  await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "full");
  const advanced = page.locator(".advanced-tools > summary");
  await expect(advanced).toBeVisible();
  await expect(page.getByTestId("layers")).toBeHidden();
  await advanced.click();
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
  await page.goto("/?demo=1&legacy3d=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-gestures", "map", { timeout: 20_000 });
  const canvas = await page.locator("#map canvas").first().boundingBox();
  expect(canvas).toBeTruthy();
  const cx = canvas!.x + canvas!.width / 2;
  const cy = canvas!.y + canvas!.height / 2;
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
  const before = Number(await map.getAttribute("data-zoom"));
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

test.describe("landscape phone", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    viewport: { width: 844, height: 390 },
  });

  test("landscape phones collapse the dock and sheet", async ({ page }) => {
    await page.goto("/?demo=1&legacy3d=1");
    await expect(page.getByTestId("view-toggle")).toBeVisible();
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "peek");
    await expect(page.getByTestId("timeline-dock")).toHaveClass(/collapsed/);
    await expect(page.locator(".compare-body")).toBeHidden();
    await expect(page.locator(".summary")).toBeHidden();
    expect(await freeMapShare(page)).toBeGreaterThanOrEqual(0.6);
    await expectNoOverflow(page);
    await page.getByTestId("dock-handle").click();
    await expect(page.getByTestId("timeline-dock")).not.toHaveClass(/collapsed/);
    await page.getByTestId("sheet-toggle").click();
    await expect(page.getByTestId("sheet")).toHaveAttribute("data-sheet", "half");
    await expect(page.locator(".summary")).toBeVisible();
  });
});

test("tour buttons stay inside the card on a small phone", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("firetrace-tour"));
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/?demo=1&legacy3d=1");
    const tour = page.getByTestId("tour");
    await expect(tour).toBeVisible();
    const box = await tour.boundingBox();
    expect(box).toBeTruthy();
    await expectTourButtons(page, box!);
    const dock = await page.getByTestId("timeline-dock").boundingBox();
    expect(dock).toBeTruthy();
    expect(box!.y + box!.height).toBeLessThanOrEqual(dock!.y + 1);
  }
});

test("peek row is fully on screen", async ({ page }) => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 740 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/?demo=1&legacy3d=1");
    await expect(page.getByTestId("updated")).not.toHaveText("");
    const summary = await page.locator(".summary").boundingBox();
    const sheet = await page.getByTestId("sheet").boundingBox();
    const time = await page.getByTestId("updated").boundingBox();
    expect(summary && sheet && time).toBeTruthy();
    expect(summary!.y).toBeGreaterThanOrEqual(sheet!.y - 1);
    expect(summary!.y + summary!.height).toBeLessThanOrEqual(sheet!.y + sheet!.height + 1);
    expect(time!.y + time!.height).toBeLessThanOrEqual(size.height - 1);
    expect(sheet!.y + sheet!.height).toBeGreaterThan(size.height - 8);
  }
});

test("one-finger pan tracks the finger and a pinch does not jump", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1&legacy3d=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-gestures", "map", { timeout: 20_000 });
  await expect.poll(async () => map.getAttribute("data-pitch")).toBe("58");
  await page.getByTestId("view-toggle").click();
  await expect.poll(async () => map.getAttribute("data-pitch"), { timeout: 8_000 }).toBe("0");
  const pill = page.locator(".pill:not([hidden])").first();
  await expect.poll(async () => pill.boundingBox()).toBeTruthy();
  const before = await pill.boundingBox();
  expect(before).toBeTruthy();
  const anchorBefore = Number(await pill.getAttribute("data-anchor-x"));
  const canvas = await page.locator("#map canvas").first().boundingBox();
  expect(canvas).toBeTruthy();
  const travel = 120;
  const direction = before!.x > 180 ? -1 : 1;
  const start = { x: canvas!.x + canvas!.width * 0.45, y: canvas!.y + canvas!.height * 0.42 };
  const end = { x: start.x + direction * travel, y: start.y };
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: start.x, y: start.y, id: 0 }],
  });
  for (let step = 1; step <= 6; step += 1) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: start.x + (direction * travel * step) / 6, y: start.y, id: 0 }],
    });
  }
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))),
  );
  const held = await pill.boundingBox();
  expect(held).toBeTruthy();
  const anchor = Number(await pill.getAttribute("data-anchor-x"));
  const moved = (anchor - anchorBefore) * direction;
  expect(moved).toBeGreaterThanOrEqual(travel * 0.95);
  const zoom = Number(await map.getAttribute("data-zoom"));
  const bearing = Number(await map.getAttribute("data-bearing"));
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: end.x, y: end.y - 70, id: 1 }],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: end.x, y: end.y, id: 0 },
      { x: end.x, y: end.y - 70, id: 1 },
    ],
  });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
  const afterPinch = await pill.boundingBox();
  expect(afterPinch).toBeTruthy();
  expect(Math.hypot(afterPinch!.x - held!.x, afterPinch!.y - held!.y)).toBeLessThan(2);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: start.x - 40, y: start.y, id: 0 },
      { x: start.x + 40, y: start.y, id: 1 },
    ],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: start.x, y: start.y - 40, id: 0 },
      { x: start.x, y: start.y + 40, id: 1 },
    ],
  });
  await expect.poll(async () => map.getAttribute("data-pitch")).toBe("0");
  const twisted = Number(await map.getAttribute("data-bearing"));
  expect(Math.abs(twisted - bearing)).toBeLessThan(1);
  expect(Math.abs(Number(await map.getAttribute("data-zoom")) - zoom)).toBeLessThan(0.05);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
});

test("a 3D pinch does not twist unless the fingers turn", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1&legacy3d=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-gestures", "map", { timeout: 20_000 });
  await expect.poll(async () => map.getAttribute("data-pitch"), { timeout: 8_000 }).toBe("58");
  const canvas = await page.locator("#map canvas").first().boundingBox();
  expect(canvas).toBeTruthy();
  const cx = canvas!.x + canvas!.width / 2;
  const cy = canvas!.y + Math.min(canvas!.height * 0.45, canvas!.height - 80);
  const session = await page.context().newCDPSession(page);

  const bearing = () => page.evaluate(() => Number(document.querySelector("#map")?.getAttribute("data-bearing") ?? "NaN"));
  const zoom = () => page.evaluate(() => Number(document.querySelector("#map")?.getAttribute("data-zoom") ?? "NaN"));
  let before = await bearing();
  const zoomBefore = await zoom();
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
      { x: cx - 80, y: cy, id: 0 },
      { x: cx + 80, y: cy, id: 1 },
    ],
  });
  await expect.poll(zoom).toBeGreaterThan(zoomBefore + 0.05);
  await frames(page);
  expect(Math.abs(turn(await bearing(), before))).toBeLessThan(1);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  before = await bearing();
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { x: cx - 50, y: cy, id: 0 },
      { x: cx + 50, y: cy, id: 1 },
    ],
  });
  await session.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { x: cx - 50, y: cy + 50, id: 0 },
      { x: cx + 50, y: cy + 50, id: 1 },
    ],
  });
  await frames(page);
  expect(Math.abs(turn(await bearing(), before))).toBeLessThan(1);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  before = await bearing();
  const left = rotateAround(cx - 40, cy, cx, cy, 60);
  const right = rotateAround(cx + 40, cy, cx, cy, 60);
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
      { x: left.x, y: left.y, id: 0 },
      { x: right.x, y: right.y, id: 1 },
    ],
  });
  await expect.poll(async () => Math.abs(turn(await bearing(), before))).toBeGreaterThanOrEqual(43);
  expect(Math.abs(turn(await bearing(), before))).toBeLessThanOrEqual(53);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
});

async function frames(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)))),
  );
}

function turn(next: number, prev: number): number {
  let delta = next - prev;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

function rotateAround(x: number, y: number, cx: number, cy: number, degrees: number): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return {
    x: cx + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: cy + dx * Math.sin(radians) + dy * Math.cos(radians),
  };
}

async function expectTourButtons(page: Page, tour: { x: number; y: number; width: number; height: number }): Promise<void> {
  const dock = await page.getByTestId("timeline-dock").boundingBox();
  expect(dock).toBeTruthy();
  expect(tour.y + tour.height).toBeLessThanOrEqual(dock!.y + 1);
  for (const id of ["tour-back", "tour-skip", "tour-next"]) {
    const button = await page.getByTestId(id).boundingBox();
    expect(button, id).toBeTruthy();
    expect(button!.height, id).toBeGreaterThanOrEqual(44);
    expect(button!.width, id).toBeGreaterThanOrEqual(44);
    expect(button!.y, id).toBeGreaterThanOrEqual(tour.y - 1);
    expect(button!.y + button!.height, id).toBeLessThanOrEqual(tour.y + tour.height + 1);
    expect(button!.x, id).toBeGreaterThanOrEqual(tour.x - 1);
    expect(button!.x + button!.width, id).toBeLessThanOrEqual(tour.x + tour.width + 1);
  }
}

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
