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
  await expect(map).toHaveAttribute("data-engine", "flat");
  await expect(page.getByTestId("flat-map-canvas")).toBeVisible();
  await expect(map).toHaveAttribute("data-pitch", "0");
  await expect(page.getByTestId("mode-artistic")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".layers-toggle").click();
  const toggle = page.getByTestId("flat");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("legend-verified")).toBeVisible();
  await expect(page.getByTestId("glow")).toHaveCSS("background-color", "rgb(194, 35, 38)");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(map).toHaveAttribute("data-engine", "maplibre");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  const province = page.getByTestId("province-list").getByRole("button").first();
  await expect(province).toBeVisible();
  await province.click();
  await page.getByTestId("fire-link").first().click();
  await expect(page.getByTestId("fire-card")).toBeVisible();
  await expect(page.getByTestId("fire-tech")).toBeHidden();
  await expect(page.getByTestId("fire-news")).toBeHidden();
  await expect(page.getByTestId("fire-card").locator("img")).toHaveCount(0);
  await expect(page.getByTestId("fire-observation")).toBeHidden();
  for (const field of ["fire-forest", "fire-weather", "fire-area", "fire-susceptibility"]) {
    await expect(page.getByTestId(field)).toHaveCount(0);
  }
});


test("public 2D fallback remains usable without WebGL and hides unnecessary controls", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        return kind.startsWith("webgl") ? null : Reflect.apply(original, this, [kind, ...args]);
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "flat");
  await expect(page.getByTestId("flat-map-canvas")).toBeVisible();
  await expect(page.getByTestId("call-114-compact")).toHaveAttribute("href", "tel:114");
  await expect(page.getByTestId("total")).not.toHaveText("");
  await expect(page.getByTestId("tour")).toBeHidden();
  await expect(page.getByTestId("help")).toBeHidden();
  await expect(page.getByTestId("compare")).toBeHidden();
  await expect(page.getByTestId("risk")).toBeHidden();
  await expect(page.locator(".sources")).toBeHidden();
  await expect(page.getByTestId("province-list").locator("details")).toHaveCount(0);
  await expect(page.getByTestId("cursor")).toBeHidden();
  await expect(page.getByTestId("playhead")).toBeHidden();
  await page.getByTestId("dock-handle").click();
  await expect(page.getByTestId("playhead")).toBeVisible();
  await page.getByTestId("dock-toggle").click();
  await expect(page.getByTestId("playhead")).toBeHidden();
  await expect(page.getByTestId("legend")).toBeAttached();
  await expect(page.getByTestId("lang-en")).toBeVisible();
  await expect(page.getByTestId("lang-vi")).toBeHidden();
  await page.getByTestId("lang-en").click();
  await expect(page.getByTestId("lang-vi")).toBeVisible();
  await expect(page.getByTestId("lang-en")).toBeHidden();
  await page.getByRole("button", { name: "Zoom in / Phóng to" }).click();
  expect(await page.locator(".controls").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});
