import { expect, test } from "@playwright/test";

const DISCLAIMER = "Điểm nhiệt không phải đám cháy đã xác nhận";

test.use({ serviceWorkers: "allow" });

test("checklist stays readable offline", async ({ page, context }) => {
  const alias = await page.request.get("/lam-gi.html", { maxRedirects: 0 });
  expect(alias.status()).toBe(301);
  expect(alias.headers().location).toMatch(/\/lam-gi$/);
  await page.goto("/lam-gi");
  await expect(page.getByTestId("disclaimer").locator("[data-lang=vi]")).toHaveText(DISCLAIMER);
  await expect(page.getByRole("heading", { name: "Việc nên làm khi ở gần cháy rừng" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What to do near a forest fire" })).toHaveCount(0);
  await page.getByTestId("page-lang").click();
  await expect(page.getByRole("heading", { name: "What to do near a forest fire" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Việc nên làm khi ở gần cháy rừng" })).toHaveCount(0);
  await expect(page.locator("[data-lang=vi]:visible")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "What to do near a forest fire" })).toBeVisible();
  await page.getByTestId("page-lang").click();
  await expect(page.getByTestId("call-114")).toHaveAttribute("href", "tel:114");
  await expect(page.locator("body")).toContainText("14/VBHN-BNNPTNT");
  await expect(page.locator("body")).toContainText("Hạt Kiểm lâm");
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("disclaimer").locator("[data-lang=vi]")).toHaveText(DISCLAIMER);
  await expect(page.getByTestId("call-114")).toHaveAttribute("href", "tel:114");
});

 test("article pages use one language and remember it across navigation", async ({ page }) => {
  await page.goto("/bai-viet");
  await expect(page.getByRole("heading", { name: "Bài viết", exact: true })).toBeVisible();
  await expect(page.locator("[data-lang=en]:visible")).toHaveCount(0);
  await page.getByTestId("page-lang").click();
  await expect(page.getByRole("heading", { name: "Articles", exact: true })).toBeVisible();
  await expect(page.locator("[data-lang=vi]:visible")).toHaveCount(0);
  await page.locator('main ul a[href="/bai-viet/diem-nhiet-ve-tinh"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("[data-lang=vi]:visible")).toHaveCount(0);
  await page.getByTestId("page-lang").click();
  await expect(page.locator("[data-lang=en]:visible")).toHaveCount(0);
});
