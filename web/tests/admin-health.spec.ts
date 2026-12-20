import { mockShell } from "./mock-shell";
import { expect, test } from "@playwright/test";

test("the public map and community pages never request the admin report", async ({page}) => {
  const requests: string[] = [];
  await page.route("**/api/**", route => {
    requests.push(new URL(route.request().url()).pathname);
    return route.fulfill({json:{items:[], provinces:[]}});
  });
  for(const path of ["/?demo=1","/vu-viec","/ghi-nhan","/theo-doi"]){
    await page.goto(path);
    await expect(path.includes("demo") ? page.getByTestId("forest-scope") : page.locator(".case-root h1")).toBeAttached();
    await expect(page.locator(".data-health,.case-data-health,[data-testid=data-health]")).toHaveCount(0);
  }
  expect(requests).not.toContain("/api/ops/data-health");
});

test("the Worker protects private pages and rejects unknown cases", async ({ request }) => {
  expect((await request.get("/kiem-lam")).status()).toBe(401);
  expect((await request.get("/kiem-lam/duyet")).status()).toBe(401);
  expect((await request.get("/vu-viec/missing-test-case")).status()).toBe(404);
});

for(const role of ["officer","reviewer","admin"]) {
  test("operational panel visibility for "+role,async({page})=>{
    let reads=0;
    await page.route("**/api/**", route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==="/api/ops/me")return route.fulfill({json:{email:"local@example.test",memberships:[{role,province_code:"52",unit:"Pilot"}]}});
      if(path==="/api/ops/data-health"){
        reads++;
        return route.fulfill({json:{health:{checked_at:"2026-12-13T05:00:00Z",status:"ok",jobs:[{id:"firms",status:"ok"}],sources:[]}}});
      }
      if(path==="/api/incidents/options")return route.fulfill({json:{provinces:[{code:"52",name:"Gia Lai"}]}});
      return route.fulfill({json:path==="/api/ops/incidents"?{items:[]}:[]});
    });
    await mockShell(page, "/kiem-lam");
    await page.goto("/kiem-lam");
    await expect(page.getByRole("link",{name:"Xuất CSV"})).toBeVisible();
    await expect(page.getByText("Xuất PDF theo tuần",{exact:true})).toHaveCount(role==="reviewer"?0:1);
    const health=page.getByTestId("data-health");
    if(role==="admin"){
      await health.getByText(/Tình trạng dữ liệu/).click();
      await expect(health).toContainText("NASA FIRMS");
      expect(reads).toBe(1);
    }else{
      await expect(health).toHaveCount(0);
      expect(reads).toBe(0);
    }
  });
}

test("closing 72h preserves the other query parameters and stays off after reload",async({page})=>{
  await page.goto("/?demo=1&forecast=72h");
  const close=page.getByTestId("peak-label");
  await expect(close).toBeVisible();
  await expect(close).toContainText(/Tắt dự báo|Turn off forecast/);
  await close.click();
  await expect(close).toBeHidden();
  expect(new URL(page.url()).searchParams.has("forecast")).toBe(false);
  expect(new URL(page.url()).searchParams.get("demo")).toBe("1");
  await page.reload();
  await expect(page.getByTestId("forest-scope")).toBeAttached();
  await expect(close).toBeHidden();
});
