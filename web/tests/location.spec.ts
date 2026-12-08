import { test, expect } from "@playwright/test";

test.use({ geolocation: { latitude: 10, longitude: 106, accuracy: 20 }, permissions: ["geolocation"] });

test("location is opt-in, nearby detection warns and stop clears the alert", async ({page}) => {
  const now=new Date(Date.now()-60000).toISOString();
  let reads=0;
  await page.route("**/api/detections**", route=>{
    reads++;
    return route.fulfill({json:{cols:["lat","lon","frp","confidence","satellite","acq_datetime_utc","province_code"],rows:[[10.02,106,20,"high","VIIRS",now,"79"]],total:1}});
  });
  await page.route("**/api/meta",route=>route.fulfill({json:{freshness:{latest_detection_utc:now}}}));
  await page.goto("/?demo=1");
  await expect(page.getByTestId("nearby-alert")).toBeHidden();
  expect(reads).toBe(0);
  await page.getByTestId("locate-me").click();
  const popup=page.getByTestId("nearby-alert");
  await expect(popup).toBeVisible();
  await expect(popup.locator("a")).toHaveAttribute("href","tel:114");
  await expect(popup).toContainText("chưa xác nhận cháy");
  await popup.getByRole("button", {name:"Đóng"}).click();
  await page.getByTestId("clear-location").click();
  await expect(popup).toBeHidden();
  await expect(page.getByTestId("location-status")).toBeHidden();
});
