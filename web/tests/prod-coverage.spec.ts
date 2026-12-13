import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { fireDiscRadius, overviewDiscPixels, rawDiscRadii } from "../src/scene/heat.ts";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const prodDir = join(fixtureDir, "prod");
const meta = JSON.parse(readFileSync(join(fixtureDir, "api/meta.json"), "utf8"));
meta.freshness.latest_detection_utc = "2026-10-18T18:26:00Z";
const stats = JSON.parse(readFileSync(join(fixtureDir, "api/stats.json"), "utf8"));
const week = JSON.parse(readFileSync(join(prodDir, "7d.json"), "utf8"));
const month = JSON.parse(readFileSync(join(prodDir, "30d.json"), "utf8"));
const yearHeat = JSON.parse(readFileSync(join(prodDir, "1y-heat.json"), "utf8"));
const fiveHeat = JSON.parse(readFileSync(join(prodDir, "5y-heat.json"), "utf8"));

/** Saturated-warm share at 390 with the three legend colours. About 85% of the measured share. */
const WARM_FLOOR = {
  "7d": 0.01,
  "30d": 0.0124,
  "1y": 0.01,
  "5y": 0.0105,
} as const;

/** Same marks on a 1366 screenshot, scaled by the page area. */
const WARM_FLOOR_DESK = {
  "7d": 0.0039,
  "30d": 0.0039,
  "1y": 0.0042,
  "5y": 0.0042,
} as const;

/** Raised columns use those colours. A dark brown column covers less saturated area than a flat disc. */
const RAISED_WARM_FLOOR = {
  "1y": 0.0025,
  "5y": 0.0025,
} as const;

/** Largest connected saturated-warm region, rim included, stays at or under 0.31%. */
const SOLID_CAP = 0.0031;

const provinceCollection = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../pipeline/boundaries/vietnam_provinces_34.geojson"), "utf8"),
);

const emptyDetections = {
  cols: week.cols,
  rows: [],
  total: 60000,
  truncated: true,
};

function presetOf(url: string): "24h" | "7d" | "30d" | "1y" | "5y" {
  const query = new URL(url).searchParams;
  const from = Date.parse(`${query.get("from")}T00:00:00Z`);
  const to = Date.parse(`${query.get("to")}T00:00:00Z`);
  const days = Math.round((to - from) / 86_400_000);
  if (days <= 2) return "24h";
  if (days <= 10) return "7d";
  if (days <= 40) return "30d";
  if (days <= 731) return "1y";
  return "5y";
}

const payloads = {
  "7d": { detections: week, heat: { bins: [] } },
  "30d": { detections: month, heat: { bins: [] } },
  "1y": { detections: { ...emptyDetections, total: 60586 }, heat: yearHeat },
  "5y": { detections: { ...emptyDetections, total: 40000 }, heat: fiveHeat },
};

async function mockProd(page: Page, animate = false): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
  // These pixel and layout assertions measure settled frames. Avoid repeating
  // the camera fly-in for every fixture on software-rendered GitHub runners.
  if (!animate) await page.emulateMedia({ reducedMotion: "reduce" });
  // Measure the fire overlay against a fixed background. Live satellite
  // pixels can themselves be warm, and arrive between two canvas reads.
  const tile = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#404040";
    ctx.fillRect(0, 0, 256, 256);
    return canvas.toDataURL().split(",")[1];
  });
  await page.route("https://gibs.earthdata.nasa.gov/**", route => route.fulfill({
    contentType: "image/png",
    headers: { "access-control-allow-origin": "*" },
    body: Buffer.from(tile, "base64"),
  }));
  // The recorded October fixture must not age out of the 7d/30d windows.
  await page.clock.setFixedTime(new Date(meta.freshness.latest_detection_utc));
  await page.route("**/api/**", (route) => {
    const url = route.request().url();
    if (url.includes("/api/meta")) return route.fulfill({ json: meta });
    if (url.includes("/api/stats")) return route.fulfill({ json: stats });
    if (url.includes("/api/provinces")) return route.fulfill({ json: provinceCollection });
    const preset = presetOf(url);
    if (url.includes("/api/incidents")) return route.fulfill({ json: { items: [] } });
    // Replay archived grid densities through the short-window fallback. Year
    // filters now require exact observations and never render bin centres.
    const archive = new URL(page.url()).searchParams.get("grid");
    const payload = preset === "24h" && (archive === "1y" || archive === "5y")
      ? payloads[archive] : payloads[preset] ?? payloads["7d"];
    if (url.includes("/api/heat")) return route.fulfill({ json: payload.heat });
    return route.fulfill({ json: payload.detections });
  });
}

