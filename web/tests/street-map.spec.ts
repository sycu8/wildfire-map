import { expect, test } from "@playwright/test";

test("public map defaults to flat streets and permits switching to 3D", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
  await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({
    json: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#ddd" } }] },
    headers: { "access-control-allow-origin": "*" },
  }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "maplibre");
  await expect(map).toHaveAttribute("data-pitch", "0");
  await expect(page.getByTestId("mode-artistic")).toHaveAttribute("aria-pressed", "true");
  const toggle = page.getByTestId("flat");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("legend-verified")).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});
