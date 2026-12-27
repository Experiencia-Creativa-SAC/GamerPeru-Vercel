import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: [
    "**/product-seo-variants.spec.ts",
    "**/cart-storefront.spec.ts",
    "**/checkout-storefront.spec.ts",
    "**/payment-storefront.spec.ts",
    "**/admin-foundation.spec.ts",
    "**/admin-product-manager.spec.ts",
    "**/admin-product-bulk.spec.ts",
    "**/admin-media-library.spec.ts",
    "**/admin-delivery-presentation.spec.ts",
    "**/admin-ai-product-assistant.spec.ts",
    "**/admin-story-builder.spec.ts",
    "**/admin-orders-list.spec.ts",
    "**/admin-z-orders-detail.spec.ts",
    "**/admin-payment-verification.spec.ts",
    "**/admin-team.spec.ts",
  ],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      ...process.env,
      E2E_CATALOG_FIXTURES: "1",
      PLAYWRIGHT_TEST: "1",
      DEV_CATALOG_PREVIEW: "0",
    },
  },
});
