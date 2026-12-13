import { test, expect } from "@playwright/test";

test("verified map point reveals its matched article on hover and tap; outside closes", async ({page})=>{
  await page.setViewportSize({width:1366,height:900});
  await page.addInitScript(()=>{
    localStorage.setItem("firetrace-tour","1");
    const original=HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype,"getContext",{configurable:true,value:function(this:HTMLCanvasElement,kind:string,...args:unknown[]){
      return kind.startsWith("webgl")?null:Reflect.apply(original,this,[kind,...args]);
    }});
  });
  const time=new Date(Date.now()-60000).toISOString();
  await page.route("**/api/detections**",route=>route.fulfill({json:{
    cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code","id","label","verified"],
    rows:[[15.4,108.6,25,"n","N",time,"48","det-center","likely_fire",1]],total:1
  }}));
  await page.route("**/api/provinces",route=>route.fulfill({json:{type:"FeatureCollection",features:[]}}));
  await page.route("**/api/stats**",route=>route.fulfill({json:{total:1,provinces:[]}}));
  await page.route("**/api/meta",route=>route.fulfill({json:{freshness:{latest_detection_utc:time},sources:[]}}));
  await page.route("**/api/fire/det-center",route=>route.fulfill({json:{id:"det-center",news:[{url:"https://example.com/report",summary:"Tin cháy rừng đã đối chiếu",source_name:"Báo mẫu",published_at:time}]}}));
  await page.goto("/");
  const canvas=page.getByTestId("flat-map-canvas");
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId("legend-verified")).toContainText("Có tin báo liên quan");
  const legend = page.getByTestId("map-legend-details");
  const summary = legend.locator("summary");
  const cases = legend.getByRole("link", { name: "Tra cứu vụ việc", includeHidden: true });
  await expect(cases).toBeHidden();
  await summary.click();
  await expect(cases).toBeVisible();
  await expect(cases).toHaveAttribute("href", "/vu-viec");
  await expect(legend).toContainText("Chỉ hiển thị hồ sơ công khai.");
  await summary.press("Enter");
  await expect(cases).toBeHidden();
  await expect(page.getByTestId("total")).toContainText("1");
  const bounds=(await canvas.boundingBox())!;
  const timeline = await page.getByTestId("timeline-dock").boundingBox();
  const visibleHeight = bounds.height - Math.min(bounds.height * .2, timeline?.height ?? 0);
  const x=bounds.x+bounds.width/2,y=bounds.y+visibleHeight/2;
  await page.mouse.move(x,y);
  const popup=page.getByTestId("map-news-popup");
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("link",{name:"Tin cháy rừng đã đối chiếu"})).toHaveAttribute("href","https://example.com/report");
  await expect(popup).toContainText("Báo mẫu");
  await page.mouse.move(bounds.x+15,bounds.y+15);
  await expect(popup).toBeHidden();
  await page.mouse.click(x,y);
  await expect(popup).toBeVisible();
  const cautions = popup.getByTestId("evidence-cautions");
  const toggle = cautions.locator("summary");
  const note = cautions.locator("p").first();
  await expect(toggle).toHaveText("Điểm lưu ý");
  await expect(note).toBeHidden();
  await toggle.click();
  await expect(note).toBeVisible();
  await expect(cautions.locator("p")).toHaveCount(4);
  await toggle.press("Enter");
  await expect(note).toBeHidden();
  await expect(popup.getByTestId("evidence-sources")).toBeVisible();
  await popup.getByRole("button",{name:"Đóng / Close"}).click();
  await expect(popup).toBeHidden();
});
