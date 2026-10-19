import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

test("three scene flies, scrubs the timeline, and flattens", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "three");
  await expect(map).toHaveAttribute("data-relief", "ready", { timeout: 20_000 });
  await expect(page.getByTestId("layer-burn")).toBeChecked();
  await expect(page.getByTestId("layer-contours")).toBeChecked();
  await expect(page.getByTestId("compare")).toBeVisible();
  await page.getByTestId("province-list").getByRole("button", { name: "Nghệ An" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.camera)).toBe("fly");
  await expect(page.getByTestId("playhead")).toBeEnabled();
  await page.getByTestId("playhead").fill("25");
  await expect(page.getByTestId("playhead")).toHaveValue("25");
  await expect(page.getByTestId("chart-hotspots")).toBeVisible();
  await page.getByTestId("flat").click();
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("layer-hotspots").uncheck();
  await expect(page.getByTestId("layer-hotspots")).not.toBeChecked();
});

test("desktop drag pans, the wheel zooms, and right-drag rotates", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "three");
  await expect(map).toHaveAttribute("data-relief", "ready", { timeout: 20_000 });
  await expect(map).toHaveAttribute("data-lon", /^-?\d/);
  const lon = await map.getAttribute("data-lon");
  const point = await emptyCanvasPoint(page);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 200, point.y + 30, { steps: 14 });
  await page.mouse.up();
  await expect.poll(async () => map.getAttribute("data-lon")).not.toBe(lon);

  const zoom = await map.getAttribute("data-zoom");
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -360);
  await expect.poll(async () => map.getAttribute("data-zoom")).not.toBe(zoom);

  const bearing = await map.getAttribute("data-bearing");
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(point.x + 90, point.y, { steps: 8 });
  await page.mouse.up({ button: "right" });
  await expect.poll(async () => map.getAttribute("data-bearing")).not.toBe(bearing);
});

test("flat basemap switches both ways and survives the 3D toggle", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-relief", "ready", { timeout: 20_000 });
  await page.getByTestId("flat").click();
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("mode-satellite")).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(1200);
  const satellite = await canvasColor(page);
  await page.getByTestId("mode-artistic").click();
  await expect(page.getByTestId("mode-artistic")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("mode-satellite")).toHaveAttribute("aria-pressed", "false");
  await expect(map).toHaveAttribute("data-mode", "artistic");
  await expect.poll(async () => colorDistance(satellite, await canvasColor(page))).toBeGreaterThan(12);
  await page.getByTestId("flat").click();
  await expect(page.getByTestId("mode-artistic")).toHaveAttribute("aria-pressed", "true");
  await expect(map).toHaveAttribute("data-mode", "artistic");
  await page.getByTestId("mode-satellite").click();
  await expect(map).toHaveAttribute("data-mode", "satellite");
  await page.getByTestId("flat").click();
  await expect(page.getByTestId("mode-satellite")).toHaveAttribute("aria-pressed", "true");
  await expect(map).toHaveAttribute("data-mode", "satellite");
});

async function emptyCanvasPoint(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    const canvas = document.querySelector("#map canvas");
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const rect = canvas.getBoundingClientRect();
    for (let y = rect.top + 80; y < rect.bottom - 40; y += 26) {
      for (let x = rect.left + 24; x < rect.left + rect.width * 0.62; x += 26) {
        if (document.elementFromPoint(x, y) === canvas) return { x, y };
      }
    }
    return { x: rect.left + rect.width * 0.28, y: rect.top + rect.height * 0.62 };
  });
  if (!point) throw new Error("map canvas is missing");
  return point;
}

async function canvasColor(page: Page): Promise<[number, number, number]> {
  const rgb = await page.evaluate(() => {
    const canvas = document.querySelector("#map canvas");
    if (!(canvas instanceof HTMLCanvasElement)) return null;
    const copy = document.createElement("canvas");
    copy.width = 12;
    copy.height = 12;
    const ctx = copy.getContext("2d");
    if (!ctx) return null;
    const sx = Math.floor(canvas.width * 0.38);
    const sy = Math.floor(canvas.height * 0.46);
    ctx.drawImage(canvas, sx, sy, 72, 72, 0, 0, 12, 12);
    const data = ctx.getImageData(0, 0, 12, 12).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n += 1;
    }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)] as [number, number, number];
  });
  if (!rgb) throw new Error("could not read the map canvas");
  return rgb;
}

function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}
