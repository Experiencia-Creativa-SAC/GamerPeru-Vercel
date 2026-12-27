import { defineConfig } from "@playwright/test";
import { assertLocalDatabaseTarget } from "./src/lib/admin/test-target-guard";

export default defineConfig({
  testDir: "./tests/clarity-e2e",
  testMatch: "clarity-storefront.spec.ts",
  workers: 1,
  use: { browserName: "chromium" },
  webServer: {
    command: "pnpm start --port 3419",
    url: "http://localhost:3419",
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: assertLocalDatabaseTarget(process.env.DATABASE_URL),
      E2E_CATALOG_FIXTURES: "0",
      DEV_CATALOG_PREVIEW: "0",
    },
  },
});
