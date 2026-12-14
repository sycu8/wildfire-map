import { test, expect, type Page } from "@playwright/test";

test.use({viewport:{width:390,height:800},geolocation:{latitude:14.11111,longitude:108.34567,accuracy:12},permissions:["geolocation"],hasTouch:true});
const time=new Date(Date.now()-900000).toISOString();
async function fixture(page:Page,pc?:{linked:boolean}) {
  const pass={key:919,lat:14.12,lon:108.35,time,satellite:"N20",province:"52",wgs84:true};
  await page.route("**/api/detections**",r=>r.fulfill({json:{
    cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code","id","label","verified"],
    rows:pc&&!pc.linked?[]:[[14.12,108.35,20,"high","NOAA-21",time,"52","det-near","likely_fire",0]],total:pc&&!pc.linked?0:1}}));
  await page.route("**/api/provinces",r=>r.fulfill({json:{type:"FeatureCollection",features:[{type:"Feature",properties:{code:"52",name:"Gia Lai"},geometry:{type:"Polygon",coordinates:[[[107,13],[109,13],[109,15],[107,15],[107,13]]]}}]}}));
  await page.route("**/api/stats**",r=>r.fulfill({json:{total:1,provinces:[]}}));
  await page.route("**/api/meta",r=>r.fulfill({json:{freshness:{latest_detection_utc:time}}}));
  await page.route("**/api/incidents?**",r=>r.fulfill({json:{items:[]}}));
  await page.route("**/api/incidents/reportable",r=>r.fulfill({json:{
    items:pc&&!pc.linked?[]:[{id:"det-near",incident:null}],
    pcccr:pc?[{...pass,match:pc.linked?"det-near":undefined}]:[]
  }}));
  await page.route("**/api/fire/det-near",r=>r.fulfill({json:{id:"det-near",lat:14.12,lon:108.35,time_utc:time}}));
  await page.route("**/api/reports/config",r=>r.fulfill({json:{enabled:true,sitekey:"local-fixture"}}));
  await page.route("https://challenges.cloudflare.com/**",r=>r.fulfill({contentType:"application/javascript",body:'window.turnstile={render(_,opts){opts.callback("fixture");return "local"}}'}));
  await page.goto("/");
  await expect(page.getByTestId("near-invite")).toBeVisible();
}
test("5 km invitation to pending report, no GPS in requests, no repeat",async({page})=>{
  const requests:string[]=[];
  page.on("request",r=>{if(r.url().includes("/api/"))requests.push(r.url()+" "+(r.postData()||""))});
  let posted="";
  await page.route("**/api/reports",r=>{posted=r.request().postDataBuffer()!.toString();return r.fulfill({json:{id:"report-fixture"}})});
  await fixture(page);
  await expect(page.locator(".nearby-call")).toHaveAttribute("href","tel:114");
  await page.getByRole("button",{name:"Tôi có thông tin"}).tap();
  await expect(page.locator(".near-types a")).toHaveCount(8);
  await page.locator('.near-types a[href$="=crop"]').tap();
  await expect(page.locator('[name="lat"]')).toHaveValue("14.12");
  await expect(page.locator('[name="lon"]')).toHaveValue("108.35");
  await expect(page.locator('[name="reported_type"]:checked')).toHaveValue("crop");
  await page.locator('[name="observed_at"]').fill("2026-11-11T10:30");
  await page.locator("textarea").fill("Ghi nhận thử tại địa phương");
  await page.locator("button[type=submit]").click();
  await expect(page.getByText(/Đang chờ duyệt/)).toBeVisible();
  expect(posted).toContain("det-near");expect(posted).toContain("crop");
  await page.goto("/");
  await expect(page.getByTestId("nearby-alert")).toBeVisible();
  await expect(page.getByTestId("near-invite")).toBeHidden();
  expect(requests.join(" ")).not.toMatch(/14\.11111|108\.34567/);
});
test("mute invitations keeps the safety alert on next visit",async({page})=>{
  await fixture(page);
  await page.getByText("Tạm ẩn 24 giờ",{exact:true}).tap();
  await page.reload();
  await expect(page.locator(".nearby-call")).toBeVisible();
  await expect(page.getByTestId("near-invite")).toBeHidden();
});
test("open nearby detection with no province sheet",async({page})=>{
  await fixture(page);
  await page.locator(".near-view").tap();
  await expect(page.getByTestId("map-news-popup")).toBeVisible();
  await expect(page.getByTestId("sheet")).toBeHidden();
  await expect(page.getByTestId("nearby-alert")).toBeHidden();
  const map=page.locator("#map"), popup=page.getByTestId("map-news-popup"), sheet=page.getByTestId("sheet");
  await expect(popup.locator(".hotspot-distance")).toHaveText("Cách bạn ≈ 1,09 km");
  await expect(map).toHaveAttribute("data-engine","maplibre");
  await expect(map).toHaveAttribute("data-zoom","12.00");
  await popup.locator("button").first().tap();
  await expect(popup).toBeHidden();
  // At the camera target, account for the 54px top and 66px bottom padding.
  const box=(await map.boundingBox())!;
  await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2-6);
  await expect(popup.locator(".hotspot-distance")).toHaveText("Cách bạn ≈ 1,09 km");
  await expect(popup).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(map).toHaveAttribute("data-zoom","12.00");
  // A separate tap on the polygon must still open its province, without details.
  await page.touchscreen.tap(box.x+93,box.y+86);
  await expect(sheet).toBeVisible();
  await expect(popup).toBeHidden();
});
test("standalone PCCCR nearby report uses original point and suppresses the later matched invitation",async({page})=>{
  let posted="";
  const pc={linked:false};
  await page.route("**/api/reports",r=>{posted=r.request().postDataBuffer()!.toString();return r.fulfill({json:{id:"pc-report-fixture"}})});
  await fixture(page,pc);
  await expect(page.locator(".near-meta")).toContainText("PCCCR · VT N20");
  await page.locator(".near-share").tap();
  await page.locator('.near-types a[href$="=crop"]').tap();
  await expect(page).toHaveURL(/ghi-nhan\?pcccr=919#nearby=crop/);
  await expect(page.locator('[name="lat"]')).toHaveValue("14.12");
  await expect(page.locator('[name="lon"]')).toHaveValue("108.35");
  await expect(page.locator('[name="lat"]')).not.toBeEditable();
  await expect(page.locator('[name="reported_type"]:checked')).toHaveValue("crop");
  await page.locator('[name="observed_at"]').fill("2026-11-11T10:30");
  await page.locator("textarea").fill("Ghi nhận thử tại địa phương");
  await page.locator("button[type=submit]").tap();
  await expect(page.getByText(/Đang chờ duyệt/)).toBeVisible();
  expect(posted).toMatch(/name="pcccr_id"\s+919/);expect(posted).not.toContain("observation_id");
  pc.linked=true;
  await page.goto("/");
  await expect(page.locator(".nearby-call")).toBeVisible();
  await expect(page.getByTestId("near-invite")).toBeHidden();
});
test("standalone PCCCR opens the map popup even before the daily snapshot loads",async({page})=>{
  await fixture(page,{linked:false});
  await page.locator(".near-view").tap();
  const popup=page.getByTestId("map-news-popup");
  await expect(popup).toContainText("VT N20 · PCCCR");
  await expect(popup.locator(".observation-action")).toHaveAttribute("href","/ghi-nhan?pcccr=919");
  await expect(page.getByTestId("sheet")).toBeHidden();
  await page.reload();
  await expect(page.locator(".nearby-call")).toBeVisible();
  await expect(page.getByTestId("near-invite")).toBeHidden();
});

for(const fallback of [false,true])test("nearby overlapping PCCCR points keep separate details and report links, fallback="+fallback,async({page})=>{
  if(fallback)await page.addInitScript(()=>{Object.defineProperty(window,"WebGL2RenderingContext",{value:undefined})});
  else await page.addInitScript(()=>{
    // Keep a single watch alive across fixes, then simulate GPS loss.
    navigator.geolocation.watchPosition=(success,error)=>{
      const fix=(latitude:number)=>success({coords:{latitude,longitude:108.34567,accuracy:12}} as GeolocationPosition);
      window.addEventListener("test-gps-move",()=>fix(14.11221));
      window.addEventListener("test-gps-return",()=>fix(14.11111));
      window.addEventListener("test-gps-loss",()=>error?.({code:2} as GeolocationPositionError));
      queueMicrotask(()=>fix(14.11111));
      return 1;
    };
  });
  await page.route("**/api/detections**",r=>r.fulfill({json:{
    cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code","id","label","verified"],
    rows:[],total:0,combined_total:2,pcccr:["AQUA","N21"].map((satellite,i)=>({
      key:222+i,lat:fallback||i?14.11111:14.11211,lon:108.34567,satellite,time:i?new Date(Date.parse(time)-60000).toISOString():time,province:"52",wgs84:true
    }))
  }}));
  await page.route("**/api/provinces",r=>r.fulfill({json:{type:"FeatureCollection",features:[]}}));
  await page.route("**/api/stats**",r=>r.fulfill({json:{total:2,provinces:[]}}));
  await page.route("**/api/meta",r=>r.fulfill({json:{freshness:{latest_detection_utc:time}}}));
  await page.route("**/api/incidents/reportable",r=>r.fulfill({json:{items:[]}}));
  await page.goto("/");
  await page.getByTestId("nearby-alert").locator(":scope > div > button").tap();
  await page.locator(".near-focus").tap();
  await expect(page.locator("#map")).toHaveAttribute("data-engine",fallback?"flat":"maplibre");
  const group=page.getByRole("button",{name:"Xem 2 điểm nhiệt gần nhau"});
  await expect(group).toHaveText("2");
  await group.tap();
  const box=page.getByTestId("map-news-popup");
  const rows=box.locator(".overlap-list button");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(fallback?"AQUA":"N21");
  await expect(box.locator(".overlap-distance")).toHaveText(["≈ 0 m",fallback?"≈ 0 m":"≈ 111 m"]);
  if(!fallback){
    await page.evaluate(()=>window.dispatchEvent(new Event("test-gps-move")));
    await expect(rows.first()).toContainText("AQUA");
    await expect(box.locator(".overlap-distance")).toHaveText(["≈ 11 m","≈ 122 m"]);
    await expect(rows.last()).toBeFocused();
  }
  for(const [i,code] of ["AQUA","N21"].entries()){
    await box.getByRole("button",{name:new RegExp(code)}).tap();
    await expect(box).toContainText("VT "+code+" · PCCCR");
    await expect(box.locator(".hotspot-distance")).toHaveText("Cách bạn ≈ "+(fallback?0:i?122:11)+" m");
    await expect(box.locator(".observation-action")).toHaveAttribute("href","/ghi-nhan?pcccr="+(222+i));
    await box.locator(".overlap-back").tap();
    await expect(box.locator(".hotspot-distance")).toBeHidden();
  }
  if(!fallback){
    await box.getByRole("button",{name:/N21/}).tap();
    await page.evaluate(()=>window.dispatchEvent(new Event("test-gps-return")));
    await expect(box.locator(".hotspot-distance")).toHaveText("Cách bạn ≈ 0 m");
    await page.evaluate(()=>window.dispatchEvent(new Event("test-gps-loss")));
    await expect(box.locator(".hotspot-distance")).toBeHidden();
    await expect(box).toContainText("VT N21 · PCCCR");
    await box.locator(".overlap-back").tap();
    await expect(box.locator(".overlap-distance")).toHaveCount(0);
    await expect(box).toContainText("Bật định vị");
    await expect(rows.first()).toContainText("AQUA");
  }
  await page.keyboard.press("Escape");
  await expect(box).toBeHidden();
  await expect(page.getByTestId("total")).toHaveText("2");
  await expect(page.getByTestId("sheet")).toBeHidden();
});

test("U Minh: three PCCCR observations rejected by FIRMS remain on map and available nearby",async({page})=>{
  const pc=[{key:1955413,lat:9.43526,lon:104.98787,nearBuilt:true},{key:1955401,lat:9.438,lon:104.99,nearBuilt:true},{key:1955402,lat:9.433,lon:104.994,nearBuilt:true}].map(p=>({...p,time,satellite:"N20",province:"96",match:"filtered-"+p.key}));
  await page.context().setGeolocation({latitude:9.43526,longitude:104.98787,accuracy:10});
  let feeds=0,daily=0;
  await page.route("**/api/detections**",r=>{feeds++;return r.fulfill({json:{cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code","id","label","verified"],rows:[],total:0,pcccr:pc,combined_total:3}})});
  await page.route("**/api/pcccr/passes/**",r=>{daily++;return r.abort()});
  await page.route("**/api/provinces",r=>r.fulfill({json:{type:"FeatureCollection",features:[{type:"Feature",properties:{code:"96",name_vi:"Cà Mau",name_en:"Ca Mau"},geometry:{type:"Polygon",coordinates:[[[104,8],[106,8],[106,10],[104,10],[104,8]]]}}]}}));
  await page.route("**/api/stats**",r=>r.fulfill({json:{total:3,provinces:[]}}));
  await page.route("**/api/meta",r=>r.fulfill({json:{freshness:{latest_detection_utc:time}}}));
  await page.route("**/api/incidents?**",r=>r.fulfill({json:{items:[]}}));
  await page.route("**/api/incidents/reportable",r=>r.fulfill({json:{items:[],pcccr:pc}}));
  await page.goto("/");
  await expect(page.getByTestId("near-invite")).toBeVisible();
  await expect(page.getByTestId("location-status")).toHaveText("Quanh tôi · 5 km · 24 giờ 3 điểm nhiệt");
  await expect(page.getByTestId("total")).toHaveText("3");
  await expect(page.locator(".pc-stats")).toContainText("PCCCR 3");
  await expect(page.getByText(/Quanh tôi/)).toHaveCount(1);
  expect(feeds).toBe(1);expect(daily).toBe(0);
  await page.locator(".near-share").tap();
  await expect(page.locator('.near-types a[href$="=crop"]')).toHaveAttribute("href","/ghi-nhan?pcccr=1955413#nearby=crop");
  await page.locator(".near-view").tap();
  await expect(page.getByTestId("map-news-popup")).toContainText("VT N20 · PCCCR");
  await expect(page.getByTestId("sheet")).toBeHidden();
  await expect(page.getByTestId("map-news-popup").locator(".observation-action")).toHaveAttribute("href","/ghi-nhan?pcccr=1955413");
});
