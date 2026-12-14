import {test,expect} from "@playwright/test";

test("deployment: HTML revalidates and missing bundles are never cached as HTML",async({request})=>{
  const home=await request.get("/");
  expect(home.headers()["cache-control"]).toContain("no-cache");
  const entry=(await home.text()).match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  expect(entry).toBeTruthy();
  const script=await request.get(entry!);
  expect(script.headers()["content-type"]).toContain("javascript");
  expect(script.headers()["cache-control"]).toContain("immutable");
  for(const path of ["/assets/unknown-Z2exU33_.js","/assets/missing.css"]){
    const miss=await request.get(path);
    expect(miss.status()).toBe(404);
    expect(miss.headers()["cache-control"]).toContain("no-store");
    expect(miss.headers()["content-type"]||"").not.toContain("html");
  }
});

for(const persistent of [false,true])test("deployment: entry failure retries only once, persistent="+persistent,async({page})=>{
  let attempts=0;
  await page.route(/\/assets\/index-[\w-]+\.js$/,route=>{
    if(route.request().isNavigationRequest())return route.continue();
    if(++attempts===1||persistent)return route.abort();
    return route.continue();
  });
  await page.goto("/?demo=1#map",{waitUntil:"domcontentloaded"});
  if(persistent){
    await expect(page.getByRole("button",{name:/Chưa tải được bản đồ/})).toBeVisible();
    await expect(page.locator("#app h1").first()).toBeVisible();
    expect(attempts).toBe(2);
  }else{
    await expect(page.getByTestId("flat-map-canvas")).toBeVisible();
    expect(attempts).toBeGreaterThanOrEqual(2);
  }
  expect(page.url()).toContain("/?demo=1#map");
});

test("deployment: failed detailed map leaves a working 2D map",async({page})=>{
  let failures=0;
  await page.route(/\/assets\/maplibre-deck-adapter-[\w-]+\.js$/,route=>{failures++;return route.abort()});
  await page.goto("/?demo=1");
  const canvas=page.getByTestId("flat-map-canvas");
  await expect(canvas).toBeVisible();
  const map=page.locator("#map");
  const zoom=Number(await map.getAttribute("data-zoom"));
  await canvas.press("+");
  await expect.poll(()=>failures).toBeGreaterThan(0);
  await expect(map).toHaveAttribute("data-engine","flat");
  await expect(canvas).toBeVisible();
  await canvas.press("+");
  await expect.poll(async()=>Number(await map.getAttribute("data-zoom"))).toBeGreaterThan(zoom+.5);
});