function frameCount(page: Page): Promise<number> {
  return page.evaluate(() => Number(document.querySelector("#map")?.dataset.frames ?? 0));
}

/** The draw loop stops when the camera is still, so two equal counts mean the canvas has settled. */
async function waitSettled(page: Page): Promise<void> {
  await expect(page.locator("#map")).toHaveAttribute("data-imagery", "ready", { timeout: 30_000 });
  await page.waitForFunction(() => Number(document.querySelector("#map")?.dataset.frames ?? 0) >= 1);
  // The three.js scene marks camera moves; frame gaps alone can exceed the poll interval on software GL.
  await page.waitForFunction(() => document.querySelector("#map")?.getAttribute("data-moving") !== "1", undefined, { timeout: 30_000 });
  let previous = -1;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const now = await frameCount(page);
    if (now >= 1 && now === previous) return;
    previous = now;
    await page.waitForTimeout(120);
  }
}

async function showPreset(page: Page, preset: string, flat: boolean): Promise<void> {
  await waitSettled(page);
  if (preset !== "7d") {
    const before = await frameCount(page);
    const window = preset === "30d" ? "30d" : "24h";
    const endpoint = window === "30d" ? "/api/detections" : "/api/heat";
    const result = page.waitForResponse(response => response.url().includes(endpoint) && presetOf(response.url()) === window, { timeout: 15000 });
    await page.locator(`[data-preset="${window}"]`).click();
    await (await result).finished();
    if (preset === "1y" || preset === "5y") {
      await expect(page.locator("#map")).toHaveAttribute("data-embers", String(payloads[preset].heat.bins.length));
    }
    await page.waitForFunction((start) => Number(document.querySelector("#map")?.dataset.frames ?? 0) > start, before);
    await waitSettled(page);
  }
  if (flat) {
    const button = page.getByTestId("flat");
    if ((await button.getAttribute("aria-pressed")) === "true") {
      const mid = await frameCount(page);
      await button.click();
      await page.waitForFunction((start) => Number(document.querySelector("#map")?.dataset.frames ?? 0) > start, mid);
      await waitSettled(page);
    }
  }
}

async function paint(page: Page): Promise<{ warm: number; solid: number; largest: number; coreLargest: number }> {
  return page.evaluate(() => {
    const canvas = [...document.querySelectorAll("#map canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!(canvas instanceof HTMLCanvasElement)) return { warm: 0, solid: 1, largest: 1, coreLargest: 1 };
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { warm: 0, solid: 1, largest: 1, coreLargest: 1 };
    ctx.drawImage(canvas, 0, 0);
    const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
    const width = copy.width;
    const height = copy.height;
    const mask = new Uint8Array(width * height);
    const coreMask = new Uint8Array(width * height);
    let warm = 0;
    let solid = 0;
    for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max === 0 ? 0 : (max - min) / max;
      let hue = 0;
      const delta = max - min;
      if (delta > 0 && max === r) hue = ((g - b) / delta) % 6;
      else if (delta > 0 && max === g) hue = (b - r) / delta + 2;
      else if (delta > 0) hue = (r - g) / delta + 4;
      hue *= 60;
      if (hue < 0) hue += 360;
      const core = max >= 140 && sat >= 0.45 && hue <= 48;
      if (core) {
        warm += 1;
        coreMask[p] = 1;
      }
      // Dark rim of a disc. Kept only beside a saturated core, so terrain red cannot join separate fires.
      const rim = !core && hue <= 34 && sat >= 0.34 && r >= 28 && r <= 176 && r > g + 16 && r > b + 22;
      if (rim) mask[p] = 2;
      if (r >= 180 && g <= 90 && b <= 70 && r > g + 90 && r > b + 100) solid += 1;
    }
    for (let p = 0; p < coreMask.length; p += 1) {
      if (!coreMask[p]) continue;
      const x = p % width;
      const y = Math.floor(p / width);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (coreMask[next] || mask[next] === 2) mask[next] = 1;
        }
      }
    }
    for (let p = 0; p < mask.length; p += 1) {
      if (coreMask[p]) mask[p] = 1;
      else if (mask[p] !== 1) mask[p] = 0;
    }
    const largestOf = (bits: Uint8Array) => {
      const seen = new Uint8Array(bits.length);
      let largest = 0;
      const stack: number[] = [];
      for (let start = 0; start < bits.length; start += 1) {
        if (!bits[start] || seen[start]) continue;
        let size = 0;
        stack.push(start);
        seen[start] = 1;
        while (stack.length) {
          const cur = stack.pop() ?? 0;
          size += 1;
          const x = cur % width;
          const neighbors = [cur - 1, cur + 1, cur - width, cur + width];
          for (const next of neighbors) {
            if (next < 0 || next >= bits.length || seen[next] || !bits[next]) continue;
            if ((next === cur - 1 && x === 0) || (next === cur + 1 && x === width - 1)) continue;
            seen[next] = 1;
            stack.push(next);
          }
        }
        if (size > largest) largest = size;
      }
      return largest;
    };
    const pixels = width * height;
    return {
      warm: warm / pixels,
      solid: solid / pixels,
      largest: largestOf(mask) / pixels,
      coreLargest: largestOf(coreMask) / pixels,
    };
  });
}

