import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

const origin = "https://chayrung.vn";
const gtm = "https://www.googletagmanager.com/gtm.js?id=GTM-5HGLWWD5";
const asset = (path: string) => fileURLToPath(new URL("../dist" + path, import.meta.url));
const events = (page: Page) => page.evaluate(() =>
  ((window as Window & {dataLayer?: IArguments[]}).dataLayer ?? [])
    .filter(entry => entry[0] === "event")
    .map(entry => ({event: entry[1], ...entry[2]})),
);

// Exercise the production URL guard with local files. No traffic leaves the browser.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === gtm) return route.fulfill({ contentType: "application/javascript", body: "" });
    if (url.origin !== origin) return route.abort();
    if (request.isNavigationRequest()) return route.fulfill({ path: asset("/index.html") });
    if (url.pathname.startsWith("/assets/")) return route.fulfill({ path: asset(url.pathname) });
    return route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem("firetrace-tour", "1");
    Object.defineProperty(window, "WebGL2RenderingContext", {value: undefined});
  });
});

test("one map view and one event per selection, never on hover", async ({ page }) => {
  const time = new Date(Date.now() - 60000).toISOString();
  await page.route("**/api/detections**", route => route.fulfill({json:{
    cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code","id","label","verified"],
    rows:[[15.4,108.6,25,"n","N",time,"48","det-center","likely_fire",1]],total:1
  }}));
  await page.route("**/api/provinces", route => route.fulfill({json:{type:"FeatureCollection",features:[]}}));
  await page.route("**/api/stats**", route => route.fulfill({json:{total:1,provinces:[]}}));
  await page.route("**/api/meta", route => route.fulfill({json:{freshness:{latest_detection_utc:time},sources:[]}}));
  await page.goto(origin);
  await expect(page.getByTestId("total")).toContainText("1");
  const canvas = page.getByTestId("flat-map-canvas");
  await expect(canvas).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  const timeline = await page.getByTestId("timeline-dock").boundingBox();
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + (bounds.height - Math.min(bounds.height * .2, timeline?.height ?? 0)) / 2;
  await page.mouse.move(x,y);
  await expect(page.getByTestId("map-news-popup")).toBeVisible();
  expect(await events(page)).toEqual([{event:"map_view"}]);
  await page.mouse.click(x,y);
  await page.keyboard.press("Escape");
  await page.mouse.click(x,y);
  expect(await events(page)).toEqual([{event:"map_view"}, ...Array(2).fill({event:"hotspot_click",click_source:"map"})]);
});

test("only valid province details emit a view and privacy opt-out suppresses it", async ({page}) => {
  const period = {from:"2026-12-01",to:"2026-12-07",count:0};
  await page.route("**/api/tinh/da-nang", route => route.fulfill({json:{
    code:"48",slug:"da-nang",name_vi:"Đà Nẵng",name_en:"Da Nang",
    stats:{days_7:period,days_30:period},
    disclaimer:{vi:"Điểm nhiệt không phải đám cháy đã xác nhận",en:"A hotspot is not a confirmed fire"}
  }}));
  await page.goto(origin+"/tinh/da-nang");
  await expect(page.getByTestId("province-name")).toHaveText("Đà Nẵng");
  expect(await events(page)).toEqual([{event:"province_view",province_code:"48",view_source:"page"}]);
  await page.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", {value:true}));
  await page.reload();
  await expect(page.getByTestId("province-name")).toHaveText("Đà Nẵng");
  expect(await events(page)).toEqual([]);
});

test("only successful activations load GTM, with no form values", async ({page}) => {
  let loads = 0;
  page.on("request", request => { if (request.url() === gtm) loads++; });
  await page.route("**/api/incidents/options", route => route.fulfill({json:{provinces:[{code:"52",name:"Gia Lai"}]}}));
  await page.route("**/api/subscriptions?province=52", route => route.fulfill({json:{communes:[]}}));
  let state = "failed";
  await page.route("**/api/subscriptions", route => {
    if (route.request().method() === "GET") return route.fulfill({json:{subscriptions:[],items:[]}});
    if (state === "failed") return route.fulfill({status:400,json:{error:"consent_required"}});
    return route.fulfill({json:{ok:true,activated:state === "new"}});
  });
  await page.goto(origin+"/theo-doi");
  const submit = page.getByRole("button", {name:"Đăng ký theo dõi"});
  await submit.click();
  await expect(page.getByRole("status")).toContainText("đồng ý");
  await page.getByRole("checkbox").check();
  state = "edit";
  await submit.click();
  await expect(submit).toBeEnabled();
  expect(loads).toBe(0);
  expect(await events(page)).toEqual([]);
  state = "new";
  await submit.click();
  await expect(submit).toBeEnabled();
  await expect.poll(() => loads).toBe(1);
  expect(await events(page)).toEqual([{event:"alert_subscribe"}]);
  state = "edit";
  await submit.click();
  await expect(submit).toBeEnabled();
  expect(await events(page)).toEqual([{event:"alert_subscribe"}]);
  expect(loads).toBe(1);
});
