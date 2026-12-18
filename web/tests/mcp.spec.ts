import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(
    "FireTrace MCP landing and partner intents at " + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 820 });
      await page.goto("/mcp");
      await expect(page.locator("dl code")).toHaveCount(6);
      for (const intent of ["sponsor", "cooperate", "access"]) {
        await page.locator('[data-intent="' + intent + '"]').click();
        await expect(page.locator('select[name="intent"]')).toHaveValue(intent);
      }
      await expect(page.locator("form button")).toBeDisabled();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.getByRole("link", { name: "EN", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(
        page.getByRole("heading", { name: "Sponsor FireTrace" }),
      ).toBeVisible();
    },
  );
}
