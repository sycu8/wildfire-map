import { expect, test, type Page } from "@playwright/test";
import { copy } from "../src/i18n.ts";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
});

async function ready(page: Page): Promise<void> {
  await page.goto("/?demo=1&legacy3d=1");
  const map = page.locator("#map");
  await expect(map).toHaveAttribute("data-engine", "three", { timeout: 20_000 });
  await expect(map).toHaveAttribute("data-relief", "ready", { timeout: 20_000 });
  await expect(page.getByTestId("spread-overlay")).toBeVisible();
  await expect(page.getByTestId("spread-label")).toContainText(copy.vi.spreadEstimate);
}

test("spread layer toggles on the desktop map and follows play and scrub", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await ready(page);
  await page.locator(".advanced-tools > summary").click();
  await expect(page.getByTestId("layer-spread")).toBeChecked();

  await page.getByTestId("playhead").fill("20");
  const early = await page.getByTestId("spread-overlay").innerHTML();
  await page.getByTestId("play").click();
  await expect.poll(async () => page.getByTestId("playhead").inputValue()).not.toBe("20");
  await expect.poll(async () => page.getByTestId("spread-overlay").innerHTML()).not.toBe(early);
  await page.getByTestId("play").click();
  await expect(page.getByTestId("play")).toHaveText(copy.vi.play);

  await page.getByTestId("playhead").fill("100");
  await expect(page.getByTestId("spread-overlay")).toBeVisible();
  const full = await page.getByTestId("spread-overlay").locator("path").count();
  expect(full).toBeGreaterThan(0);

  await page.getByTestId("flat").click();
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("spread-overlay")).toBeVisible();
  await page.getByTestId("flat").click();
  await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("spread-overlay")).toBeVisible();

  await page.getByTestId("province-list").getByRole("button", { name: "Nghệ An" }).click();
  await expect(page.getByTestId("spread-lead")).toContainText(copy.vi.spreadEstimate);
  await expect(page.getByTestId("spread-toward")).toContainText(copy.vi.spreadToward);
  await expect(page.getByTestId("spread-horizon")).toBeVisible();
  await expect(page.getByTestId("spread-horizon")).toContainText(copy.vi.spreadHorizon);
  await expect(page.getByTestId("spread-plain")).toContainText(copy.vi.spreadWindLight);
  const details = page.getByTestId("spread-technical");
  await expect(details).not.toHaveAttribute("open");
  await expect(page.getByTestId("spread-metrics")).toBeHidden();
  await details.locator("summary").click();
  await expect(page.getByTestId("spread-metrics")).toContainText(copy.vi.spreadIndex);
  await expect(page.getByTestId("spread-metrics")).toContainText("m/s");
  await expect(page.getByTestId("spread-metrics")).not.toContainText(/\d+°/);
  await page.getByTestId("credit-toggle").click();
  await expect(page.getByTestId("credit-body")).toContainText("NOAA GFS");
  await page.getByTestId("layers").getByTestId("info-spread").click();
  await expect(page.getByTestId("popover-body")).toContainText("ước tính từ mô hình");
  await page.getByTestId("popover-close").click();

  await page.getByTestId("layer-spread").uncheck();
  await expect(page.getByTestId("spread-overlay")).toBeHidden();
  await page.getByTestId("layer-spread").check();
  await expect(page.getByTestId("spread-overlay")).toBeVisible();
});

