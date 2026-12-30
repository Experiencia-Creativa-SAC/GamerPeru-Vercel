import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:8439";
export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "complaints-book.spec.ts",
  fullyParallel: false,
  workers: 1,
  use: { baseURL, browserName: "chromium", channel: "chrome", serviceWorkers: "block" },
  outputDir: "test-results/complaints-book",
});