for (const viewport of [{width:390,height:844}, {width:1366,height:768}]) {
  test(`prod-shaped fires stay warm without a red slab at ${viewport.width}`, async ({ page }) => {
    test.setTimeout(180_000);
    await mockProd(page);
    await page.setViewportSize(viewport);
    for (const preset of ["7d", "30d", "1y", "5y"] as const) {
      await page.goto("/?legacy3d=1&grid=" + preset);
      await showPreset(page, preset, true);
      const color = await paint(page);
      const line = `${viewport.width} ${preset} flat warm=${color.warm.toFixed(4)} largest=${color.largest.toFixed(4)} core=${color.coreLargest.toFixed(4)} solid=${color.solid.toFixed(4)}`;
      console.log(line);
      const floor = viewport.width === 390 ? WARM_FLOOR[preset] : WARM_FLOOR_DESK[preset];
      expect(color.warm, `${preset} at ${viewport.width} warm ${color.warm} solid ${color.solid} slab ${color.largest}`).toBeGreaterThanOrEqual(floor);
      expect(color.largest, `${preset} at ${viewport.width} slab ${color.largest} solid ${color.solid}`).toBeLessThanOrEqual(SOLID_CAP);
      if (preset === "7d" || preset === "30d") {
        const height = await page.locator("#map").evaluate((node) => (node as HTMLElement).clientHeight);
        const rows = (preset === "7d" ? week.rows : month.rows) as [number, number, number][];
        const radii = rawDiscRadii(
          rows.map((row) => ({ lat: row[0], lon: row[1], intensity: row[2] ?? 0.4 })),
          height,
        );
        const quiet = Math.min(...radii.filter((radius) => radius > 0).map((radius) => overviewDiscPixels(radius, height)));
        expect(quiet, `${preset} at ${viewport.width} disc ${quiet}`).toBeGreaterThanOrEqual(10);
        expect(overviewDiscPixels(fireDiscRadius(0.4), height)).toBeGreaterThanOrEqual(10);
      }
    }
  });
}

