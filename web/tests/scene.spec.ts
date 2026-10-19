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
  await page.goto("/?demo=1");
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
  await expect(hoang).toHaveText(/Đặc khu Hoàng Sa \(TP Đà Nẵng\) · \d+ điểm cháy/);
  await expect(truong).toHaveText(/Đặc khu Trường Sa \(tỉnh Khánh Hòa\) · \d+ điểm cháy/);
  await expect(hoang).not.toHaveText("Hoàng Sa");
  await expect(truong).not.toHaveText("Trường Sa");
  await expect(hoang).toBeVisible();
  await expect(truong).toBeVisible();
  expect(await pillLayout(page)).toEqual({ problems: [], zones: [] });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1");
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
  await expect(phoneHoang).toHaveAttribute("title", /Đặc khu Hoàng Sa \(TP Đà Nẵng\) · \d+ điểm cháy/);
  await expect(phoneTruong).toHaveAttribute("title", /Đặc khu Trường Sa \(tỉnh Khánh Hòa\) · \d+ điểm cháy/);
  expect(await pillLayout(page)).toEqual({ problems: [], zones: [] });
  for (let step = 0; step < 8; step += 1) {
    const hoangHidden = (await phoneHoang.getAttribute("hidden")) !== null;
    const truongHidden = (await phoneTruong.getAttribute("hidden")) !== null;
    if (!hoangHidden && !truongHidden) break;
    await panMap(page, hoangHidden && !truongHidden ? 0.28 : 0.78, hoangHidden && !truongHidden ? 0.55 : 0.4);
  }
  await expect(phoneHoang).toBeVisible();
  await expect(phoneTruong).toBeVisible();
  await expect(phoneHoang).toHaveText(/Hoàng Sa · \d+ điểm cháy/);
  await expect(phoneTruong).toHaveText(/Trường Sa · \d+ điểm cháy/);
  expect(await pillLayout(page)).toEqual({ problems: [], zones: [] });
  await phoneHoang.click();
  await expect(phoneHoang).toHaveText(/Đặc khu Hoàng Sa \(TP Đà Nẵng\) · \d+ điểm cháy/);
  await chip.click();
  await expect(page.locator(".compare-title")).toHaveText("Trước và sau");
  const lines = await page.locator(".compare-title").evaluate((node) => node.getClientRects().length);
  expect(lines).toBe(1);
  await page.getByTestId("compare-close").click();
  await expect(chip).toBeVisible();
  await expect(page.locator(".compare-body")).toBeHidden();
});
