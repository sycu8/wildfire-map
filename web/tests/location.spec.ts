import { test, expect } from "@playwright/test";

test.use({ geolocation: { latitude: 10, longitude: 106, accuracy: 20 }, permissions: ["geolocation"] });

for (const fallback of [false, true]) {
  test(`first visit requests location, warns, keeps marker visible at overview zoom and stops (fallback=${fallback})`, async ({page}) => {
    if (fallback) {
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type: string, ...args: unknown[]) {
          if (type === "webgl2" || type === "webgl" || type === "experimental-webgl") return null;
          return Reflect.apply(original, this, [type, ...args]);
        } as typeof original;
      });
    }
    // Keep the map engine handoff independent of the live style service.
    await page.route("https://tiles.openfreemap.org/styles/liberty", route => route.fulfill({
      json: {version:8,sources:{},layers:[{id:"background",type:"background"}]},
      headers: {"access-control-allow-origin":"*"},
    }));
    const now=new Date(Date.now()-60000).toISOString();
    let reads=0;
    await page.route("**/api/detections**", route=>{
      reads++;
      expect(new URL(route.request().url()).searchParams.get("bbox")).toBe("102,6.5,117.5,23.5");
      return route.fulfill({json:{cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code"],rows:[[10.02,106,20,"high","VIIRS",now,"79"]],total:1}});
    });
    await page.route("**/api/meta",route=>route.fulfill({json:{freshness:{latest_detection_utc:now}}}));
    await page.goto("/?demo=1");
    const popup=page.getByTestId("nearby-alert");
    await expect(popup).toBeVisible();
    expect(reads).toBeGreaterThan(0);
    await expect(popup.locator("a")).toHaveAttribute("href","tel:114");
    await expect(popup).toContainText("chưa xác nhận cháy");
    await popup.getByRole("button", {name:"Đóng"}).click();

    const map=page.locator("#map");
    if(fallback) await expect(map).toHaveAttribute("data-engine","flat");
    if (!fallback) {
      await expect(map).toHaveAttribute("data-engine", "maplibre");
      await expect(page.getByTestId("flat-map-canvas")).toHaveCount(0);
    }
    const marker=page.getByTestId("user-location-marker");
    await expect(marker).toHaveCount(1);
    await expect(marker).toBeVisible();
    await expect(marker).toHaveCSS("width","24px");
    await expect(marker).toHaveCSS("height","24px");
    await expect.poll(async()=>Number(await map.getAttribute("data-zoom"))).toBeGreaterThan(8);
    const startZoom=Number(await map.getAttribute("data-zoom"));
    const box=await marker.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);
    await page.mouse.wheel(0,1200);
    await expect.poll(async()=>Number(await map.getAttribute("data-zoom"))).toBeLessThan(startZoom-0.4);
    await expect(marker).toBeVisible();
    await expect(marker).toHaveCSS("width","24px");
    await expect(marker).toHaveCSS("height","24px");
    await expect(page.getByTestId("locate-me")).toHaveAttribute("aria-pressed","true");
    await page.locator(".near-focus").click();
    await expect(map).toHaveAttribute("data-nearby","");
    await expect(page.getByTestId("timeline-dock")).toBeHidden();
    await expect.poll(async()=>Number(await map.getAttribute("data-zoom"))).toBeGreaterThan(9);
    await expect.poll(async()=>{
      const m=await map.boundingBox(), gps=await marker.boundingBox();
      if(!m||!gps)return Infinity;
      return Math.hypot(gps.x+gps.width/2-m.x-m.width/2,gps.y+gps.height/2-m.y-m.height/2);
    }).toBeLessThan(12);
    await page.getByTestId("locate-me").click();
    await expect(map).not.toHaveAttribute("data-nearby","");
    await expect(page.getByTestId("locate-me")).toHaveAttribute("aria-pressed","false");
    await expect(marker).toBeHidden();
    await expect(popup).toBeHidden();
    await expect(page.getByTestId("location-status")).toBeHidden();
    await page.reload();
    await expect(page.getByTestId("locate-me")).toHaveAttribute("aria-pressed", "false");
    await expect(marker).toBeHidden();
    await page.getByTestId("locate-me").click();
    if (!fallback) await expect(page.getByTestId("flat-map-canvas")).toHaveCount(0);
    await expect(marker).toHaveCount(1);
    await expect(marker).toBeVisible();
  });
}

test("denial does not repeatedly ask; manual location remains available", async ({page}) => {
  await page.addInitScript(() => {
    navigator.geolocation.watchPosition = (_success, error) => {
      const count=Number(sessionStorage.getItem("gps-requests")||0);
      sessionStorage.setItem("gps-requests",String(count+1));
      setTimeout(()=>error?.({code:1,message:"Denied",PERMISSION_DENIED:1,POSITION_UNAVAILABLE:2,TIMEOUT:3}),0);
      return 1;
    };
    navigator.geolocation.clearWatch = ()=>{};
  });
  await page.goto("/?demo=1");
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("gps-requests"))).toBe("1");
  await expect(page.getByTestId("locate-me")).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(page.getByTestId("locate-me")).toBeVisible();
  expect(await page.evaluate(()=>sessionStorage.getItem("gps-requests"))).toBe("1");
  await page.getByTestId("locate-me").click();
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("gps-requests"))).toBe("2");
  await expect(page.getByTestId("location-status")).toContainText("Không lấy được vị trí");
});
