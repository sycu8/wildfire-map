import type { Page } from "@playwright/test";

export async function mockSatellite(page: Page) {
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
}