test("hiding hotspots clears the warm overlay", async ({page}) => {
  await mockProd(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?legacy3d=1");
  await showPreset(page, "7d", true);
  const shown = await frameCount(page);
  await page.locator(".advanced-tools > summary").click();
  await page.getByTestId("layer-hotspots").uncheck();
  await page.waitForFunction((start) => Number(document.querySelector("#map")?.dataset.frames ?? 0) > start, shown);
  await waitSettled(page);
  const hidden = await paint(page);
  expect(hidden.warm).toBeLessThan(0.006);
});

test("province pills keep clear space between them and islands stay put", async ({ page }) => {
  test.setTimeout(180_000);
  await mockProd(page);
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    const presets = viewport.width === 1366 ? (["7d", "30d", "1y", "5y"] as const) : (["7d", "30d"] as const);
    for (const preset of presets) {
    await page.goto("/?legacy3d=1&grid=" + preset);
    await showPreset(page, preset, false);
    const pills = page.locator("#map .pill[data-fire='1']:not([hidden])");
    const top = preset === "7d" ? "Nghệ An" : preset === "30d" ? "Đắk Lắk" : "An Giang";
    await expect(pills.filter({ hasText: top })).toBeVisible();
    const texts = await pills.allTextContents();
    expect(texts.some((text) => text.includes(top)), texts.join(" | ")).toBe(true);
    const boxes = await page.locator("#map .pill:not([hidden])").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, text: node.textContent ?? "" };
      }),
    );
    // Neighbouring pills keep at least 8 px apart (half a pixel for rounding), so none read as touching.
    const gap = 7.5;
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a || !b) continue;
        const crowded = a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
        expect(crowded, `${a.text} crowds ${b.text}`).toBe(false);
      }
    }
    const layout = await page.evaluate(() => {
      const map = document.querySelector("#map");
      if (!(map instanceof HTMLElement)) return { problems: ["missing map"], zones: ["missing"] };
      const mapBox = map.getBoundingClientRect();
      const overlays = [...document.querySelectorAll(".topbar, .firms-row, .disclaimer, .compare, .dock, .panel, .legend, .map-credit")].flatMap((node) => {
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
    expect(layout, `${preset} at ${viewport.width}`).toEqual({ problems: [], zones: [] });
    }
  }
});

test("raised columns at 1366 stay as warm as the flat discs", async ({ page }) => {
  test.setTimeout(120_000);
  await mockProd(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  const measured: string[] = [];
  for (const preset of ["1y", "5y"] as const) {
    await page.goto("/?legacy3d=1&grid=" + preset);
    await showPreset(page, preset, false);
    await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "true");
    const color = await paint(page);
    measured.push(`1366 ${preset} raised warm=${color.warm.toFixed(4)} largest=${color.largest.toFixed(4)} core=${color.coreLargest.toFixed(4)}`);
    expect(color.warm, `${preset} raised warm ${color.warm}`).toBeGreaterThanOrEqual(RAISED_WARM_FLOOR[preset]);
    expect(color.largest, `${preset} raised slab ${color.largest}`).toBeLessThanOrEqual(SOLID_CAP);
    const anGiang = page.locator("#map .pill[data-fire='1']:not([hidden])").filter({ hasText: "An Giang" });
    await expect(anGiang).toBeVisible();
    const hit = await anGiang.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const dock = document.querySelector(".dock");
      if (!(dock instanceof HTMLElement)) return "missing dock";
      const block = dock.getBoundingClientRect();
      const overlaps = box.left < block.right && box.right > block.left && box.top < block.bottom && box.bottom > block.top;
      return overlaps ? `under dock ${Math.round(box.top)},${Math.round(box.left)}` : "";
    });
    expect(hit, `${preset} An Giang`).toBe("");
  }
  console.log(measured.join("\n"));
});

test("compare title stays on one line at 390", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockProd(page);
  await page.goto("/?legacy3d=1");
  const chip = page.getByTestId("compare-toggle");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveText("Trước/sau");
  await expect(page.locator(".compare-body")).toBeHidden();
  const chipBox = await chip.boundingBox();
  const mapBox = await page.locator("#map").boundingBox();
  expect(chipBox && mapBox ? (chipBox.width * chipBox.height) / (mapBox.width * mapBox.height) : 1).toBeLessThan(0.08);
  await chip.click();
  const title = page.locator(".compare-title");
  await expect(title).toBeVisible();
  await expect(title).toHaveText("Trước và sau");
  const lines = await title.evaluate((node) => node.getClientRects().length);
  expect(lines).toBe(1);
  const info = await page.locator(".compare .info").boundingBox();
  expect(info?.width ?? 99).toBeLessThanOrEqual(32);
  expect(info?.height ?? 99).toBeLessThanOrEqual(32);
  await page.getByTestId("compare-close").click();
  await expect(chip).toBeVisible();
  await expect(page.locator(".compare-body")).toBeHidden();
});

