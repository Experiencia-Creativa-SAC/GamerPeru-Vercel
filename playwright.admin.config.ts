import { defineConfig, devices } from "@playwright/test";

// Fail-closed environment validation for real local Supabase E2E testing
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("playwright.admin.config.ts requires DATABASE_URL to be set.");
}

const dbParsed = new URL(databaseUrl);
if (
  dbParsed.hostname !== "127.0.0.1" ||
  dbParsed.port !== "54322" ||
  dbParsed.pathname !== "/postgres"
) {
  throw new Error(
    `playwright.admin.config.ts requires DATABASE_URL to point strictly to 127.0.0.1:54322/postgres. Received: ${dbParsed.origin}${dbParsed.pathname}`
  );
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!supabaseUrl) {
  throw new Error("playwright.admin.config.ts requires NEXT_PUBLIC_SUPABASE_URL to be set.");
}

const sbParsed = new URL(supabaseUrl);
if (sbParsed.hostname !== "127.0.0.1" || sbParsed.port !== "54321") {
  throw new Error(
    `playwright.admin.config.ts requires NEXT_PUBLIC_SUPABASE_URL to point strictly to 127.0.0.1:54321. Received: ${sbParsed.origin}`
  );
}

const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!supabasePublishableKey) {
  throw new Error(
    "playwright.admin.config.ts requires NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to be set with a real local Supabase anon key."
  );
}

const testBaseUrl = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000";
const parsedBaseUrl = new URL(testBaseUrl);
if (
  parsedBaseUrl.protocol !== "http:" ||
  !["localhost", "127.0.0.1"].includes(parsedBaseUrl.hostname)
) {
  throw new Error("Las E2E del admin solo pueden ejecutarse contra un servidor HTTP local.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: [
    "**/admin-foundation.spec.ts",
    "**/admin-product-manager.spec.ts",
    "**/admin-product-bulk.spec.ts",
    "**/admin-media-library.spec.ts",
    "**/admin-delivery-presentation.spec.ts",
    "**/admin-orders-list.spec.ts",
    "**/admin-z-orders-detail.spec.ts",
    "**/admin-payment-verification.spec.ts",
    "**/admin-team.spec.ts",
    "**/admin-ai-product-assistant.spec.ts",
    "**/admin-story-builder.spec.ts",
    "**/admin-blog.spec.ts",
    "**/public-blog.spec.ts",
    "**/product-pdp-admin.spec.ts",
  ],
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: "list",
  expect: {
    timeout: 15000,
  },
  use: {
    baseURL: testBaseUrl,
    trace: "on-first-retry",
    actionTimeout: 15000,
    navigationTimeout: 30000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `pnpm dev --port ${parsedBaseUrl.port || "80"}`,
    url: testBaseUrl,
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      ...process.env,
      NEXT_PUBLIC_SITE_URL: testBaseUrl,
      NEXT_PUBLIC_CDN_URL: `${testBaseUrl}/media`,
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
      E2E_CATALOG_FIXTURES: "0",
      PLAYWRIGHT_TEST: "1",
      DEV_CATALOG_PREVIEW: "0",
      CHECKOUT_HMAC_SECRET:
        process.env.CHECKOUT_HMAC_SECRET ??
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      ORDER_MANAGEMENT_IDEMPOTENCY_TTL_MINUTES:
        process.env.ORDER_MANAGEMENT_IDEMPOTENCY_TTL_MINUTES ?? "60",
    },
  },
});
