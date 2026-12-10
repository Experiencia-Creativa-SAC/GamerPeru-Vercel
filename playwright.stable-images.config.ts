import { defineConfig, devices } from "@playwright/test";

const app = "http://127.0.0.1:3090";

export default defineConfig({
  testDir: "./tests/image-delivery",
  testMatch: "stable-network.spec.ts",
  workers: 1,
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  use: { ...devices["Desktop Chrome"], baseURL: app },
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1 --port 3090",
    url: app,
    timeout: 120_000,
    env: {
      DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:54322/postgres",
      NEXT_PUBLIC_SITE_URL: app,
      NEXT_PUBLIC_CDN_URL: "http://127.0.0.1:3091",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ci_placeholder_key",
      E2E_CATALOG_FIXTURES: "1",
      PLAYWRIGHT_TEST: "1",
      DEV_CATALOG_PREVIEW: "0",
    },
  },
});
