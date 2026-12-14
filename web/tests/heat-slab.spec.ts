import { mockSatellite } from "./mock-satellite.ts";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const fixtureDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures/api");
const meta = JSON.parse(readFileSync(join(fixtureDir, "meta.json"), "utf8"));
meta.freshness.latest_detection_utc = "2026-10-18T12:00:00Z";
const stats = JSON.parse(readFileSync(join(fixtureDir, "stats.json"), "utf8"));

/** r3 kept the largest fused red blob at or under 0.31% of the canvas. */
const SOLID_RED_CAP = 0.0031;

function box(code: string, nameVi: string, nameEn: string, lon: number, lat: number, w: number, h: number) {
  return {
    type: "Feature",
    properties: { id: code, code, province_code: code, name_vi: nameVi, name_en: nameEn, parent_id: null, kind: "province" },
    geometry: {
      type: "Polygon",
      coordinates: [[
        [lon - w, lat - h * 0.1],
        [lon - w * 0.25, lat - h],
        [lon + w * 0.4, lat - h * 0.35],
        [lon + w, lat + h * 0.15],
        [lon + w * 0.1, lat + h],
        [lon - w * 0.5, lat + h * 0.45],
        [lon - w, lat - h * 0.1],
      ]],
    },
  };
}

const provinces = {
  type: "FeatureCollection",
  features: [
    box("66", "Đắk Lắk", "Dak Lak", 108.05, 12.75, 1.1, 0.7),
    box("64", "Gia Lai", "Gia Lai", 108.1, 13.9, 0.9, 0.55),
    box("48", "Đà Nẵng", "Da Nang", 108.2, 16.05, 0.35, 0.3),
    box("40", "Nghệ An", "Nghe An", 105.3, 19.2, 0.8, 0.7),
    box("01", "Hà Nội", "Ha Noi", 105.8, 21.05, 0.4, 0.35),
  ],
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

function raw(points: { lat: number; lon: number; frp: number; code: string }[]) {
  return {
    cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
    rows: points.map((point) => [point.lat, point.lon, point.frp, "n", "VIIRS", "2026-10-17T06:00:00Z", point.code]),
    total: points.length,
    truncated: false,
  };
}

function denseRaw() {
  const points = [];
  for (let lat = 10.5; lat <= 21.5; lat += 0.22) {
    for (let lon = 103.5; lon <= 109; lon += 0.22) {
      points.push({ lon, lat, frp: 0.6 + ((Math.round(lon + lat) % 5) * 0.4), code: "66" });
    }
  }
  return raw(points);
}

function yearHeat() {
  const bins = [];
  for (let lat = 9.125; lat <= 22.2; lat += 0.25) {
    for (let lon = 103.125; lon <= 109.4; lon += 0.25) {
      bins.push({ lon, lat, count: 12, frp_sum: 5576, frp_max: 40 });
    }
  }
  return {
    detections: {
      cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
      rows: [],
      total: 20000,
      truncated: true,
    },
    heat: { cell: "0.25", bins },
  };
}

const payloads = {
  "30d": { detections: denseRaw(), heat: { bins: [] } },
  "5y": yearHeat(),
  "1y": {
    detections: {
      cols: ["lat", "lon", "frp", "confidence", "satellite", "acq_datetime_utc", "province_code"],
      rows: [],
      total: 8000,
      truncated: true,
    },
    heat: {
      bins: [
        { lon: 108.0, lat: 12.7, count: 300, frp_sum: 5576, frp_max: 40 },
        { lon: 108.3, lat: 12.9, count: 220, frp_sum: 5576, frp_max: 40 },
        { lon: 108.1, lat: 13.9, count: 90, frp_sum: 4000, frp_max: 20 },
        { lon: 108.2, lat: 16.05, count: 40, frp_sum: 900, frp_max: 12 },
        { lon: 105.3, lat: 19.2, count: 15, frp_sum: 200, frp_max: 8 },
        { lon: 105.8, lat: 21.05, count: 4, frp_sum: 40, frp_max: 4 },
      ],
    },
  },
};

async function mockSets(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockSatellite(page);
  await page.addInitScript(() => localStorage.setItem("firetrace-tour", "1"));
  await page.clock.setFixedTime(new Date(meta.freshness.latest_detection_utc));
  await page.route("**/api/**", (route) => {
    const url = route.request().url();
    if (url.includes("/api/meta")) return route.fulfill({ json: meta });
    if (url.includes("/api/stats")) return route.fulfill({ json: stats });
    if (url.includes("/api/provinces")) return route.fulfill({ json: provinces });
    if (url.includes("/api/incidents")) return route.fulfill({ json: { items: [] } });
    const preset = presetOf(url);
    // The grid renderer is used only for truncated short windows now.
    const payload = preset === "30d" ? payloads["30d"] : preset === "24h" ? payloads["5y"] : payloads["1y"];
    if (url.includes("/api/heat")) return route.fulfill({ json: payload.heat });
    return route.fulfill({ json: payload.detections });
  });
}

async function showPreset(page: Page, preset: string, flat: boolean): Promise<void> {
  const frames = () => page.evaluate(() => Number(document.querySelector("#map")?.dataset.frames ?? 0));
  const before = await frames();
  if (preset !== "7d") await page.locator(`[data-preset="${preset}"]`).click();
  await page.waitForFunction((start) => Number(document.querySelector("#map")?.dataset.frames ?? 0) > start, before);
  let settling = 400;
  if (flat) {
    const button = page.getByTestId("flat");
    if ((await button.getAttribute("aria-pressed")) === "true") {
      const mid = await frames();
      await button.click();
      await page.waitForFunction((start) => Number(document.querySelector("#map")?.dataset.frames ?? 0) > start, mid);
      settling = 1200;
    }
  }
  await page.waitForTimeout(settling);
}

async function solidRed(page: Page): Promise<{ share: number; largestShare: number }> {
  return page.evaluate(() => {
    const canvas = [...document.querySelectorAll("#map canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!(canvas instanceof HTMLCanvasElement)) return { share: 1, largestShare: 1 };
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { share: 1, largestShare: 1 };
    ctx.drawImage(canvas, 0, 0);
    const data = ctx.getImageData(0, 0, copy.width, copy.height).data;
    const width = copy.width;
    const height = copy.height;
    const mask = new Uint8Array(width * height);
    let count = 0;
    for (let p = 0, i = 0; p < mask.length; p += 1, i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      if (r >= 180 && g <= 90 && b <= 70 && r > g + 90 && r > b + 100) {
        mask[p] = 1;
        count += 1;
      }
    }
    const seen = new Uint8Array(mask.length);
    let largest = 0;
    const stack: number[] = [];
    for (let start = 0; start < mask.length; start += 1) {
      if (!mask[start] || seen[start]) continue;
      let size = 0;
      stack.push(start);
      seen[start] = 1;
      while (stack.length) {
        const cur = stack.pop() ?? 0;
        size += 1;
        const x = cur % width;
        const neighbors = [cur - 1, cur + 1, cur - width, cur + width];
        for (const next of neighbors) {
          if (next < 0 || next >= mask.length || seen[next] || !mask[next]) continue;
          if ((next === cur - 1 && x === 0) || (next === cur + 1 && x === width - 1)) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
      if (size > largest) largest = size;
    }
    const pixels = width * height;
    return { share: count / pixels, largestShare: largest / pixels };
  });
}

// A slow software renderer on one viewport must not exhaust another case's time budget.
for (const viewport of [{ width: 390, height: 844 }, { width: 1366, height: 768 }]) {
  for (const preset of ["30d", "24h"] as const) {
    const layer = preset === "30d" ? "30d raw fires" : "archived 5y heat bins";
    test(`${layer} stay separate at ${viewport.width}`, async ({ page }) => {
      test.setTimeout(90_000);
      await mockSets(page);
      await page.setViewportSize(viewport);
      await page.goto("/?legacy3d=1", { waitUntil: "domcontentloaded" });
      await showPreset(page, preset, true);
      const red = await solidRed(page);
      expect(red.largestShare, `${preset} at ${viewport.width} fused slab ${red.largestShare} share ${red.share}`).toBeLessThanOrEqual(SOLID_RED_CAP);
      // Check the connected region as well as total red coverage.
      expect(red.share, `${preset} at ${viewport.width} solid red ${red.share}`).toBeLessThanOrEqual(0.16);
    });
  }
}

test("count pills stay on the map at 360, 390, and 1366", async ({ page }) => {
  test.setTimeout(90_000);
  await mockSets(page);
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/?legacy3d=1");
    await showPreset(page, "7d", false);
    const pills = page.locator("#map .pill[data-fire='1']:not([hidden])");
    const texts = await pills.allTextContents();
    const codes = await pills.evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.province ?? ""));
    expect(new Set(codes).size, texts.join(" | ")).toBe(codes.length);
    expect(texts.some((text) => text.includes("520"))).toBe(true);
    expect(texts.some((text) => text.includes("5576"))).toBe(false);
    expect(texts.every((text) => /điểm nhiệt|hotspots?/.test(text))).toBe(true);
    expect(texts.some((text) => /trước|vừa xong|\bago\b|just now/.test(text)), "heat bins carry no time").toBe(false);
    expect(texts.some((text) => /FRP|MW|VIIRS|MODIS|NOAA|\b[A-Z]{2,}\d*\b/.test(text))).toBe(false);
    expect(texts.some((text) => /độ nóng|\bheat\b/.test(text))).toBe(false);
    if (viewport.width <= 760) expect(texts.length).toBeLessThanOrEqual(3);
    if (viewport.width === 390) {
      const mark = await page.locator(".wordmark").boundingBox();
      expect(mark?.height ?? 0).toBeGreaterThanOrEqual(23);
    }
    const boxes = await pills.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, text: node.textContent ?? "" };
      }),
    );
    const blockers = await page.locator(".topbar, .dock, .panel, .legend").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      }),
    );
    for (const pill of boxes) {
      expect(pill.left, pill.text).toBeGreaterThanOrEqual(-1);
      expect(pill.top, pill.text).toBeGreaterThanOrEqual(-1);
      expect(pill.right, pill.text).toBeLessThanOrEqual(viewport.width + 1);
      expect(pill.bottom, pill.text).toBeLessThanOrEqual(viewport.height + 1);
      for (const block of blockers) {
        const overlaps = pill.left < block.right && pill.right > block.left && pill.top < block.bottom && pill.bottom > block.top;
        expect(overlaps, pill.text).toBe(false);
      }
    }
  }
});

test("each explanation button is unique", async ({ page }) => {
  await mockSets(page);
  await page.goto("/?legacy3d=1");
  const counts = await page.locator("[data-info]").evaluateAll((nodes) => {
    const tally = new Map<string, number>();
    for (const node of nodes) {
      const id = (node as HTMLElement).dataset.info ?? "";
      tally.set(id, (tally.get(id) ?? 0) + 1);
    }
    return [...tally.entries()];
  });
  for (const [id, count] of counts) expect(count, id).toBe(1);
});
