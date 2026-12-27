import { defineConfig } from "@playwright/test";
import { assertLocalDatabaseTarget } from "./src/lib/admin/test-target-guard";

const database = assertLocalDatabaseTarget(process.env.DATABASE_URL);
const origin = "http://localhost:3419";

export default defineConfig({
  testDir: "./tests/analytics-e2e",
  testMatch: process.env.GA4_SDK_PATH ? "ga4-wire.spec.ts" : "ga4-storefront.spec.ts",
  workers: 1,
  use: { browserName: "chromium", baseURL: origin },
  webServer: {
    command: "pnpm start --port 3419",
    url: origin,
    timeout: 120_000,
    reuseExistingServer: false,
    env: { DATABASE_URL: database, E2E_CATALOG_FIXTURES: "0", DEV_CATALOG_PREVIEW: "0" },
  },
});
