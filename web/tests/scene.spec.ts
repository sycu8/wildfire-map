import { expect, test, type Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

test("three scene flies, scrubs the timeline, and flattens", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1&legacy3d=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "three");
  await expect(map).toHaveAttribute("data-relief", "ready", { timeout: 20_000 });
  await page.locator(".advanced-tools > summary").click();
  await page.getByTestId("dock-toggle").click();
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

async function pillLayout(page: Page) {
  return page.evaluate(() => {
    const map = document.querySelector("#map");
    if (!(map instanceof HTMLElement)) return { problems: ["missing map"], zones: [] as string[] };
    const mapBox = map.getBoundingClientRect();
    const overlaySelectors = [".topbar", ".firms-row", ".disclaimer", ".compare", ".dock", ".panel", ".legend", ".map-credit"];
    const overlays = [...document.querySelectorAll(overlaySelectors.join(","))].flatMap((node) => {
      if (!(node instanceof HTMLElement) || node.hidden) return [];
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return [];
      const rect = node.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return [];
      if (rect.right < mapBox.left || rect.left > mapBox.right || rect.bottom < mapBox.top || rect.top > mapBox.bottom) return [];
      return [{ name: node.className, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }];
    });
    const problems: string[] = [];
    const zones = new Map<string, number>();
    for (const node of map.querySelectorAll(".pill")) {
      if (!(node instanceof HTMLElement)) continue;
      const code = node.dataset.province ?? "";
      zones.set(code, (zones.get(code) ?? 0) + 1);
      if (node.hidden) continue;
      const box = node.getBoundingClientRect();
      const text = (node.textContent ?? "").trim();
      if (box.left < mapBox.left - 1 || box.top < mapBox.top - 1 || box.right > mapBox.right + 1 || box.bottom > mapBox.bottom + 1) {
        problems.push(`outside: ${text}`);
      }
      for (const overlay of overlays) {
        const hit = box.left < overlay.right && box.right > overlay.left && box.top < overlay.bottom && box.bottom > overlay.top;
        if (hit) problems.push(`${text} under ${overlay.name}`);
      }
    }
    return {
      problems,
      zones: [...zones.entries()].filter(([, count]) => count !== 1).map(([code, count]) => `${code}:${count}`),
    };
  });
}

async function panMap(page: Page, fromX: number, toX: number): Promise<void> {
  const box = await page.locator("#map canvas").boundingBox();
  if (!box) throw new Error("map canvas");
  await page.mouse.move(box.x + box.width * fromX, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * toX, box.y + box.height * 0.42, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

test("the island inset is gone and archipelago labels stay on the map", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1&legacy3d=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "three", { timeout: 20_000 });
  await expect(map).toHaveAttribute("data-relief", "ready");
  await expect(page.getByTestId("island-inset")).toHaveCount(0);
  await expect(page.locator(".compare-title")).toBeVisible();
  await expect(page.getByTestId("compare-toggle")).toBeHidden();
  const hoang = map.locator(".pill[data-province='hoang-sa']");
  const truong = map.locator(".pill[data-province='truong-sa']");
  await expect(hoang).toHaveCount(1);
  await expect(truong).toHaveCount(1);
  await expect(hoang).toHaveText(/Đặc khu Hoàng Sa \(TP Đà Nẵng\) · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  await expect(truong).toHaveText(/Đặc khu Trường Sa \(tỉnh Khánh Hòa\) · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  await expect(hoang).not.toHaveText("Hoàng Sa");
  await expect(truong).not.toHaveText("Trường Sa");
  await expect(hoang).toBeVisible();
  await expect(truong).toBeVisible();
  expect(await pillLayout(page)).toEqual({ problems: [], zones: [] });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1&legacy3d=1");
  await expect(map).toHaveAttribute("data-relief", "ready");
  await expect(page.getByTestId("island-inset")).toHaveCount(0);
  const chip = page.getByTestId("compare-toggle");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveText("Trước/sau");
  await expect(page.locator(".compare-body")).toBeHidden();
  const phoneHoang = map.locator(".pill[data-province='hoang-sa']");
  const phoneTruong = map.locator(".pill[data-province='truong-sa']");
  await expect(phoneHoang).toHaveCount(1);
  await expect(phoneTruong).toHaveCount(1);
  await expect(phoneHoang).toHaveAttribute("title", /Đặc khu Hoàng Sa \(TP Đà Nẵng\) · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  await expect(phoneTruong).toHaveAttribute("title", /Đặc khu Trường Sa \(tỉnh Khánh Hòa\) · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  expect(await pillLayout(page)).toEqual({ problems: [], zones: [] });
  for (let step = 0; step < 8; step += 1) {
    const hoangHidden = (await phoneHoang.getAttribute("hidden")) !== null;
    const truongHidden = (await phoneTruong.getAttribute("hidden")) !== null;
    if (!hoangHidden && !truongHidden) break;
    await panMap(page, hoangHidden && !truongHidden ? 0.28 : 0.78, hoangHidden && !truongHidden ? 0.55 : 0.4);
  }
  await expect(phoneHoang).toBeVisible();
  await expect(phoneTruong).toBeVisible();
  await expect(phoneHoang).toHaveText(/Hoàng Sa · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  await expect(phoneTruong).toHaveText(/Trường Sa · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  expect(await pillLayout(page)).toEqual({ problems: [], zones: [] });
  const hoangBox = await phoneHoang.boundingBox();
  expect(hoangBox).toBeTruthy();
  await page.mouse.click(hoangBox!.x + hoangBox!.width / 2, hoangBox!.y + 8);
  await expect(phoneHoang).toHaveText(/Đặc khu Hoàng Sa \(TP Đà Nẵng\) · [\d.]+ điểm nhiệt · (vừa xong|\d+ (phút|giờ|ngày|tháng|năm) trước)/);
  await chip.click();
  await expect(page.locator(".compare-title")).toHaveText("Trước và sau");
  const lines = await page.locator(".compare-title").evaluate((node) => node.getClientRects().length);
  expect(lines).toBe(1);
  await page.getByTestId("compare-close").click();
  await expect(chip).toBeVisible();
  await expect(page.locator(".compare-body")).toBeHidden();
});

test("desktop drag pans, the wheel zooms, and right-drag rotates", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1&legacy3d=1");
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
  await page.goto("/?demo=1&legacy3d=1");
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
