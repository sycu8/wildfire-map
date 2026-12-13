import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://127.0.0.1:4173",
    ...devices["Desktop Chrome"],
    serviceWorkers: "block",
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      args: ["--use-gl=angle", "--use-angle=swiftshader"],
    },
  },
  webServer: {
    // Disable remote bindings (including Workers AI) so PRs never need Cloudflare credentials.
    env: { CI: "true", WRANGLER_SEND_METRICS: "false" },
    command: `${process.env.CI ? "" : "npm run build && "}cd ../pipeline && npx wrangler d1 migrations apply vn_wildfire --local && npx wrangler dev --local --port 4173 --ip 127.0.0.1`,
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
