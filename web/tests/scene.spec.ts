import { expect, test } from "@playwright/test";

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

test("the island inset is gone and archipelago labels stay on the map", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "three", { timeout: 20_000 });
  await expect(map).toHaveAttribute("data-relief", "ready");
  await expect(page.getByTestId("island-inset")).toHaveCount(0);
  const hoang = map.locator(".pill[data-fire='0'][data-province='hoang-sa']");
  const truong = map.locator(".pill[data-fire='0'][data-province='truong-sa']");
  await expect(hoang).toHaveText("Đặc khu Hoàng Sa (TP Đà Nẵng)");
  await expect(truong).toHaveText("Đặc khu Trường Sa (tỉnh Khánh Hòa)");
  await expect(hoang).toBeVisible();
  await expect(truong).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1");
  await expect(map).toHaveAttribute("data-relief", "ready");
  await expect(page.getByTestId("island-inset")).toHaveCount(0);
  const phoneHoang = map.locator(".pill[data-fire='0'][data-province='hoang-sa']");
  const phoneTruong = map.locator(".pill[data-fire='0'][data-province='truong-sa']");
  await expect(phoneHoang).toHaveAttribute("title", "Đặc khu Hoàng Sa (TP Đà Nẵng)");
  await expect(phoneTruong).toHaveAttribute("title", "Đặc khu Trường Sa (tỉnh Khánh Hòa)");
  const canvas = map.locator("canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("map canvas");
  if ((await phoneTruong.getAttribute("hidden")) !== null || (await phoneHoang.getAttribute("hidden")) !== null) {
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.55);
    await page.mouse.down();
    await page.mouse.move(box.x + 24, box.y + box.height * 0.42, { steps: 18 });
    await page.mouse.up();
  }
  await expect(phoneHoang).toBeVisible();
  await expect(phoneTruong).toBeVisible();
  await expect(phoneHoang).toHaveText("Hoàng Sa");
  await expect(phoneTruong).toHaveText("Trường Sa");
  await phoneHoang.click();
  await expect(phoneHoang).toHaveText("Đặc khu Hoàng Sa (TP Đà Nẵng)");
});
