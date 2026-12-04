import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/image-delivery",
  testMatch: "**/*.spec.ts",
  workers: 1,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3090" },
  webServer: [
    {
      command: "node scripts/test/public-image-cdn-fixture.mjs",
      url: "http://127.0.0.1:3091/responsive/v1/index.bin",
    },
    {
      command: "pnpm dev --port 3090",
      url: "http://localhost:3090",
      timeout: 180000,
      env: {
        NEXT_PUBLIC_SITE_URL: "http://localhost:3090",
        NEXT_PUBLIC_CDN_URL: "http://127.0.0.1:3091",
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_placeholder_key",
        DATABASE_URL: "postgres://postgres:postgres@127.0.0.1:54322/postgres",
        PLAYWRIGHT_TEST: "1",
        GP_PLAYWRIGHT_IMAGES: "1",
        E2E_CATALOG_FIXTURES: "1",
        DEV_CATALOG_PREVIEW: "0",
      },
    },
  ],
});
