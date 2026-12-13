import type { Page } from "@playwright/test";

// A mocked API user or incident does not exist in local D1. Load the same
// application document from a public route only for these UI fixture paths.
// Real Worker access checks are exercised separately without interception.
export async function mockShell(page: Page, path: string) {
  await page.route(path, async route => {
    const request = route.request();
    if (!request.isNavigationRequest()) return route.continue();
    const response = await route.fetch({ url: new URL("/vu-viec", request.url()).href });
    await route.fulfill({ response });
  });
}
