import { expect, test } from "@playwright/test";

const DISCLAIMER = "Điểm nhiệt không phải đám cháy đã xác nhận / A hotspot is not a confirmed fire";

test.use({ serviceWorkers: "allow" });

test("checklist stays readable offline", async ({ page, context }) => {
  const alias = await page.request.get("/lam-gi.html", { maxRedirects: 0 });
  expect(alias.status()).toBe(301);
  expect(alias.headers().location).toMatch(/\/lam-gi$/);
  await page.goto("/lam-gi");
  await expect(page.getByTestId("disclaimer")).toHaveText(DISCLAIMER);
  await expect(page.getByRole("heading", { name: "Việc nên làm khi ở gần cháy rừng" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "English" })).toBeVisible();
  await expect(page.getByTestId("call-114")).toHaveAttribute("href", "tel:114");
  await expect(page.locator("body")).toContainText("14/VBHN-BNNPTNT");
  await expect(page.locator("body")).toContainText("Hạt Kiểm lâm");
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId("disclaimer")).toHaveText(DISCLAIMER);
  await expect(page.getByTestId("call-114")).toHaveAttribute("href", "tel:114");
});