test("spread layer toggles on a phone and a narrow android width", async ({ page }) => {
  test.setTimeout(60_000);
  for (const size of [
    { width: 390, height: 844 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(size);
    await ready(page);
    await page.locator(".advanced-tools > summary").click();
    const layer = page.getByTestId("layer-spread");
    await layer.scrollIntoViewIfNeeded();
    await expect(layer).toBeChecked();
    await expect(page.getByTestId("spread-overlay")).toBeVisible();
    const mapBox = await page.locator("#map").boundingBox();
    // Paths are replaced on each frame. Read the current one in a single DOM operation.
    const path = page.getByTestId("spread-overlay").locator("path").first();
    await expect(path).toBeVisible();
    const pathBox = await path.evaluate(el => el.getBoundingClientRect().toJSON());
    expect(mapBox).toBeTruthy();
    expect(pathBox).toBeTruthy();
    expect(pathBox!.width).toBeLessThan(mapBox!.width * 0.45);
    expect(pathBox!.height).toBeLessThan(mapBox!.height * 0.45);
    await layer.uncheck();
    await expect(page.getByTestId("spread-overlay")).toBeHidden();
    await layer.check();
    await expect(page.getByTestId("spread-overlay")).toBeVisible();
  }
});

test("zoomed Nghệ An keeps spread inside the phone and the caption off the buttons", async ({ page }) => {
  test.setTimeout(90_000);
  for (const size of [
    { width: 390, height: 844 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(size);
    await ready(page);
    await page.getByTestId("province-list").getByRole("button", { name: "Nghệ An" }).click();
    await expect.poll(() => page.locator("#map").getAttribute("data-zoom"), { timeout: 12_000 }).toBe("9.00");
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const map = document.querySelector("#map")?.getBoundingClientRect();
            if (!map || map.width < 2) return "no map";
            const paths = [...document.querySelectorAll("[data-testid='spread-overlay'] path")]
              .map((node) => node.getBoundingClientRect())
              .filter((box) => box.width > 1 && box.height > 1);
            if (!paths.length) return "no path";
            const wide = paths.filter((box) => box.width > map.width + 1 || box.height > map.height + 1);
            if (wide.length) return `path ${Math.round(wide[0].width)}x${Math.round(wide[0].height)}`;
            const label = document.querySelector("[data-testid='spread-label']")?.getBoundingClientRect();
            if (!label || label.width < 2) return "no caption";
            if (label.left < map.left - 1 || label.top < map.top - 1 || label.right > map.right + 1 || label.bottom > map.bottom + 1) {
              return "caption outside";
            }
            const hits: string[] = [];
            for (const node of document.querySelectorAll("button, .compare, .dock, .topbar, .map-credit, .panel")) {
              if (!(node instanceof HTMLElement) || node.hidden || node.closest("[hidden]")) continue;
              const box = node.getBoundingClientRect();
              if (box.width < 2 || box.height < 2) continue;
              const overlap = label.left < box.right - 1 && label.right > box.left + 1 && label.top < box.bottom - 1 && label.bottom > box.top + 1;
              if (overlap) hits.push(node.getAttribute("data-testid") || node.className || node.tagName);
            }
            return hits.length ? hits.join(",") : "ok";
          }),
        { timeout: 8_000 },
      )
      .toBe("ok");
  }
});

test("province labels never sit under the spread caption at 1366, 390 and 412", async ({ page }) => {
  test.setTimeout(90_000);
  for (const size of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(size);
    await ready(page);
    await expect(page.locator("#map .pill:not([hidden])").first()).toBeVisible();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const captions = [...document.querySelectorAll("#map .spread-overlay:not([hidden]) text, #map .spread-map-label")]
              .map((node) => node.getBoundingClientRect())
              .filter((rect) => rect.width > 1 && rect.height > 1);
            if (!captions.length) return ["no caption"];
            const hits: string[] = [];
            for (const pill of document.querySelectorAll<HTMLElement>("#map .pill:not([hidden])")) {
              const box = pill.getBoundingClientRect();
              for (const cap of captions) {
                if (box.left < cap.right && box.right > cap.left && box.top < cap.bottom && box.bottom > cap.top) hits.push(pill.textContent ?? "");
              }
            }
            return hits;
          }),
        { message: `labels under the caption at ${size.width}`, timeout: 8_000 },
      )
      .toEqual([]);
  }
});
