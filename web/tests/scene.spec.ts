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
