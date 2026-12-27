import { defineConfig } from "@playwright/test";
import { assertLocalDatabaseTarget } from "./src/lib/admin/test-target-guard";

const database = assertLocalDatabaseTarget(process.env.DATABASE_URL);
const origin = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3419";
const url = new URL(origin);
if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)) {
  throw new Error("La prueba SEO solo admite un servidor local.");
}
process.env.PLAYWRIGHT_TEST_BASE_URL = origin;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "product-seo-variants.spec.ts",
  workers: 1,
  use: { baseURL: origin, browserName: "chromium" },
  webServer: {
    command:
      (process.env.SEO_TEST_PRODUCTION === "1" ? "pnpm start" : "pnpm dev") + " --port " + url.port,
    url: origin,
    timeout: 120000,
    reuseExistingServer: false,
    env: {
      PLAYWRIGHT_TEST: "1",
      E2E_CATALOG_FIXTURES: "0",
      DEV_CATALOG_PREVIEW: "0",
      DATABASE_URL: database,
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: database,
    },
  },
});
