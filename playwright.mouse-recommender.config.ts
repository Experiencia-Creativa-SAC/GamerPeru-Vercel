import { defineConfig } from "@playwright/test";

const baseURL = process.env.GP_MOUSE_TEST_ORIGIN ?? "http://127.0.0.1:3785";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(baseURL)) {
  throw new Error("Mouse recommender tests require an isolated loopback server.");
}

export default defineConfig({
  testDir: "tests/mouse-recommender",
  workers: 1,
  reporter: "list",
  timeout: 45_000,
  outputDir: process.env.GP_MOUSE_TEST_OUTPUT ?? "test-results/mouse-recommender",
  use: { baseURL, browserName: "chromium", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1060 } } },
    {
      name: "mobile",
      use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
});