test("the Nghệ An label stays clear of the spread caption at 1366, 390 and 412", async ({ page }) => {
  test.setTimeout(120_000);
  await mockProd(page);
  // A public spread caption requires a weather cell at the recorded fire location and time.
  await page.route("**/api/spread", route => route.fulfill({ json: {
    mode: "cache", fresh: true, source: "noaa_gfs", run: "20261018T06Z",
    cells: [{ id: "nghe-an", lat: 19, lon: 105, temp_c: 31, rh_pct: 50, wind_kmh: 14, wind_from_deg: 85, model_index: 42 }],
  } }));
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/?legacy3d=1");
    await showPreset(page, "7d", false);
    await expect(page.getByTestId("spread-label")).toBeVisible();
    await expect(page.locator("#map .pill[data-fire='1']:not([hidden])").filter({ hasText: "Nghệ An" })).toBeVisible();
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
        { message: `labels under the caption at ${viewport.width}`, timeout: 8_000 },
      )
      .toEqual([]);
  }
});

test("a phone opens tilted, and fires stay flame-sized from the country view to a valley", async ({ page }) => {
  test.setTimeout(150_000);
  // Exercise the actual camera flight and gestures in this interaction test.
  await mockProd(page, true);
  const map = page.locator("#map");
  const measured: string[] = [];
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/?legacy3d=1");
    await expect(map).toHaveAttribute("data-relief", "ready", { timeout: 20_000 });
    await waitSettled(page);
    await expect(page.getByTestId("flat")).toHaveAttribute("aria-pressed", "true");
    const pitch = Number(await map.getAttribute("data-pitch"));
    expect(pitch, `pitch at ${viewport.width}`).toBeGreaterThanOrEqual(50);
    expect(pitch, `pitch at ${viewport.width}`).toBeLessThanOrEqual(60);
    const flames = Number(await map.getAttribute("data-flames"));
    expect(flames, `flames at ${viewport.width}`).toBeGreaterThan(0);
    expect(Number(await map.getAttribute("data-embers"))).toBeGreaterThanOrEqual(flames);
    const far = Number(await map.getAttribute("data-flame-px"));
    expect(far, `overview flame px at ${viewport.width}`).toBeGreaterThanOrEqual(4);
    expect(far, `overview flame px at ${viewport.width}`).toBeLessThanOrEqual(16);

    await page.getByTestId("province-list").getByRole("button", { name: "Nghệ An" }).click();
    await waitSettled(page);
    const box = await map.boundingBox();
    expect(box).toBeTruthy();
    // The province sheet covers part of the canvas on a phone.
    const target = await map.locator("canvas").first().evaluate(canvas => {
      const box = canvas.getBoundingClientRect();
      for (let y = box.top + 70; y < box.bottom; y += 24) {
        for (let x = box.left + 24; x < box.right; x += 24) {
          if (document.elementFromPoint(x,y) === canvas) return {x,y};
        }
      }
      throw new Error("No exposed map canvas after province selection");
    });
    await page.mouse.move(target.x, target.y);
    for (let step = 0; step < 12 && Number(await map.getAttribute("data-zoom")) < 9.5; step += 1) {
      await page.mouse.wheel(0, -240);
      await page.waitForTimeout(200);
    }
    await expect.poll(async () => Number(await map.getAttribute("data-zoom")), { timeout: 15_000 }).toBeGreaterThanOrEqual(9.5);
    await waitSettled(page);
    expect(Number(await map.getAttribute("data-pitch"))).toBeGreaterThanOrEqual(50);
    const near = Number(await map.getAttribute("data-flame-px"));
    expect(near, `close flame px at ${viewport.width}`).toBeGreaterThan(far);
    expect(near, `close flame px at ${viewport.width}`).toBeLessThanOrEqual(48);
    // A metre-sized disc filled most of this view; a flame and its glow stay a small patch.
    const color = await paint(page);
    measured.push(`${viewport.width} close flame=${near}px overview=${far}px largest=${color.largest.toFixed(4)}`);
    expect(color.largest, `close slab at ${viewport.width}`).toBeLessThanOrEqual(0.01);
  }
  console.log(measured.join("\n"));
});
